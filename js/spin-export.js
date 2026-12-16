'use strict';
const spin=require('./spin');
const graphics=require('./spin-render');
const {readFrames}=require('./alpha-source');

// Decode only the visible part plus filter taps. Keep extra sampling headroom
// for the near corners. Do not enlarge a source just to pipe it back to JS.
function viewport(base,card,source) {
  const {width:w,height:h}=source, rect=spin.crop(base,card,w,h);
  const x=Math.max(0,2*Math.floor(rect.x*w/2)-4), y=Math.max(0,2*Math.floor(rect.y*h/2)-4);
  const width=Math.min(w,2*Math.ceil((rect.x+rect.width)*w/2)+4)-x;
  const height=Math.min(h,2*Math.ceil((rect.y+rect.height)*h/2)+4)-y;
  if (width<=0 || height<=0) return null;
  const scale=Math.min(1,1.25*base.width/(w*rect.width));
  return {
    viewport:width===w && height===h ? null : {x,y,width,height},
    size:{width:Math.ceil(width*scale),height:Math.ceil(height*scale)},
    crop:{x:(w*rect.x-x)/width,y:(h*rect.y-y)/height,width:w*rect.width/width,height:h*rect.height/height}
  };
}

async function* frames(project,sources,options,signal) {
  const base=spin.layout(project), readers=new Map(), inputs=[];
  const renderer=graphics.create(options.createCanvas,{software:options.softwareSpin,onFallback:options.onSpinFallback});
  const stop=()=>{ for (const reader of readers.values()) reader.controller.abort(); };
  signal.addEventListener('abort',stop,{once:true});
  try {
    for (const [i,source] of sources.entries()) {
      if (!source) continue;
      const card=project.cards[i], box=viewport(base,card,source);
      if (!box) continue;
      const offset=card.mediaType==='video'?card.mediaOffset:0;
      const single=card.mediaType==='image' && source.singleImage;
      const key=JSON.stringify([card.mediaPath,offset,single,box.size,box.viewport]);
      let reader=readers.get(key);
      if (!reader) {
        const controller=new AbortController();
        const stream=readFrames({size:box.size,viewport:box.viewport,path:card.mediaPath,offset,
          ffmpegPath:options.ffmpegPath || 'ffmpeg',fps:project.fps,duration:project.duration,
          decoder:source.decoder,rgba:true,single,signal:controller.signal,limitThreads:true,holdLast:true});
        reader={controller,stream,targets:[],single,done:false};
        readers.set(key,reader);
      }
      inputs[i]={...box.size,crop:box.crop};
      reader.targets.push(inputs[i]);
    }
    const count=Math.ceil(project.duration*project.fps-1e-8);
    async function advance(reader) {
      if (reader.done) return;
      const result=await reader.stream.next();
      if (!result.done) for (const target of reader.targets) target.pixels=result.value;
      reader.done=result.done || reader.single;
      if (reader.single) await reader.stream.return();
    }
    for (let i=0;i<count;i++) {
      if (signal.aborted) throw Object.assign(new Error('書き出しを中止しました。'),{code:'CANCELLED'});
      await Promise.all(Array.from(readers.values(),advance));
      const pixels=renderer.frame(project,i/project.fps,inputs);
      yield Buffer.from(pixels.buffer,pixels.byteOffset,pixels.byteLength);
    }
  } finally {
    signal.removeEventListener('abort',stop);
    stop();
    renderer.dispose();
    await Promise.all(Array.from(readers.values(),r=>r.stream.return()));
  }
}
module.exports=frames;
module.exports.viewport=viewport;
