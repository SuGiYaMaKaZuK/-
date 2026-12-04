'use strict';
const scene = require('./showcase');
const {readFrames} = require('./alpha-source');

module.exports = async function* showcaseFrames(project, sources, options, signal) {
  const canvas = options.createCanvas(project.width,project.height);
  const ctx = canvas.getContext('2d',{willReadFrequently:true});
  const backdrop = scene.renderBackdrop(project, options.createCanvas);
  const card = project.cards[0], source = sources[0];
  let frames, layer, layerContext, pixels;
  if (source) {
    const box = scene.layout(project);
    const fit = Math.min(1, box.size*box.scale*card.mediaScale/100 / Math.max(source.width,source.height));
    const size = {width:Math.max(1,Math.round(source.width*fit)),height:Math.max(1,Math.round(source.height*fit))};
    layer = options.createCanvas(size.width,size.height);
    layerContext = layer.getContext('2d'); pixels = layerContext.createImageData(size.width,size.height);
    frames = readFrames({size, path:card.mediaPath, ffmpegPath:options.ffmpegPath || 'ffmpeg',
      fps:project.fps, duration:project.duration, offset:card.mediaOffset, decoder:source.decoder,
      single:card.mediaType==='image', rgba:true, signal});
  }
  try {
    const count = Math.ceil(project.duration*project.fps-1e-8);
    for (let frame=0; frame<count; frame++) {
      if(signal.aborted) throw Object.assign(new Error('書き出しを中止しました。'),{code:'CANCELLED'});
      if (frames && (!frame || card.mediaType==='video')) {
        const next=await frames.next();
        if(!next.done){pixels.data.set(next.value);layerContext.putImageData(pixels,0,0);}
      }
      ctx.clearRect(0,0,canvas.width,canvas.height);
      scene.draw(ctx,project,frame/project.fps,layer,backdrop);
      const rgba=ctx.getImageData(0,0,canvas.width,canvas.height).data;
      yield Buffer.from(rgba.buffer,rgba.byteOffset,rgba.byteLength);
    }
  } finally { if(frames) await frames.return(); }
};
