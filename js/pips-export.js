'use strict';
const scene = require('./pips');

// Once the fill is complete and the glow has gone, a pip has no remaining
// time-dependent drawing state. Two rendered holds with the same lit pips match.
function staticState(settings, time) {
  let lit = 0;
  for (let i = 0; i < settings.count; i++) {
    const p = scene.phase(settings, time, i);
    if (p.glow > 0 || (p.fill > 0 && p.fill < 1)) return -1;
    if (p.fill === 1) lit++;
  }
  return lit;
}

function framePlan(project) {
  const count = Math.ceil(project.duration * project.fps - 1e-8);
  const draw = [], timeline = [], held = require('./held-frames');
  let frame = 0;
  while (frame < count) {
    const first = frame++;
    const state = staticState(project.pips, first / project.fps);
    if (state >= 0) {
      while (frame < count && staticState(project.pips, frame / project.fps) === state) frame++;
    }
    const length = frame-first, copies = held.blockSize(length), start = draw.length;
    for (let i=0;i<copies;i++) draw.push(first);
    for (let i=0;i<length;i++) timeline.push(start+i%copies);
  }
  return {draw, timeline};
}

async function* frames(project, options, signal, plan, compact) {
  const canvas = options.createCanvas(project.width, project.height);
  const ctx = canvas.getContext('2d', {willReadFrequently:true});
  let lastIndex, buffer;
  const count = compact ? plan.draw.length : plan.timeline.length;
  for (let frame = 0; frame < count; frame++) {
    if (signal.aborted) throw Object.assign(new Error('書き出しを中止しました。'), {code:'CANCELLED'});
    const index = plan.draw[compact ? frame : plan.timeline[frame]];
    if (index !== lastIndex) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      scene.draw(ctx, project, index / project.fps);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      buffer = Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength);
      lastIndex = index;
    }
    yield buffer;
  }
}

module.exports = {framePlan, frames};
