(function () {
  'use strict';

  // A small snapshot keeps a video recognizable without leaving another decoder running.
  function frame(video) {
    if (!video.videoWidth || !video.videoHeight || video.readyState < 2) return null;
    const scale = Math.min(1, 120 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    try {
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      return canvas;
    } catch (_) { return null; }
  }
  function display(box, canvas) {
    if (canvas) box.replaceChildren(canvas);
    box.classList.toggle('has-video-frame', !!canvas);
  }

  // One visible clip at a time. Failed/unsupported codecs keep their play symbol.
  function createQueue() {
    const stills = new Map(), pending = new Map(), sources = new WeakMap();
    let active = null;
    function stop() {
      if (!active) return;
      const {timer, video} = active;
      active = null;
      clearTimeout(timer);
      video.onloadeddata = video.onerror = null;
      video.removeAttribute('src');
      video.load();
    }
    function next() {
      if (active || !pending.size) return;
      const [box, url] = pending.entries().next().value;
      pending.delete(box);
      const video = document.createElement('video');
      function finish(still) {
        if (!active || active.video !== video) return;
        stop();
        if (stills.size >= 40) stills.delete(stills.keys().next().value);
        stills.set(url, still);
        display(box, still);
        observer.unobserve(box);
        next();
      }
      active = {box, video, timer:setTimeout(() => finish(null), 3500)};
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.onloadeddata = () => finish(frame(video));
      video.onerror = () => finish(null);
      video.src = url;
    }
    const observer = typeof IntersectionObserver === 'function' && new IntersectionObserver(entries => {
      for (const entry of entries) {
        const box = entry.target;
        if (!box.isConnected) continue;
        if (entry.isIntersecting) pending.set(box, sources.get(box));
        else {
          pending.delete(box);
          if (active && box === active.box) stop();
        }
      }
      next();
    });
    function watch(box, url) {
      if (!observer || !url) return;
      if (stills.has(url)) return display(box, stills.get(url));
      sources.set(box,url);
      observer.observe(box);
    }
    function reset() {
      if (observer) observer.disconnect();
      pending.clear();
      stop();
    }
    return {watch, reset};
  }
  window.CardMediaThumbs = {frame, display, createQueue};
}());
