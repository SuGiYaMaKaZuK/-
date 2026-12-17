(function (factory) {
  'use strict';
  // Keep URL parsing identical in the panel and at the Node boundary.
  const api = factory();
  if (typeof window !== 'undefined') window.CardYouTubeLink = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
}(function () {
  'use strict';

  const invalid = 'YouTubeの動画かショートのリンクを1件貼り付けてください。';
  function time(value) {
    const raw = ['string','number'].includes(typeof value) ? String(value).trim() : '';
    let n = NaN, match;
    if (/^\d+(?:\.\d+)?$/.test(raw)) n = Number(raw);
    else if (/^(?:\d+:)?\d+:[0-5]?\d(?:\.\d+)?$/.test(raw)) {
      const parts = raw.split(':').map(Number);
      if (parts.length === 2 || parts[1] < 60) n = parts.reduce((a,b) => a*60+b, 0);
    } else if (raw && (match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?$/i.exec(raw))) {
      n = Number(match[1] || 0)*3600 + Number(match[2] || 0)*60 + Number(match[3] || 0);
    }
    if (!Number.isFinite(n) || n < 0 || n > 86400) throw new Error('開始位置を秒数または分:秒で指定してください。');
    return Math.round(n*1000)/1000;
  }

  function parse(value) {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text || text.length > 2048 || /[\s\\\x00-\x1f]/.test(text)) throw new Error(invalid);
    const raw = /^https?:\/\//i.test(text) ? text : 'https://' + text;
    if (!/^https?:\/\/[a-z0-9.-]+\//i.test(raw)) throw new Error(invalid);
    let u;
    try { u = new URL(raw); } catch (_) { throw new Error(invalid); }
    let id;
    const host = u.hostname, path = u.pathname.replace(/\/$/, '');
    if (/^(?:www\.)?youtu\.be$/.test(host)) id = path.slice(1);
    if (/^(?:(?:www|m|music)\.)?youtube\.com$/.test(host)) {
      if (path === '/watch' && u.searchParams.getAll('v').length === 1) id = u.searchParams.get('v');
      else if (/^\/(?:shorts|embed|live)\/[^/]+$/.test(path)) id = path.split('/')[2];
    }
    if (/^(?:www\.)?youtube-nocookie\.com$/.test(host) && path.startsWith('/embed/')) id = path.slice(7);
    if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) throw new Error(invalid);
    const stamp = u.searchParams.get('t') || u.searchParams.get('start') ||
      u.searchParams.get('time_continue') || new URLSearchParams(u.hash.slice(1)).get('t');
    // Never pass arbitrary URL parameters, fragments or playlist IDs to the downloader.
    return {id, url:'https://www.youtube.com/watch?v=' + id, start:stamp ? time(stamp) : 0};
  }

  function request({link,start,length}) {
    const parsed = parse(link);
    const duration = typeof length === 'number' ? length :
      typeof length === 'string' && /^(?:\d+\.?\d*|\.\d+)$/.test(length.trim()) ? Number(length) : NaN;
    if (!Number.isFinite(duration) || duration < .5 || duration > 120) {
      throw new Error('長さは0.5〜120秒で指定してください。');
    }
    return {...parsed, start:start === undefined || start === '' ? parsed.start : time(start),
      length:Math.round(duration*1000)/1000};
  }
  return {parse, request, time};
}));
