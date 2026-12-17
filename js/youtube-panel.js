(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const bridge = window.CardBridge, link = window.CardYouTubeLink;
  const dialog = $('youtube-dialog'), form = $('youtube-form'), url = $('youtube-link');
  const start = $('youtube-start'), length = $('youtube-length'), target = $('youtube-target');
  const error = $('youtube-error'), local = $('youtube-local'), submit = $('youtube-submit');
  let session = null;

  function setBusy(active) {
    $('youtube-fields').disabled = active;
    submit.disabled = active;
    local.disabled = active;
    $('youtube-progress').hidden = !active;
    $('youtube-note').hidden = active;
    $('youtube-cancel').textContent = active ? '中止' : 'キャンセル';
    if (active) {
      error.textContent = '';
      local.hidden = true;
      $('youtube-cancel').focus();
    }
  }
  function showError(message, fallback) {
    error.textContent = message;
    local.hidden = !(fallback && bridge.hasHost && bridge.pickMedia);
    error.scrollIntoView({block:'nearest'});
  }
  function readLink() {
    error.textContent = '';
    local.hidden = true;
    try { start.value = link.parse(url.value).start; }
    catch (_) { start.value = '0'; }
  }
  function open(options) {
    if (session || dialog.open || window.CardPanel.isBusy()) return;
    session = {options,controller:null};
    form.reset();
    url.value = options.link || '';
    readLink();
    length.value = Number(options.length.toFixed(3));
    target.replaceChildren();
    if (options.labels) options.labels.forEach((label,i)=>target.add(new Option(label,String(i))));
    target.value = String(options.slot || 0);
    $('youtube-target-row').hidden = !options.labels;
    $('youtube-destination').hidden = !options.destination;
    $('youtube-destination').textContent = options.destination || '';
    setBusy(false);
    dialog.showModal();
    url.focus();
    if (options.link) url.select();
    $('youtube-fields').parentElement.scrollTop = 0;
  }
  function clear() {
    if (session && session.controller) session.controller.abort();
    session = null;
    url.value = '';
    target.replaceChildren();
    error.textContent = '';
    $('youtube-state').textContent = '';
  }
  function dismiss() {
    clear();
    if (dialog.open) dialog.close();
  }
  function cancel() {
    if (session && session.controller) {
      session.controller.abort();
      $('youtube-state').textContent = '中止しています…';
    } else dismiss();
  }
  async function submitClip(fromFile) {
    const current = session;
    if (!current || current.controller) return;
    const slot = Number(target.value);
    let request;
    if (!fromFile) {
      try {
        request = link.request({link:url.value,start:start.value,length:length.value});
      } catch (e) {
        showError(e.message,false);
        return;
      }
      if (!bridge.hasHost || !bridge.importYouTube) {
        showError('Windows版Premiere ProのNOLAB-kidパネルで取り込めます。',true);
        return;
      }
    }
    const controller = current.controller = new AbortController();
    const progress = (message,percent) => {
      if (current !== session || controller.signal.aborted) return;
      const bar = $('youtube-progress').querySelector('progress');
      const known = Number.isFinite(percent);
      $('youtube-state').textContent = message + (known ? '　'+percent+'%' : '…');
      if (known) bar.value = percent; else bar.removeAttribute('value');
    };
    setBusy(true);
    progress(fromFile ? '動画を選択中' : '準備中');
    try {
      let file;
      if (fromFile) {
        file = await bridge.pickMedia(false);
        if (!file) return;
        file = {...file,resetOffset:true};
      } else file = await bridge.importYouTube(request,controller.signal,progress);
      if (session !== current || controller.signal.aborted) return;
      if (!file || !file.path || file.type !== 'video') throw new Error('動画ファイルを選択してください。');
      if (bridge.checkMediaFiles) await bridge.checkMediaFiles([file]);
      if (session !== current || controller.signal.aborted) return;
      current.options.apply(file,slot);
      dismiss();
    } catch (e) {
      if (session === current && !controller.signal.aborted) showError(e.message || '動画を取り込めませんでした。',true);
    } finally {
      if (current === session) {
        current.controller = null;
        if (controller.signal.aborted) dismiss();
        else {
          setBusy(false);
          if (fromFile) local.hidden = false;
          if (error.textContent) error.scrollIntoView({block:'nearest'});
        }
      }
    }
  }
  url.addEventListener('input',readLink);
  form.addEventListener('submit',e=>{e.preventDefault();submitClip(false);});
  local.addEventListener('click',()=>submitClip(true));
  $('youtube-close').addEventListener('click',cancel);
  $('youtube-cancel').addEventListener('click',cancel);
  dialog.addEventListener('cancel',e=>{e.preventDefault();cancel();});
  dialog.addEventListener('close',()=>{if (!dialog.open) clear();});
  window.addEventListener('pagehide',clear);

  // A paste only pre-fills the dialog. Never read the clipboard proactively
  // or intercept URLs intended for a caption, search box or other text input.
  document.addEventListener('paste',event=>{
    if (event.defaultPrevented || !event.clipboardData || session || window.CardPanel.isBusy()) return;
    if (event.target.isContentEditable || event.target.closest?.('input,textarea,select,[contenteditable]')) return;
    if (document.querySelector('dialog[open]:not(#editor-dialog):not(#batch-dialog)')) return;
    const text = event.clipboardData.getData('text/plain').trim();
    try { link.parse(text); } catch (_) { return; }
    if ($('batch-dialog').open) window.CardBatchPanel.openYouTube(text);
    else if ($('editor-dialog').open) window.CardPanel.openYouTube(text);
    else if (window.CardDiscordUI.getView() === 'videos') window.CardDiscordUI.openYouTube(text);
    if (dialog.open) event.preventDefault();
  });
  window.CardYouTube = {open};
}());
