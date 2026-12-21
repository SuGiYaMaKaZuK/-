// A source monitor, independent of the composition clock. Only Apply edits a card.
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const dialog = $('source-playhead'), range = $('playhead-range'), seconds = $('playhead-seconds');
  const picture = $('playhead-picture'), message = $('playhead-message'), play = $('playhead-play');
  const apply = $('playhead-apply'), previous = $('playhead-prev'), next = $('playhead-next');
  const current = $('playhead-current'), start = $('playhead-start');
  const bridge = window.CardBridge;
  const limit = 86400;
  let session = null;

  function format(value) {
    const ms = Math.round(value * 1000), minutes = Math.floor(ms / 60000);
    const pad = n => String(n).padStart(2, '0');
    const prefix = minutes >= 60 ? Math.floor(minutes / 60) + ':' + pad(minutes % 60) : String(minutes);
    return prefix + ':' + pad(Math.floor(ms / 1000) % 60) + '.' + String(ms % 1000).padStart(3, '0');
  }
  function bound(s, time) {
    // Avoid sub-microsecond floating-point residue after stepping back to zero.
    return Math.min(s.max, time < .0000005 ? 0 : time);
  }
  function display(s, typing) {
    if (!typing) seconds.value = s.time.toFixed(3);
    const valid = !typing || (Number.isFinite(seconds.valueAsNumber) && seconds.valueAsNumber >= 0 &&
      seconds.valueAsNumber <= (s.duration || limit) && seconds.valueAsNumber <= limit);
    seconds.setAttribute('aria-invalid', String(!valid));
    apply.disabled = !valid;
    range.value = s.time;
    range.setAttribute('aria-valuetext', format(s.time));
    $('playhead-time').textContent = valid ? format(s.time) : '範囲外です';
    $('playhead-duration').textContent = s.duration ? format(s.duration) : '長さ不明';
    previous.disabled = s.time <= 0;
    next.disabled = s.time >= s.max;
    play.disabled = !s.ready || s.fallback;
    range.disabled = !s.duration;
    play.textContent = s.playing ? 'Ⅱ' : '▶';
    play.title = s.fallback ? '静止画で確認できます' : (s.playing ? '一時停止' : '素材を再生') + '（スペース）';
    play.setAttribute('aria-label', s.playing ? '素材を一時停止' : '素材を再生');
  }
  function setDuration(s, duration) {
    if (!Number.isFinite(duration) || duration <= 0) return;
    s.duration = duration;
    // Never seek to the EOF timestamp. The final displayed frame is selectable.
    s.max = Math.min(limit, Math.max(0, Math.ceil(duration * 1000 - 1e-6) - 1) / 1000);
    s.time = bound(s, s.time);
    range.max = s.max;
    seconds.max = Math.min(limit, duration);
    display(s);
  }
  function pause(s) {
    if (!s.playing) return;
    s.playing = false;
    cancelAnimationFrame(s.tick);
    s.video.pause();
    s.time = bound(s, s.video.currentTime);
    display(s);
  }
  function finish(save) {
    const s = session;
    if (!s || (save && apply.disabled)) return;
    pause(s);
    session = null;
    clearTimeout(s.timeout);
    clearTimeout(s.timer);
    cancelAnimationFrame(s.seek);
    if (s.request) s.request.abort();
    const still = save && s.ready && !s.fallback && !s.video.seeking &&
      Math.abs(s.video.currentTime - s.time) < .0005 ? window.CardMediaThumbs.frame(s.video) : null;
    s.video.removeAttribute('src');
    s.video.load();
    picture.replaceChildren();
    if (dialog.open) dialog.close();
    if (save) s.options.commit(s.time, still);
  }

  // For formats that CEP cannot decode, request only the frame the user settles on.
  function stillFrame(s) {
    if (!s.info) return;
    clearTimeout(s.timer);
    if (s.request) s.request.abort();
    const request = s.request = new AbortController();
    s.timer = setTimeout(async () => {
      try {
        const data = await bridge.playheadFrame(s.options.path, s.info, s.time, request.signal);
        if (session !== s || request.signal.aborted) return;
        const canvas = s.canvas;
        const ctx = canvas.getContext('2d');
        const frame = ctx.createImageData(canvas.width, canvas.height);
        frame.data.set(data);
        ctx.putImageData(frame, 0, 0);
        message.textContent = '';
      } catch (_) {
        if (session === s && !request.signal.aborted) message.textContent = 'この位置を表示できません。秒数で指定できます。';
      }
    }, 100);
  }
  async function fallback(s) {
    if (session !== s || s.fallback) return;
    clearTimeout(s.timeout);
    pause(s);
    s.fallback = true;
    s.video.removeAttribute('src');
    s.video.load();
    picture.replaceChildren();
    display(s);
    const unavailable = '映像を表示できません。秒数で指定できます。';
    if (!s.options.path || !bridge.playheadInfo) { message.textContent = unavailable; return; }
    s.request = new AbortController();
    s.timeout = setTimeout(() => s.request.abort(), 12000);
    message.textContent = '動画を確認中…';
    try {
      const info = await bridge.playheadInfo(s.options.path, s.request.signal);
      if (session !== s) return;
      s.info = info;
      setDuration(s, info.duration);
      s.canvas = document.createElement('canvas');
      s.canvas.width = info.width;
      s.canvas.height = info.height;
      picture.replaceChildren(s.canvas);
      stillFrame(s);
    } catch (_) {
      if (session === s) message.textContent = unavailable;
    } finally { clearTimeout(s.timeout); }
  }
  function seek(s) {
    if (s.fallback) { stillFrame(s); return; }
    if (!s.video.readyState || s.seek) return;
    s.seek = requestAnimationFrame(() => {
      s.seek = 0;
      if (session !== s || s.fallback || s.playing) return;
      try { s.video.currentTime = s.time; } catch (_) { fallback(s); }
    });
  }
  function move(value, typing) {
    const s = session;
    pause(s);
    if (Number.isFinite(value)) s.time = bound(s, value);
    display(s, typing);
    if (!apply.disabled) seek(s);
  }
  function step(direction, large) {
    const s = session;
    pause(s);
    move(s.time + direction * (large ? 1 : 1 / s.options.fps));
  }
  function toggle() {
    const s = session;
    if (play.disabled) return;
    if (s.playing) { pause(s); return; }
    if (s.time >= s.max) s.time = 0;
    if (s.seek || Math.abs(s.video.currentTime - s.time) > .0001) {
      try { s.video.currentTime = s.time; } catch (_) { fallback(s); return; }
    }
    s.playing = true;
    function tick() {
      if (session !== s || !s.playing) return;
      s.time = bound(s, s.video.currentTime);
      display(s);
      s.tick = requestAnimationFrame(tick);
    }
    tick();
    s.video.play().catch(() => {
      if (session === s && s.playing) fallback(s);
    });
  }
  function open(options) {
    if (session) return;
    const video = document.createElement('video');
    const s = session = {options, video, time:options.offset, max:limit, duration:0,
      playing:false, ready:false, fallback:false};
    $('playhead-file').textContent = options.name;
    $('playhead-file').title = options.name;
    previous.title = '1コマ戻る（出力 ' + options.fps + ' fps・←）';
    next.title = '1コマ進む（出力 ' + options.fps + ' fps・→）';
    current.disabled = options.current == null;
    current.title = current.disabled ? 'この枠が登場してから使えます' : '演出プレビューで表示中の場面に移動';
    range.max = seconds.max = limit;
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.addEventListener('loadedmetadata', () => {
      if (session !== s || s.fallback) return;
      if (!video.videoWidth || !Number.isFinite(video.duration) || video.duration <= 0) return fallback(s);
      setDuration(s, video.duration);
      if (document.activeElement === $('playhead-close')) range.focus({preventScroll:true});
      seek(s);
    });
    video.addEventListener('loadeddata', () => {
      if (session !== s || s.fallback) return;
      clearTimeout(s.timeout);
      message.textContent = '';
      s.ready = true;
      display(s);
    });
    video.addEventListener('ended', () => {
      if (session === s && s.playing) move(s.max);
    });
    video.addEventListener('error', () => fallback(s));
    message.textContent = '読み込み中…';
    picture.replaceChildren(video);
    display(s);
    dialog.showModal();
    $('playhead-close').focus();
    s.timeout = setTimeout(() => fallback(s), 6000);
    video.src = options.url;
  }

  range.addEventListener('input', () => move(Math.round(range.valueAsNumber * 1000) / 1000));
  seconds.addEventListener('focus', () => { pause(session); seconds.select(); });
  seconds.addEventListener('input', () => move(seconds.valueAsNumber, true));
  play.addEventListener('click', toggle);
  start.addEventListener('click', () => move(0));
  current.addEventListener('click', () => move(session.options.current));
  previous.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  apply.addEventListener('click', () => finish(true));
  $('playhead-close').addEventListener('click', () => finish(false));
  dialog.addEventListener('cancel', event => { event.preventDefault(); finish(false); });
  dialog.addEventListener('close', () => { if (!dialog.open) finish(false); });
  window.addEventListener('beforeunload', () => finish(false));
  dialog.addEventListener('keydown', event => {
    if (!session || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (event.key === 'Enter' && (event.target === seconds || event.target === range)) {
      event.preventDefault(); finish(true);
    } else if (event.target !== seconds && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault(); step(event.key === 'ArrowLeft' ? -1 : 1, event.shiftKey);
    } else if (event.key === ' ' && !event.repeat && (event.target === range || event.target === dialog)) {
      event.preventDefault(); toggle();
    }
  });
  window.CardSourcePlayhead = {open, format};
}());
