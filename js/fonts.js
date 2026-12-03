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
  return {valid: valid, family: family};
}));
