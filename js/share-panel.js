(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const dialog = $('share-dialog'), scope = $('share-scope'), status = $('share-message');
  const library = window.CardLibraryPanel;
  let controller = null;

  function note() {
    $('share-note').textContent = scope.value === 'all'
      ? '保存した演出・配置・グループと、非表示の枠を含む素材の原本をまとめます。'
      : '選んだ演出と、使用中の枠の素材を原本ごとまとめます。';
  }
  function choices() {
    const state = library.getState();
    scope.replaceChildren();
    const add = (parent, name, value) => {
      const option = document.createElement('option');
      option.textContent = name;
      option.value = value;
      parent.appendChild(option);
    };
    add(scope, 'すべての保存データ', 'all');
    for (const group of state.groups) {
      const presets = state.presets.filter(p => p.groupId === group.id);
      if (!presets.length) continue;
      const section = document.createElement('optgroup');
      section.label = '# ' + group.name;
      add(section, 'グループ全体 · ' + group.name, 'group:' + group.id);
      for (const preset of presets) add(section, preset.name, 'preset:' + preset.id);
      scope.appendChild(section);
    }
    scope.disabled = $('share-export').disabled = !state.presets.length && !state.assets.length;
    note();
  }
  function message(value, error) {
    status.textContent = value;
    status.classList.toggle('error', !!error);
  }
  function busy(value) {
    $('share-options').hidden = value;
    $('share-progress').hidden = !value;
    $('share-close').disabled = value;
    $('share-stop').disabled = false;
    if (value) $('share-stop').focus();
  }
  async function run(selection) {
    if (controller) return;
    if (!window.CardBridge.transferLibrary) return message('Premiere Proのパネルから開いてください。', true);
    if (!library.isAvailable()) return message('保存ライブラリを開けません。', true);
    controller = new AbortController();
    let completed = false;
    busy(true);
    const bar = $('share-progress').querySelector('progress');
    const progress = percent => {
      bar.value = percent;
      message((selection ? '作成中 ' : '取り込み中 ') + percent + '%');
    };
    progress(0);
    try {
      const result = await window.CardBridge.transferLibrary(selection, {signal:controller.signal, progress});
      if (!result) return message('');
      const counts = '演出 ' + result.presets + '件・素材 ' + result.files + '点';
      if (selection) {
        message(counts + 'を保存しました。\n' + result.file);
      } else {
        choices();
        $('main-search').value = '';
        $('main-search').dispatchEvent(new Event('input'));
        if (result.presets) window.CardDiscordUI.showView('effects');
        message(counts + 'を追加しました。' + (result.presets ? '「作成済みの素材」で確認できます。' : '「素材と配置」で確認できます。'));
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
  $('open-share').addEventListener('click', () => {
    $('share-options').hidden = false;
    choices();
    message('');
    dialog.showModal();
  });
  $('share-close').addEventListener('click', () => dialog.close());
  $('share-stop').addEventListener('click', () => {
    if (controller) controller.abort();
    $('share-stop').disabled = true;
  });
  dialog.addEventListener('cancel', event => { if (controller) event.preventDefault(); });
  scope.addEventListener('change', () => { note(); message(''); });
  $('share-export').addEventListener('click', () => run(scope.value));
  $('share-import').addEventListener('click', () => run(null));
}());
