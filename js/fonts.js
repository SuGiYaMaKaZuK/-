(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.CardFonts = api;
}(typeof window !== 'undefined' ? window : this, function () {
  'use strict';
  function valid(name) {
    return name === undefined || (typeof name === 'string' && name.length <= 128 && !/[\x00-\x1f\x7f]/.test(name));
  }
  function family(name, fallback) {
    if (!name || !valid(name) || !name.trim()) return fallback;
    var quoted = name.trim().replace(/["\\]/g, '\\$&');
    return '"' + quoted + '",' + fallback;
  }
  // Use one Japanese family for the whole run, including Latin letters and digits.
  var japaneseSans = '"Yu Gothic","Meiryo","Noto Sans CJK JP",sans-serif';
  function hasJapanese(text) {
    return /[\u3000-\u30ff\u31f0-\u31ff\u3400-\u9fff\uf900-\ufaff\uff61-\uff9f]/.test(text);
  }
  function textFamily(name, text, fallback) {
    return family(name, hasJapanese(text) ? japaneseSans : fallback);
  }
  // Canvas fillText(maxWidth) can condense only the horizontal axis.
  // Measure at the intended size and shrink the font in both axes if needed.
  function fit(ctx, text, weight, size, familyName, width) {
    var prefix = weight + ' ', suffix = 'px ' + familyName;
    ctx.font = prefix + size + suffix;
    var advance = ctx.measureText(text).width;
    if (advance > width && width > 0) {
      size *= width / advance;
      ctx.font = prefix + size + suffix;
    }
    return size;
  }
  return {valid:valid, family:family, textFamily:textFamily, hasJapanese:hasJapanese, fit:fit};
}));
