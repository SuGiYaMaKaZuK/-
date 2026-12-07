(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.CardMotionOrder = api;
}(typeof window === 'undefined' ? this : window, function () {
  'use strict';
  function preset(kind, count) {
    var slots = Array.from({length:count}, function (_, i) { return i; });
    if (kind === 'reverse') return slots.reverse();
    if (kind === 'center') {
      var center = (count - 1) / 2;
      slots.sort(function (a, b) { return Math.abs(a-center) - Math.abs(b-center) || a-b; });
    }
    return slots;
  }
  // Keep surviving slots in their chosen order when the number of elements changes.
  function indices(settings, count) {
    var natural = preset('forward', count);
    if (!settings || !Array.isArray(settings.motionOrder)) return natural;
    var order = [];
    settings.motionOrder.forEach(function (i) {
      if (Number.isInteger(i) && i >= 0 && i < count && !order.includes(i)) order.push(i);
    });
    return order.concat(natural.filter(function (i) { return !order.includes(i); }));
  }
  function rank(settings, i, count) {
    if (!settings || !settings.motionOrder) return i;
    return indices(settings, count).indexOf(i);
  }
  return {preset:preset, indices:indices, rank:rank};
}));
