'use strict';
const scene = require('./mystery');
const {readFrames} = require('./alpha-source');

module.exports = async function* mysteryFrames(project, sources, options, signal) {
  const canvas = options.createCanvas(project.width, project.height);
  const ctx = canvas.getContext('2d', {willReadFrequently:true});
  const board = scene.layout(project), item = scene.itemBox(project);
  const cards = project.cards.slice(0,5), readers = [], images = [];
  try {
    for (let index=0; index<cards.length; index++) {
      const card = cards[index], source = sources[index];
      if (!source) continue;
      // Decode at the highest displayed resolution without upscaling the original.
      const slot = board[index];
      const art = scene.artBox(slot);
      const fit = Math.min(art.w/source.width,art.h/source.height)*1.14;
      const showcase = index===project.mystery.itemIndex ? item.size*.9/Math.max(source.width,source.height) : 0;
      const factor = Math.min(1,Math.max(fit,showcase)*card.mediaScale/100);
      const size = {width:Math.max(1,Math.round(source.width*factor)),height:Math.max(1,Math.round(source.height*factor))};
      const target = options.createCanvas(size.width,size.height), targetCtx = target.getContext('2d');
      const pixels = targetCtx.createImageData(size.width,size.height);
      const frames = readFrames({size, path:card.mediaPath, ffmpegPath:options.ffmpegPath || 'ffmpeg',
        fps:project.fps, duration:project.duration, offset:card.mediaType==='video' ? card.mediaOffset : 0,
        decoder:source.decoder, single:card.mediaType!=='video', rgba:true, signal});
      readers[index] = {frames, target, targetCtx, pixels, still:card.mediaType!=='video'};
    }
    const count = Math.ceil(project.duration*project.fps - 1e-8);
    for (let frame=0; frame<count; frame++) {
      if (signal.aborted) throw Object.assign(new Error('書き出しを中止しました。'),{code:'CANCELLED'});
      const time = frame/project.fps;
      for (let i=0; i<readers.length; i++) {
        const reader = readers[i];
        if (!reader || time<scene.start(project,i) || (reader.still && images[i])) continue;
        if (i!==project.mystery.itemIndex && time>=project.mystery.revealAt+scene.transitionDuration(project)) {
          await reader.frames.return(); readers[i]=null; continue;
        }
        const next = await reader.frames.next();
        if (next.done) continue;
        reader.pixels.data.set(next.value); reader.targetCtx.putImageData(reader.pixels,0,0);
        images[i]=reader.target;
      }
      scene.draw(ctx,project,time,images);
      const rgba = ctx.getImageData(0,0,project.width,project.height).data;
      yield Buffer.from(rgba.buffer,rgba.byteOffset,rgba.byteLength);
    }
  } finally {
    for (const reader of readers) if (reader) await reader.frames.return();
  }
};
