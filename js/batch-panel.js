(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const Batch = window.CardMediaBatch, Drop = window.CardMediaDrop, Bridge = window.CardBridge;
  const dialog = $('batch-dialog'), rule = $('batch-rule'), list = $('batch-library'), rows = $('batch-rows');
  let session = null;

  function make(tag, cls, text) {
    const node = document.createElement(tag);
    node.className = cls;
    if (text) node.textContent = text;
    return node;
  }
  function message(error) {
    $('batch-error').textContent = error ? error.message || String(error) : '';
  }
  function thumb(file) {
    const box = make('span', 'batch-thumb');
    const src = file.url || (Bridge.mediaURL ? Bridge.mediaURL(file.path) : file.path);
    if (file.type === 'video') {
      box.textContent = '▶';
      box.classList.add('is-video');
      session.previews.watch(box, src);
    } else {
      const image = new Image();
      image.loading = 'lazy';
      image.alt = '';
      image.draggable = false;
      image.onerror = () => { box.textContent = '画像'; };
      image.src = src;
      box.appendChild(image);
    }
    return box;
  }
  function dispose() {
    if (!session) return;
    session.previews.reset();
    if (!session.committed) Drop.release(session.files);
    session = null;
    list.replaceChildren();
    rows.replaceChildren();
    $('batch-input').value = '';
  }
  function dismiss() {
    dispose();
    if (dialog.open) dialog.close();
  }
  function updateLibrarySelection() {
    const {selected, limit} = session;
    $('batch-count').textContent = selected.length + ' / ' + limit;
    $('batch-apply').disabled = !selected.length;
    for (const button of list.querySelectorAll('button[data-pick]')) {
      const i = selected.indexOf(Number(button.dataset.pick));
      button.setAttribute('aria-pressed', String(i >= 0));
      button.querySelector('.batch-rank').textContent = i < 0 ? '＋' : i + 1;
    }
  }
  function libraryItems() {
    const {media, mediaGroups} = window.CardLibraryPanel.getMediaView();
    const groups = {};
    for (const kind of ['image', 'video']) {
      const section = mediaGroups[kind];
      const names = new Map(section.groups.map(g => [g.id, g.name]));
      const assigned = new Map(section.assignments.map(a => [a.mediaPath, names.get(a.groupId)]));
      groups[kind] = path => assigned.get(path) || section.groups[0].name;
    }
    return media.map(item => {
      const type = item.mediaType, group = groups[type](item.mediaPath);
      return {
        path:item.mediaPath, type, name:item.name || item.filename,
        search:[item.name, item.filename, type === 'video' ? '動画' : '画像', group, ...item.usedBy].join(' ').toLocaleLowerCase()
      };
    });
  }
  // Search all names in memory, but only create thumbnails as the list is explored.
  function addLibraryPage() {
    const {items, matches} = session;
    const end = Math.min(session.shown + 24, matches.length);
    const fragment = document.createDocumentFragment();
    while (session.shown < end) {
      const i = matches[session.shown++], file = items[i];
      const button = make('button', 'batch-item');
      button.type = 'button';
      button.dataset.pick = i;
      button.title = file.path;
      button.setAttribute('aria-label', file.name);
      button.append(thumb(file), make('span', 'batch-name', file.name), make('span', 'batch-rank'));
      fragment.appendChild(button);
    }
    const more = list.querySelector('.batch-more');
    if (more) more.remove();
    if (end < matches.length) {
      const button = make('button', 'batch-more', 'さらに表示');
      button.type = 'button';
      fragment.appendChild(button);
    }
    list.appendChild(fragment);
    updateLibrarySelection();
  }
  function renderLibrary() {
    session.previews.reset();
    const query = $('batch-search').value.toLocaleLowerCase().trim();
    list.replaceChildren();
    list.scrollTop = 0;
    session.shown = 0;
    session.matches = [];
    session.items.forEach((file, i) => {
      if (!query || file.search.includes(query)) session.matches.push(i);
    });
    addLibraryPage();
    if (!list.childElementCount) list.appendChild(make('p', 'batch-empty', query ? '一致する素材はありません' : '画像・動画をここにドロップ'));
  }
  list.addEventListener('scroll', () => {
    if (!session || session.plan || session.shown >= session.matches.length) return;
    if (list.scrollTop + list.clientHeight >= list.scrollHeight - 60) addLibraryPage();
  }, {passive:true});
  function showSource() {
    session.previews.reset();
    Drop.release(session.files);
    session.files = null;
    session.plan = null;
    rows.replaceChildren();
    message();
    $('batch-title').textContent = '素材を選択';
    $('batch-source').hidden = false;
    $('batch-review').hidden = true;
    $('batch-input').multiple = session.limit > 1;
    $('batch-input').accept = $('media-input').accept;
    $('batch-browse').textContent = session.limit > 1 ? '＋ PCから複数選択' : '＋ PCから選択';
    $('batch-search').hidden = !session.items.length;
    $('batch-back').textContent = 'キャンセル';
    $('batch-apply').textContent = '配置先を確認';
    renderLibrary();
  }
  function updateSlots() {
    const {plan, slots} = session;
    let replaced = 0;
    rows.querySelectorAll('[data-row]').forEach((row, index) => {
      const slot = slots[index], previous = plan.project.cards[slot];
      const occupied = plan.occupied[slot];
      row.classList.toggle('will-replace', occupied);
      row.querySelector('select').value = slot;
      const note = row.querySelector('.batch-current');
      note.textContent = occupied ? '差替 · ' + previous.name : '';
      note.title = note.textContent;
      if (occupied) replaced++;
    });
    const notes = [];
    if (plan.previous < plan.labels.length) {
      notes.push(plan.project.mode === 'quad' ? '5分割に変更' : plan.labels.length + '枚に変更');
    }
    if (replaced) notes.push(replaced + '枠を差し替え');
    if (session.asCopy) notes.push('コピーを作成');
    $('batch-summary').textContent = notes.join(' · ');
  }
  function renderRows() {
    session.previews.reset();
    const {plan, files, byName, reverse} = session;
    session.ordered = Batch.orderFiles(files, byName, reverse);
    $('batch-sort').setAttribute('aria-pressed', String(byName));
    $('batch-reverse').setAttribute('aria-pressed', String(reverse));
    rows.replaceChildren();
    session.ordered.forEach((file, index) => {
      const row = make('div', 'batch-item');
      row.dataset.row = index;
      const label = make('div', 'batch-file');
      label.title = file.path || file.name;
      label.append(make('span', 'batch-name', file.name), make('span', 'batch-current'));
      const select = make('select', 'batch-target');
      select.setAttribute('aria-label', (index + 1) + '点目 ' + file.name + ' の配置先');
      plan.labels.forEach((name, i) => select.add(new Option(name, String(i))));
      select.disabled = plan.labels.length === 1;
      row.append(thumb(file), label, select);
      rows.appendChild(row);
    });
    updateSlots();
  }
  function updateLayout(plan) {
    $('batch-align').hidden = plan.project.mode !== 'cards' || plan.previous >= plan.labels.length;
    $('batch-grid').checked = !$('batch-align').hidden && (plan.append || !plan.occupied.some(Boolean));
  }
  async function checkSources(s, files) {
    if (!Bridge.hasHost || !Bridge.checkMediaFiles) return;
    const confirm = $('batch-apply'), label = confirm.textContent;
    const current = () => session === s && s.files === files;
    confirm.disabled = true;
    const timer = setTimeout(() => {
      if (current()) confirm.textContent = '素材を確認中…';
    }, 250);
    try {
      await Bridge.checkMediaFiles(files);
      if (current()) {
        confirm.disabled = false;
        if (document.activeElement === $('batch-close') || document.activeElement === document.body) confirm.focus();
      }
    } catch (error) {
      if (current()) {
        s.sourceError = error;
        message(error);
      }
    } finally {
      clearTimeout(timer);
      if (current()) confirm.textContent = label;
    }
  }
  function review(files) {
    const s = session;
    const plan = Batch.plan(s.project, files.length, s.start, s.loaded);
    s.files = files;
    s.sourceError = null;
    s.plan = plan;
    s.byName = s.reverse = false;
    s.slots = Batch.targets(plan, 'slots');
    message();
    list.replaceChildren();
    $('batch-source').hidden = true;
    $('batch-review').hidden = false;
    $('batch-title').textContent = '配置先を確認';
    $('batch-count').textContent = files.length + '点';
    $('batch-apply').disabled = false;
    $('batch-apply').textContent = s.asCopy ? 'コピーに配置' : '配置する';
    $('batch-back').textContent = s.fromSource ? '戻る' : 'キャンセル';
    updateLayout(plan);
    rule.value = 'slots';
    rule.options[0].textContent = plan.start ? plan.labels[plan.start] + 'から' : '枠順';
    rule.options[2].textContent = plan.project.mode === 'spin' ? '手前に来る順' : ['mystery','cards'].includes(plan.project.mode) ? 'めくる順' : '登場順';
    const append = Batch.canAppend(s.project, files.length);
    rule.querySelector('[value=append]').hidden = !append;
    rule.disabled = plan.labels.length < 2 && !append;
    $('batch-sort').disabled = $('batch-reverse').disabled = files.length < 2;
    renderRows();
    checkSources(s, files);
    if (dialog.open) $('batch-apply').focus();
  }
  function open(options) {
    if (dialog.open) {
      Drop.release(options.files);
      return;
    }
    session = Object.assign({previews:window.CardMediaThumbs.createQueue(), selected:[], fromSource:!options.files, limit:Batch.capacity(options.project)}, options);
    try {
      $('batch-destination').textContent = options.destination || '';
      $('batch-destination').title = options.destination || '';
      if (options.files) {
        review(options.files);
      } else {
        session.items = libraryItems();
        $('batch-search').value = '';
        showSource();
      }
      dialog.showModal();
      $(options.files ? 'batch-apply' : 'batch-browse').focus();
    } catch (error) {
      dismiss();
      options.error(error);
    }
  }
  function picked(files) {
    if (!files || !files.length) return;
    try { review(files); }
    catch (error) { Drop.release(files); message(error); }
  }
  $('batch-browse').addEventListener('click', async () => {
    const current = session;
    if (Bridge.hasHost && Bridge.pickMedia) {
      try {
        const found = await Bridge.pickMedia(current.limit > 1);
        if (found && current === session && !current.plan) picked(Array.isArray(found) ? found : [found]);
      } catch (error) { if (current === session) message(error); }
    } else {
      $('batch-input').value = '';
      $('batch-input').click();
    }
  });
  $('batch-input').addEventListener('change', function () {
    if (!session || session.plan || !this.files.length) return;
    try { picked(Drop.fromInput(this.files)); } catch (error) { message(error); }
  });
  Drop.bind(dialog, {
    multiple:true, limit:12, available:() => dialog.open && session && !session.plan,
    target:() => dialog, receive:picked, error:message
  });
  $('batch-search').addEventListener('input', renderLibrary);
  list.addEventListener('click', event => {
    if (!session || session.plan) return;
    if (event.target.closest('.batch-more')) {
      const start = session.shown;
      addLibraryPage();
      list.children[start].focus();
      return;
    }
    const button = event.target.closest('[data-pick]');
    if (!button) return;
    const index = Number(button.dataset.pick), selected = session.selected;
    const position = selected.indexOf(index);
    message();
    if (position >= 0) selected.splice(position, 1);
    else if (session.limit === 1) selected.splice(0, 1, index);
    else if (selected.length === session.limit) return message('この演出は' + session.limit + '点までです。');
    else selected.push(index);
    updateLibrarySelection();
  });
  rule.addEventListener('change', () => {
    const s = session, append = rule.value === 'append';
    message(s.sourceError);
    if (append !== s.plan.append) {
      try {
        s.plan = Batch.plan(s.project, s.files.length, s.start, s.loaded, append);
        s.slots = Batch.targets(s.plan, rule.value);
        updateLayout(s.plan);
        renderRows();
      } catch (error) { rule.value = 'custom'; message(error); }
    } else {
      s.slots = Batch.targets(s.plan, rule.value);
      updateSlots();
    }
  });
  rows.addEventListener('change', event => {
    const select = event.target.closest('.batch-target');
    if (!select) return;
    rule.value = 'custom';
    session.slots = Batch.retarget(session.slots, Number(select.parentNode.dataset.row), Number(select.value));
    updateSlots();
  });
  $('batch-sort').addEventListener('click', () => { session.byName = !session.byName; renderRows(); });
  $('batch-reverse').addEventListener('click', () => { session.reverse = !session.reverse; renderRows(); });
  $('batch-apply').addEventListener('click', () => {
    if (!session) return;
    if (!session.plan) return picked(session.selected.map(index => session.items[index]));
    try {
      const prepared = Batch.stage(session.plan, session.ordered, session.slots, $('batch-grid').checked);
      if (session.apply(prepared) === false) return;
      session.committed = true;
      dismiss();
    } catch (error) { message(error); }
  });
  $('batch-close').addEventListener('click', dismiss);
  $('batch-back').addEventListener('click', () => {
    if (session.fromSource && session.plan) showSource();
    else dismiss();
  });
  dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
  dialog.addEventListener('close', () => { if (!dialog.open) dispose(); });
  function openYouTube(link) {
    const current = session;
    if (!dialog.open || !current || current.plan) return;
    window.CardYouTube.open({
      link, length:current.project.duration, destination:'次の画面で配置先を選べます。',
      apply(file) {
        if (current !== session || !dialog.open || current.plan) throw new Error('素材を選び直してください。');
        picked([file]);
      }
    });
  }
  $('batch-youtube').addEventListener('click',()=>openYouTube());
  window.CardBatchPanel = {open,openYouTube};
}());
