'use strict';

// NOLAB1: magic, uint32-LE metadata length, UTF-8 JSON, original media bytes,
// SHA-256 of everything before the digest. Only numeric media references travel.
const fs = require('fs').promises;
const path = require('path');
const crypto = require('crypto');
const magic = Buffer.from('NOLAB1\r\n');
const limit = 16 * 1024 * 1024;
const kinds = ['image', 'video'];

function check(ok) {
  if (!ok) throw new Error('共有ファイルが壊れているか、対応していない形式です。');
}
function cancelled(options) {
  if (options.signal && options.signal.aborted) throw new Error('中止しました。');
}
function localKey(file) {
  return process.platform === 'win32' ? path.normalize(file).toLowerCase() : file;
}
async function read(handle, size) {
  const buffer = Buffer.allocUnsafe(size);
  for (let offset = 0; offset < size;) {
    const result = await handle.read(buffer, offset, size - offset, null);
    check(result.bytesRead > 0);
    offset += result.bytesRead;
  }
  return buffer;
}
async function write(handle, data) {
  for (let offset = 0; offset < data.length;) {
    const result = await handle.write(data, offset, data.length - offset, null);
    check(result.bytesWritten > 0);
    offset += result.bytesWritten;
  }
}
function copier(hash, total, options) {
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  let done = 0, previous = -1;
  return async function copy(input, output, size) {
    while (size > 0) {
      cancelled(options);
      const result = await input.read(buffer, 0, Math.min(size, buffer.length), null);
      check(result.bytesRead > 0);
      const block = buffer.subarray(0, result.bytesRead);
      hash.update(block);
      await write(output, block);
      size -= block.length;
      done += block.length;
      const percent = Math.floor(done / total * 100);
      if (options.progress && previous !== percent) options.progress(previous = percent);
    }
  };
}

module.exports = function transfer(Lib, Model, Groups, mediaType) {
  function prepare(state, scope) {
    Lib.validate(state);
    const all = scope === 'all';
    const presets = state.presets.filter(p => all || scope === 'group:' + p.groupId || scope === 'preset:' + p.id);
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

  async function pack(state, scope, destination, options = {}) {
    const {bundle, sources, files, all} = prepare(state, scope);
    let total = 0;
    for (let i = 0; i < sources.length; i++) {
      cancelled(options);
      const stat = await fs.stat(sources[i]).catch(() => null);
      if (!stat || !stat.isFile() || !stat.size) throw new Error('元の素材を確認してください。' + sources[i]);
      files[i].size = stat.size;
      total += stat.size;
    }
    const payload = {bundle, files, all};
    validate(payload, total);
    const json = Buffer.from(JSON.stringify(payload));
    if (json.length > limit) throw new Error('設定が大きすぎます。グループごとに共有してください。');
    const header = Buffer.alloc(magic.length + 4);
    magic.copy(header);
    header.writeUInt32LE(json.length, magic.length);
    const hash = crypto.createHash('sha256').update(header).update(json);
    const copy = copier(hash, total, options);
    const output = await fs.open(destination, 'wx');
    try {
      await write(output, header);
      await write(output, json);
      for (let i = 0; i < files.length; i++) {
        const input = await fs.open(sources[i], 'r');
        try {
          const before = await input.stat();
          check(before.size === files[i].size);
          await copy(input, output, files[i].size);
          const after = await input.stat();
          if (before.mtimeMs !== after.mtimeMs || before.size !== after.size) throw new Error('素材が変更されました。もう一度お試しください。');
        } finally { await input.close(); }
      }
      cancelled(options);
      await write(output, hash.digest());
      await output.close();
      return {file:destination, presets:bundle.presets.length, files:files.length};
    } catch (error) {
      await output.close().catch(() => {});
      await fs.unlink(destination).catch(() => {});
      throw error;
    }
  }

  function validate(data, bytes) {
    const {bundle, files, all} = data;
    check(typeof all === 'boolean' && Array.isArray(files) && files.length <= 50000);
    Lib.validate(bundle);
    check(bundle.mediaGroups && Array.isArray(bundle.assets) && Array.isArray(bundle.titles) && !bundle.titles.length);
    check(bundle.presets.length || bundle.assets.length);
    check(bundle.groups.some(g => g.id === bundle.activeGroupId));
    check(bundle.groups.every(g => typeof g.name === 'string'));
    check(files.every(f => typeof f.ext === 'string' && /^\.[a-z0-9]{2,5}$/.test(f.ext) &&
      Number.isSafeInteger(f.size) && f.size > 0));
    check(files.reduce((n, f) => n + f.size, 0) === bytes);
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

  async function unpack(file, parent, commit, options = {}) {
    const input = await fs.open(file, 'r');
    let folder, committed = false;
    try {
      const size = (await input.stat()).size;
      const header = await read(input, magic.length + 4);
      const length = header.readUInt32LE(magic.length);
      check(magic.equals(header.subarray(0, magic.length)) && length <= limit && size >= header.length + length + 32);
      const json = await read(input, length);
      const data = JSON.parse(json.toString('utf8'), (key, value) => {
        check(!['__proto__','prototype','constructor'].includes(key));
        return value;
      });
      const bytes = size - header.length - length - 32;
      validate(data, bytes);
      cancelled(options);
      const hash = crypto.createHash('sha256').update(header).update(json);
      const copy = copier(hash, bytes, options);
      const local = [];
      if (data.files.length) {
        await fs.mkdir(parent, {recursive:true});
        folder = await fs.mkdtemp(path.join(parent, 'media-'));
      }
      for (const item of data.files) {
        const target = path.join(folder, String(local.length + 1) + item.ext);
        const output = await fs.open(target, 'wx');
        try { await copy(input, output, item.size); } finally { await output.close(); }
        local.push(target);
      }
      check(hash.digest().equals(await read(input, 32)));
      cancelled(options);
      commit(state => merge(state, data, local));
      committed = true;
      return {presets:data.bundle.presets.length, files:local.length, folder};
    } finally {
      await input.close().catch(() => {});
      if (!committed && folder) await fs.rm(folder, {recursive:true, force:true});
    }
  }
  return {pack, unpack};
};
