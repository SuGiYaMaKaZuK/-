'use strict';
const scene = require('./pips');

// The flag can move even when its square is already lit. Cache only matching
// settled poses, including the first slot in reverse or custom order.
function staticState(settings, time) {
  const flag = scene.flagPose(settings, time);
  if (flag && flag.moving) return -1;
  let lit = 0;
  for (let i = 0; i < settings.count; i++) {
    const p = scene.phase(settings, time, i);
    if (p.glow > 0 || (p.fill > 0 && p.fill < 1)) return -1;
    if (p.fill === 1) lit++;
  }
  return flag ? lit + 16 : lit;
}

function framePlan(project) {
  return require('./held-frames').framePlan(project,time=>staticState(project.pips,time));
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
