(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const dialog = $('share-dialog'), scope = $('share-scope'), status = $('share-message');
  const library = window.CardLibraryPanel, bridge = window.CardBridge;
  let controller = null, estimate = null, timer = null;
  let state, groups, selected, all, groupFormat, sizeInfo;

  function element(tag, cls, text) {
    const node = document.createElement(tag);
    node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }
  function bytes(value) {
    if (value < 1000) return value + ' B';
    const units = ['KB','MB','GB','TB'];
    let i = 0;
    for (value /= 1000; value >= 1000 && i < units.length - 1; i++) value /= 1000;
    return Number(value.toFixed(value >= 100 ? 1 : 2)) + ' ' + units[i];
  }
  function message(value, error) {
    status.textContent = value;
    status.classList.toggle('error', !!error);
  }
  function stopEstimate() {
    clearTimeout(timer);
    if (estimate) estimate.abort();
    estimate = null;
  }
  function selection() {
    if (all) return 'all';
    const groupIds = [], presetIds = [];
    for (const group of groups) {
      const items = group.items.filter(p => selected.has(p.id));
      if (items.length === group.items.length) groupIds.push(group.id);
      else for (const p of items) presetIds.push(p.id);
    }
    return {groupIds, presetIds};
  }
  function showSize() {
    $('share-size').textContent = !sizeInfo || !sizeInfo.files ? '' :
      $('share-format').value === 'references' ? '照合対象 ' + sizeInfo.files + '点' :
      '素材 ' + sizeInfo.files + '点 · ' + bytes(sizeInfo.mediaBytes);
  }
  function summarize() {
    stopEstimate();
    message('');
    const count = all ? state.presets.length : selected.size;
    const numGroups = all ? state.groups.length : groups.filter(g => g.items.some(p => selected.has(p.id))).length;
    const hasData = !!count || (all && !!state.assets.length);
    const note = $('share-note');
    $('share-export').disabled = !hasData;
    note.textContent = hasData ? numGroups + 'グループ · 演出 ' + count + '件' : groups.length ? 'グループを選んでください（複数可）' : '';
    sizeInfo = null;
    formatNote();
    if (!hasData || !bridge.describeShare) return;
    const job = estimate = new AbortController();
    timer = setTimeout(async () => {
      try {
        const info = await bridge.describeShare(selection(), {state, signal:job.signal});
        if (job !== estimate) return;
        sizeInfo = info;
        showSize();
      } catch (e) {
        if (job === estimate) message(e.message, true);
      }
    }, 100);
  }
  function updateGroup(group) {
    const total = group.items.length;
    const count = group.items.filter(p => selected.has(p.id)).length;
    group.checkbox.checked = count === total;
    group.checkbox.indeterminate = count > 0 && count < total;
    group.row.classList.toggle('is-selected',count > 0);
    group.counter.textContent = (group.checkbox.indeterminate ? count + ' / ' : '') + total + '件';
    for (const input of group.children.querySelectorAll('input')) input.checked = selected.has(input.value);
  }
  function toggle(group, ids, checked) {
    for (const id of ids) {
      if (checked) selected.add(id);
      else selected.delete(id);
    }
    updateGroup(group);
    summarize();
  }
  function renderChildren(group) {
    if (group.children.childElementCount) return;
    for (const item of group.items) {
      const label = element('label','share-item');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.value = item.id;
      check.checked = selected.has(item.id);
      check.addEventListener('change', () => toggle(group,[item.id],check.checked));
      label.title = item.name;
      label.append(check, element('span','share-name',item.name));
      group.children.appendChild(label);
    }
  }
  function renderGroup(group, i) {
    const row = group.row = element('div','share-row');
    const label = element('label','share-group');
    const check = group.checkbox = document.createElement('input');
    check.type = 'checkbox';
    check.value = group.id;
    check.setAttribute('aria-label',group.name);
    check.addEventListener('change', () => toggle(group,group.items.map(p => p.id),check.checked));
    const hash = element('span','share-hash','#');
    hash.setAttribute('aria-hidden','true');
    group.counter = element('span','share-count');
    label.title = group.name + ' の演出をまとめて選択';
    label.append(check, hash, element('span','share-name',group.name), group.counter);
    const children = group.children = element('div','share-children');
    children.id = 'share-list-' + i;
    children.hidden = true;
    const expand = element('button','share-expand');
    expand.type = 'button';
    expand.title = '演出を個別に選択';
    expand.setAttribute('aria-label',group.name + ' の演出を表示');
    expand.setAttribute('aria-expanded','false');
    expand.setAttribute('aria-controls',children.id);
    expand.addEventListener('click', () => {
      if (children.hidden) renderChildren(group);
      children.hidden = !children.hidden;
      expand.setAttribute('aria-expanded',String(!children.hidden));
      expand.setAttribute('aria-label',group.name + (children.hidden ? ' の演出を表示' : ' の演出を閉じる'));
      if (!children.hidden) {
        // Opening the last visible row should reveal its contents in a short panel.
        const bounds = scope.getBoundingClientRect();
        const top = row.getBoundingClientRect().top;
        if (children.getBoundingClientRect().bottom > bounds.bottom || top < bounds.top) {
          scope.scrollTop += top - bounds.top;
        }
      }
    });
    row.append(label,expand);
    scope.append(row,children);
    updateGroup(group);
  }
  function setMode(value) {
    if (value && !all) groupFormat = $('share-format').value;
    if (!value && all) $('share-format').value = groupFormat;
    all = value;
    const references = $('share-format').querySelector('[value=references]');
    references.disabled = references.hidden = all;
    if (all && $('share-format').value === 'references') $('share-format').value = 'lossless';
    $('share-groups').setAttribute('aria-pressed',String(!all));
    $('share-all').setAttribute('aria-pressed',String(all));
    scope.hidden = all;
    $('share-all-note').hidden = !all;
    summarize();
  }
  function choices() {
    state = library.getState();
    const byId = new Map(state.groups.map(g => [g.id, {id:g.id, name:g.name, items:[]}]));
    for (const p of state.presets) byId.get(p.groupId).items.push(p);
    groups = Array.from(byId.values()).filter(g => g.items.length);
    selected = new Set(groups.length === 1 ? groups[0].items.map(p => p.id) : []);
    scope.replaceChildren();
    groups.forEach(renderGroup);
    const empty = !groups.length && !state.assets.length;
    if (empty) scope.appendChild(element('div','share-empty','共有できる保存データはありません'));
    $('share-mode').hidden = !groups.length;
    $('share-compression').hidden = empty;
    $('share-export').hidden = empty;
    $('share-summary').hidden = empty;
    setMode(!groups.length && !empty);
    scope.scrollTop = 0;
  }
  function busy(value) {
    $('share-options').hidden = value;
    $('share-progress').hidden = !value;
    $('share-close').disabled = value;
    $('share-stop').disabled = false;
    if (value) $('share-stop').focus();
  }
  function stats(result) {
    const before = result.originalBytes, after = result.bytes;
    if (!after) return '';
    if (result.legacy || before <= after) return bytes(after) + '\n';
    const percent = (before - after) / before * 100;
    const reduction = percent >= .05 && percent < 99.95 ? Number(percent.toFixed(1)) + '%' : bytes(before-after);
    return bytes(before) + ' → ' + bytes(after) + '（' + reduction + '削減）\n';
  }
  async function run(selection) {
    if (controller) return;
    stopEstimate();
    if (!bridge.transferLibrary) return message('Premiere Proのパネルから開いてください。', true);
    if (!library.isAvailable()) return message('保存ライブラリを開けません。', true);
    controller = new AbortController();
    let completed = false;
    busy(true);
    const bar = $('share-progress').querySelector('progress');
    const progress = (percent, stage) => {
      bar.value = percent;
      message((stage === 'matching' ? '素材を照合中 ' : selection ? '作成中 ' : '取り込み中 ') + percent + '%');
    };
    progress(0);
    try {
      const result = await bridge.transferLibrary(selection, {
        state, signal:controller.signal, progress,
        legacy:$('share-format').value === 'legacy',
        references:$('share-format').value === 'references',
        pickMissing:async (count, names) => {
          const list = names.length ? '\n' + names.join('\n') + (count > names.length ? '\n…' : '') : '';
          if (!window.confirm('設定のみの共有です。残り' + count + '点の原本を選びますか？' +
            list + '\n別フォルダーの素材は、続けて選べます。')) return null;
          const found = await bridge.pickMedia(true);
          return found && found.map(item => item.path);
        },
        confirmExpansion:total => window.confirm('素材の展開に ' + bytes(total) + ' 必要です。取り込みますか？')
      });
      if (!result) return summarize();
      const counts = '演出 ' + result.presets + '件・素材 ' + result.files + '点';
      if (selection) {
        if (result.references) {
          message('演出 ' + result.presets + '件の設定のみを保存しました。\n' +
            bytes(result.bytes) + ' · 素材は受信側の原本を使用します。\n' + result.file);
        } else message(counts + 'を保存しました。\n' + stats(result) + result.file);
      } else {
        $('main-search').value = '';
        $('main-search').dispatchEvent(new Event('input'));
        if (result.presets) window.CardDiscordUI.showView('effects');
        if (result.references) message('演出 ' + result.presets + '件を追加しました。受信側の素材 ' + result.files + '点を使用します。');
        else message(counts + 'を追加しました。' + (result.presets ? '「作成済みの素材」で確認できます。' : '「素材と配置」で確認できます。'));
      }
      completed = true;
    } catch (e) {
      const errors = {EEXIST:'同名のファイルがあります。別の名前で保存してください。', ENOSPC:'ディスクの空き容量が不足しています。',
        EACCES:'ファイルへのアクセス権を確認してください。', ENOENT:'ファイルが見つかりません。', QuotaExceededError:'ライブラリの空き容量が不足しています。'};
      message(controller.signal.aborted ? '中止しました。' : errors[e.code] || errors[e.name] || e.message, !controller.signal.aborted);
    } finally {
      controller = null;
      busy(false);
      $('share-options').hidden = completed;
      $('share-close').focus();
      if (status.textContent) status.scrollIntoView({block:'nearest'});
    }
  }
  function formatNote() {
    const needsScore = state.presets.some(p=>(all || selected.has(p.id)) && p.project.mode==='score');
    const needsTime = state.presets.some(p=>(all || selected.has(p.id)) && p.project.mode==='time');
    const needsImpact = state.presets.some(p=>(all || selected.has(p.id)) && p.project.mode==='impact');
    const needsLine = state.presets.some(p=>(all || selected.has(p.id)) && p.project.mode==='line');
    const needsSpin = state.presets.some(p=>(all || selected.has(p.id)) && p.project.mode==='spin');
    const tallRing = (all && state.assets.some(a=>a.referenceHeight>2160)) ||
      (needsSpin && state.presets.some(p=>(all || selected.has(p.id)) && p.project.mode==='spin' && p.project.height>2160));
    const needsPickup=needsSpin && state.presets.some(p=>(all || selected.has(p.id)) && CardSpin.pickup.enabled(p.project));
    const legacy = $('share-format').querySelector('[value=legacy]');
    legacy.disabled = needsScore || needsTime || needsImpact || needsLine || needsSpin || tallRing;
    if (legacy.disabled && $('share-format').value==='legacy') $('share-format').value='lossless';
    const mode = $('share-format').value;
    showSize();
    const hints = {lossless:'画質そのまま · v0.39以降', references:'受信側にも同じ素材が必要', legacy:'v0.37・0.38で開く'};
    const version=needsScore?'v0.50':needsTime?'v0.49':needsImpact?'v0.47':tallRing?'v0.46':needsLine?'v0.45':needsPickup?'v0.42':'v0.41';
    const effect=needsScore?'動画＋テキスト':needsTime?'日時テロップ':needsImpact?'爆発オープニング':tallRing?'高さ2160px超':needsLine?'折れ線グラフ':needsPickup?'ピックアップ':'縦動画リング';
    $('share-format-hint').textContent = legacy.disabled ? (mode==='references'?'同じ素材と'+version+'以降が必要':effect+' · '+version+'以降') : hints[mode];
    $('share-compression').classList.toggle('no-originals',mode === 'references');
    $('share-export').textContent = mode === 'references' ? '設定だけを共有ファイルに保存' : '共有ファイルを作成';
  }
  $('open-share').addEventListener('click', () => {
    $('share-options').hidden = false;
    all = false;
    groupFormat = $('share-format').value = 'lossless';
    choices();
    dialog.showModal();
  });
  $('share-groups').addEventListener('click', () => setMode(false));
  $('share-all').addEventListener('click', () => setMode(true));
  $('share-format').addEventListener('change', formatNote);
  $('share-close').addEventListener('click', () => dialog.close());
  $('share-stop').addEventListener('click', () => {
    if (controller) controller.abort();
    $('share-stop').disabled = true;
  });
  dialog.addEventListener('cancel', event => { if (controller) event.preventDefault(); });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    stopEstimate();
    scope.replaceChildren();
    state = groups = selected = null;
  });
  $('share-export').addEventListener('click', () => run(selection()));
  $('share-import').addEventListener('click', () => run(null));
}());
