'use strict';
const studio=require('./studio');
const {readFrames}=require('./alpha-source');
const defaults={
  sourceScale:studio.sourceScale, start:studio.start, draw:require('./studio-scenes').draw
};

// Use one bounded reader per active slot. Holds are compacted only for
// still media so a video never skips source frames or loses its in-point.
module.exports=async function* canvasFrames(project,sources,options,signal,plan,compact,scene=defaults) {
  const canvas=options.createCanvas(project.width,project.height);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const readers=[], images=[];
  try {
    for (const [index,source] of sources.entries()) {
      if (!source) continue;
      const card=project.cards[index];
      const fit=scene.sourceScale(project,source,index);
      const size={width:Math.max(1,Math.ceil(source.width*fit)),height:Math.max(1,Math.ceil(source.height*fit))};
      const layer=options.createCanvas(size.width,size.height), layerCtx=layer.getContext('2d');
      const single=card.mediaType==='image' && source.singleImage;
      const frames=readFrames({size,path:card.mediaPath,ffmpegPath:options.ffmpegPath || 'ffmpeg',
        fps:project.fps,duration:project.duration,offset:card.mediaType==='video'?card.mediaOffset:0,
        decoder:source.decoder,rgba:true,single,signal});
      readers[index]={layer,ctx:layerCtx,pixels:layerCtx.createImageData(size.width,size.height),frames,single};
    }
    const count=compact ? plan.draw.length : Math.ceil(project.duration*project.fps-1e-8);
    let previousIndex, previousPixels;
    for(let frame=0;frame<count;frame++){
      if(signal.aborted)throw Object.assign(new Error('書き出しを中止しました。'),{code:'CANCELLED'});
      const index=plan ? plan.draw[compact ? frame : plan.timeline[frame]] : frame;
      if(index===previousIndex){yield previousPixels;continue;}
      const time=index/project.fps;
      for(const [i,reader] of readers.entries()){
        if(!reader || time<scene.start(project,i) || (reader.single && images[i]))continue;
        const result=await reader.frames.next();
        if(!result.done){
          reader.pixels.data.set(result.value);reader.ctx.putImageData(reader.pixels,0,0);images[i]=reader.layer;
        }
        if(reader.single)await reader.frames.return();
      }
      if(!scene.opaque)ctx.clearRect(0,0,canvas.width,canvas.height);
      scene.draw(ctx,project,time,images,options.createCanvas);
      const rgba=ctx.getImageData(0,0,canvas.width,canvas.height).data;
      previousIndex=index;
      previousPixels=Buffer.from(rgba.buffer,rgba.byteOffset,rgba.byteLength);
      yield previousPixels;
    }
  } finally {
    for(const reader of readers)if(reader)await reader.frames.return();
  }
};
