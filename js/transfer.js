'use strict';

const fs = require('fs').promises;
const path = require('path');
const Archive = require('./share-archive');
const {check, cancelled} = Archive;
const kinds = ['image', 'video'];

function localKey(file) {
  return process.platform === 'win32' ? path.normalize(file).toLowerCase() : file;
}

// Retain the original single-item API. A group selection always uses active
// sources only, even when it happens to include every saved preset.
function selectPresets(state, scope) {
  if (scope === 'all') return state.presets;
  if (typeof scope === 'string') {
    if (scope.startsWith('group:')) scope = {groupIds:[scope.slice(6)]};
    else if (scope.startsWith('preset:')) scope = {presetIds:[scope.slice(7)]};
  }
  const {groupIds = [], presetIds = []} = scope || {};
  if (!Array.isArray(groupIds) || !Array.isArray(presetIds) ||
      !groupIds.every(id => state.groups.some(group => group.id === id)) ||
      !presetIds.every(id => state.presets.some(p => p.id === id))) {
    throw new Error('選択した演出またはグループが見つかりません。選び直してください。');
  }
  const groups = new Set(groupIds), presets = new Set(presetIds);
  return state.presets.filter(p => groups.has(p.groupId) || presets.has(p.id));
}

module.exports = function transfer(Lib, Model, Groups, mediaType) {
  function prepare(state, scope) {
    Lib.validate(state);
    const all = scope === 'all';
    const presets = selectPresets(state, scope);
    if (!presets.length && !(all && state.assets.length)) throw new Error('共有する演出か素材を保存してください。');
    const bundle = Lib.create(), sources = [], files = [], index = new Map();
    bundle.groups = state.groups.filter(g => all || presets.some(p => p.groupId === g.id));
    bundle.activeGroupId = presets.length && !presets.some(p => p.groupId === state.activeGroupId)
      ? presets[0].groupId : state.activeGroupId;
    bundle.presets = Lib.clone(presets);
    bundle.assets = all ? Lib.clone(state.assets) : [];
    const removed = new Set(state.removedMediaKeys || []);
    const assignments = {};
    for (const kind of kinds) {
      const original = state.mediaGroups[kind];
      assignments[kind] = new Map(original.assignments.map(a => [localKey(a.mediaPath), a.groupId]));
      if (all) bundle.mediaGroups[kind] = {groups:original.groups, activeGroupId:original.activeGroupId, assignments:[]};
    }
    function register(item) {
      if (!item.mediaPath) return;
      const file = item.mediaPath, kind = item.mediaType;
      if (!path.isAbsolute(file) || mediaType(file) !== kind) throw new Error('素材を選び直してください。' + item.name);
      const key = localKey(file);
      if (!index.has(key)) {
        const ref = String(sources.length);
        index.set(key, ref);
        sources.push(file);
        files.push({ext:path.extname(file).toLowerCase(), size:0});
        if (all) {
          const section = bundle.mediaGroups[kind];
          section.assignments.push({mediaPath:ref, groupId:assignments[kind].get(key) || section.groups[0].id});
          if (removed.has(kind + ':' + key)) {
            if (!bundle.removedMediaKeys) bundle.removedMediaKeys = [];
            bundle.removedMediaKeys.push(kind + ':' + ref);
          }
        }
      }
      item.mediaPath = index.get(key);
    }
    bundle.assets.forEach(register);
    for (const preset of bundle.presets) {
      const project = Model.upgrade(preset.project);
      check(!Model.validate(project).length);
      const active = new Set(Model.activeCards(project));
      project.cards.forEach((card, i) => {
        if (all || active.has(card)) register(card);
        else Object.assign(card, {mediaPath:'', mediaType:'', name:'カード ' + (i + 1)});
      });
    }
    return {bundle, sources, files, all};
  }

  async function measure(state, scope, options = {}) {
    const {bundle, sources, files, all} = prepare(state, scope);
    let total = 0;
    // Bound concurrent stat calls on external drives; never read media for an estimate.
    for (let start = 0; start < sources.length; start += 8) {
      cancelled(options);
      const stats = await Promise.all(sources.slice(start,start+8).map(file => fs.stat(file).catch(() => null)));
      cancelled(options);
      for (const [j,stat] of stats.entries()) {
        const i = start + j;
        if (!stat || !stat.isFile() || !stat.size) throw new Error('元の素材を確認してください。' + sources[i]);
        files[i].size = stat.size;
        total += stat.size;
      }
    }
    const data = {bundle, files, all};
    check(validate(data) === total);
    const summary = {groups:bundle.groups.length, presets:bundle.presets.length, files:files.length, mediaBytes:total};
    return {sources, data, total, summary};
  }

  async function describe(state, scope, options) {
    return (await measure(state, scope, options)).summary;
  }
  async function pack(state, scope, destination, options = {}) {
    const {sources, data, total, summary} = await measure(state, scope, options);
    if (options.legacy && data.bundle.presets.some(p=>p.project.mode==='score')) {
      throw new Error('動画＋テキストの共有には両方のPCでv0.50以降が必要です。');
    }
    if (options.legacy && data.bundle.presets.some(p=>p.project.mode==='time')) {
      throw new Error('日時テロップの共有には両方のPCでv0.49以降が必要です。');
    }
    if (options.legacy && data.bundle.presets.some(p=>p.project.mode==='impact')) {
      throw new Error('爆発オープニングの共有には両方のPCでv0.47以降が必要です。');
    }
    if (options.legacy && (data.bundle.assets.some(a=>a.referenceHeight>2160) ||
        data.bundle.presets.some(p=>p.project.mode==='spin' && p.project.height>2160))) {
      throw new Error('高さ2160pxを超える演出や配置の共有には両方のPCでv0.46以降が必要です。');
    }
    if (options.legacy && data.bundle.presets.some(p=>p.project.mode==='line')) {
      throw new Error('折れ線グラフの共有には両方のPCでv0.45以降が必要です。');
    }
    if (options.legacy && data.bundle.presets.some(p=>p.project.mode==='spin')) {
      const pickup=data.bundle.presets.some(p=>p.project.mode==='spin' && p.project.spin.pickup && p.project.spin.pickup.enabled);
      throw new Error('縦動画リングの共有には両方のPCで'+(pickup?'v0.42':'v0.41')+'以降が必要です。');
    }
    if (options.references) {
      // A saved preview may itself contain a picture of the original media.
      for (const preset of data.bundle.presets) preset.thumbnail = null;
      data.files.forEach((item,i) => { item.name = path.basename(sources[i]); });
    }
    const packed = await Archive.pack(destination, data, sources, total, options);
    return {...summary, ...packed};
  }

  function validate(data) {
    const {bundle, files, all} = data;
    check(typeof all === 'boolean' && Array.isArray(files) && files.length <= 50000);
    Lib.validate(bundle);
    check(bundle.mediaGroups && Array.isArray(bundle.assets) && Array.isArray(bundle.titles) && !bundle.titles.length);
    check(bundle.presets.length || bundle.assets.length);
    check(bundle.groups.some(g => g.id === bundle.activeGroupId));
    check(bundle.groups.every(g => typeof g.name === 'string'));
    check(files.every(f => typeof f.ext === 'string' && /^\.[a-z0-9]{2,5}$/.test(f.ext) &&
      Number.isSafeInteger(f.size) && f.size > 0));
    const bytes = files.reduce((n, f) => n + f.size, 0);
    check(Number.isSafeInteger(bytes));
    const used = new Set();
    function ref(key, kind) {
      check(typeof key === 'string' && /^(0|[1-9]\d*)$/.test(key) && Number(key) < files.length);
      check(mediaType('media' + files[key].ext) === kind);
    }
    function source(item) {
      ref(item.mediaPath, item.mediaType);
      used.add(item.mediaPath);
    }
    for (const preset of bundle.presets) {
      check(bundle.groups.some(g => g.id === preset.groupId) && typeof preset.name === 'string');
      check(!Model.validate(preset.project).length);
      preset.project.cards.forEach(card => {
        check(!(card.id in Object.prototype));
        if (card.mediaPath) source(card);
      });
    }
    bundle.assets.forEach(asset => {
      check(typeof asset.name === 'string' && (asset.sourceName == null || typeof asset.sourceName === 'string'));
      source(asset);
    });
    check(used.size === files.length);
    for (const kind of kinds) bundle.mediaGroups[kind].assignments.forEach(a => ref(a.mediaPath, kind));
    for (const key of bundle.removedMediaKeys || []) {
      const parts = key.split(':');
      check(parts.length === 2);
      ref(parts[1], parts[0]);
    }
    return bytes;
  }

  // Always allocate new record IDs. Matching group names are destinations, never replacements.
  function merge(state, data, local) {
    const {bundle, all} = data;
    const groupIds = new Map(), originalGroup = state.activeGroupId;
    for (const group of bundle.groups) {
      const existing = state.groups.find(g => g.name === group.name);
      groupIds.set(group.id, (existing || Lib.addGroup(state, group.name)).id);
    }
    function relink(item) { if (item.mediaPath) item.mediaPath = local[item.mediaPath]; }
    const names = state.assets.map(a => a.name);
    for (const asset of bundle.assets) {
      relink(asset);
      const name = Lib.availableName(asset.name, names);
      Lib.savePlacement(state, {...asset, id:null, name});
      names.push(name);
    }
    for (const p of bundle.presets) {
      const groupId = groupIds.get(p.groupId);
      check(groupId);
      p.project.cards.forEach(relink);
      const name = Lib.availableName(p.name, state.presets.filter(x => x.groupId === groupId).map(x => x.name));
      Lib.savePreset(state, {name, groupId, project:p.project, thumbnail:p.thumbnail});
    }
    state.activeGroupId = bundle.presets.length ? groupIds.get(bundle.activeGroupId) : originalGroup;
    if (all) {
      for (const kind of kinds) {
        const section = state.mediaGroups[kind], original = section.activeGroupId, ids = new Map();
        for (const group of bundle.mediaGroups[kind].groups) {
          const existing = section.groups.find(g => g.name === group.name);
          ids.set(group.id, (existing || Groups.add(state, kind, group.name)).id);
        }
        section.activeGroupId = original;
        for (const a of bundle.mediaGroups[kind].assignments) {
          section.assignments.push({groupId:ids.get(a.groupId), mediaPath:local[a.mediaPath]});
        }
      }
      for (const key of bundle.removedMediaKeys || []) {
        if (!state.removedMediaKeys) state.removedMediaKeys = [];
        const [kind, index] = key.split(':');
        state.removedMediaKeys.push(kind + ':' + localKey(local[index]));
      }
    }
    Lib.validate(state);
  }

  // A settings-only file cannot request a path. Only the receiver's existing
  // library and files explicitly chosen on this PC are eligible for linking.
  async function resolveLinks(data, options) {
    const wanted = new Map(), local = new Array(data.files.length);
    const seen = new Set(), buffer = Buffer.allocUnsafe(Archive.chunkSize);
    let matched = 0, last = -1;
    data.files.forEach((file, i) => {
      const key = mediaType('source' + file.ext) + ':' + file.size;
      if (!wanted.has(key)) wanted.set(key,new Map());
      const hashes = wanted.get(key), digest = data.links[i];
      if (!hashes.has(digest)) hashes.set(digest,[]);
      hashes.get(digest).push(i);
    });
    function report(fraction) {
      const percent = Math.min(99, Math.floor(99 * (matched + fraction) / local.length));
      if (options.progress && percent > last) options.progress(last = percent, 'matching');
    }
    async function match(paths) {
      for (const source of paths) {
        if (!wanted.size) break;
        cancelled(options);
        if (typeof source !== 'string' || !path.isAbsolute(source) || seen.has(localKey(source))) continue;
        seen.add(localKey(source));
        let kind;
        try { kind = mediaType(source); } catch (_) { continue; }
        const stat = await fs.stat(source).catch(() => null);
        if (!stat || !stat.isFile()) continue;
        const key = kind + ':' + stat.size, hashes = wanted.get(key);
        if (!hashes) continue;
        let digest, bytes = 0;
        try {
          digest = await Archive.fingerprint(source,stat.size,options,buffer,n => {
            bytes += n;
            // A same-size candidate is not necessarily a match.
            report(.9 * bytes / stat.size);
          });
        } catch (error) {
          cancelled(options);
          if (error.code === 'ENOENT' || error.code === 'EACCES') continue;
          throw error;
        }
        if (!hashes.has(digest)) continue;
        const indices = hashes.get(digest);
        for (const i of indices) local[i] = source;
        matched += indices.length;
        hashes.delete(digest);
        if (!hashes.size) wanted.delete(key);
        report(0);
      }
    }
    if (wanted.size && options.candidates) {
      report(0);
      await match(options.candidates());
    }
    cancelled(options);
    while (wanted.size && options.pickMissing) {
      // A single native selection can only cover one folder. Accept another
      // selection after a partial match and keep all changes uncommitted.
      const previous = matched;
      const names = [];
      for (let i = 0; i < data.files.length && names.length < 4; i++) {
        if (!local[i] && typeof data.files[i].name === 'string') {
          names.push(path.win32.basename(data.files[i].name).replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,80));
        }
      }
      seen.clear();
      const chosen = await options.pickMissing(local.length - matched, names);
      cancelled(options);
      if (!chosen) throw new Error('取り込みを中止しました。');
      await match(chosen);
      if (matched === previous) break;
      cancelled(options);
    }
    if (wanted.size) throw new Error('元の素材と一致しないものが' + (local.length - matched) +
      '点あります。同じ画像・動画を選ぶか、原本を含めて共有してください。');
    return local;
  }

  async function unpack(file, parent, commit, options = {}) {
    const input = await fs.open(file, 'r'), local = [];
    let folder, committed = false;
    try {
      const data = await Archive.unpack(input, validate, async item => {
        if (!folder) {
          await fs.mkdir(parent, {recursive:true});
          folder = await fs.mkdtemp(path.join(parent, 'media-'));
        }
        const target = path.join(folder, String(local.length + 1) + item.ext);
        const output = await fs.open(target, 'wx');
        local.push(target);
        return output;
      }, options);
      const originals = data.links ? await resolveLinks(data,options) : local;
      cancelled(options);
      commit(state => merge(state, data, originals));
      committed = true;
      if (options.progress) options.progress(100);
      return {groups:data.bundle.groups.length, presets:data.bundle.presets.length, files:originals.length, references:!!data.links, folder};
    } finally {
      await input.close().catch(() => {});
      if (!committed && folder) await fs.rm(folder, {recursive:true, force:true});
    }
  }
  return {describe, pack, unpack};
};
