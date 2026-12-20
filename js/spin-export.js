'use strict';
const spin=require('./spin');
const graphics=require('./spin-render');
const {readFrames,canCarryAlpha}=require('./alpha-source');

// Decode only the visible part plus filter taps. Keep extra sampling headroom
// for the near corners. Do not enlarge a source just to pipe it back to JS.
function viewport(base,card,source,displayWidth=base.width) {
  const {width:w,height:h}=source, rect=spin.crop(base,card,w,h);
  const x=Math.max(0,2*Math.floor(rect.x*w/2)-4), y=Math.max(0,2*Math.floor(rect.y*h/2)-4);
  const width=Math.min(w,2*Math.ceil((rect.x+rect.width)*w/2)+4)-x;
  const height=Math.min(h,2*Math.ceil((rect.y+rect.height)*h/2)+4)-y;
  if (width<=0 || height<=0) return null;
  const scale=Math.min(1,1.25*Math.max(base.width,displayWidth)/(w*rect.width));
  return {
    viewport:width===w && height===h ? null : {x,y,width,height},
    size:{width:Math.ceil(width*scale),height:Math.ceil(height*scale)},
    crop:{x:(w*rect.x-x)/width,y:(h*rect.y-y)/height,width:w*rect.width/width,height:h*rect.height/height}
  };
}

// The identical set of stills can pass the camera several times per turn.
// Reuse a phase only if the repeat falls exactly on the output frame grid.
// A changing tilt/scale, a playing video or a multi-frame image must advance.
function orbitPeriod(project,items) {
  const s=project.spin;
  if (s.motion==='pulse' || (s.motion==='wave' && s.tilt!==0)) return 0;
  if (!s.turns) return 1;
  const sets=items.count/items.indices.length;
  const duration=spin.pickup.start(project), scale=1e6;
  // Use integer microseconds and microturns for the GCD. Do not round an
  // arbitrary user value to the nearest periodic speed.
  const micros=Math.round(duration*scale), speed=Math.round(s.turns*scale);
  if (micros/scale!==duration || speed/scale!==s.turns || !Number.isInteger(project.fps)) return 0;
  let a=micros*project.fps, b=speed*sets;
  while (b) { const r=a%b; a=b; b=r; }
  return micros*project.fps/a;
}

function framePlan(project,sources) {
  const still=i=>!project.cards[i].mediaPath ||
    (project.cards[i].mediaType==='image' && sources[i] && sources[i].singleImage);
  const items=spin.sequence(project), pick=spin.pickup.transition(project,project.duration,items);
  const count=Math.ceil(project.duration*project.fps-1e-8);
  const start=spin.pickup.start(project);
  const intro=pick?Math.min(count,Math.ceil(start*project.fps-1e-8)):count;
  const period=items.indices.every(still)?orbitPeriod(project,items):0;
  const end=pick && still(pick.slot)?Math.min(count,Math.ceil((start+pick.seconds)*project.fps-1e-8)):count;
  if (!Number.isInteger(project.fps) || ((!period || period>=intro) && end>=count-1)) return null;
  const held=require('./held-frames'), draw=[],timeline=[];
  function append(first,last,cycle) {
    const run=last-first;
    if (run<=0) return;
    const startIndex=draw.length;
    // Avoid reopening the compact movie once per frame on very short cycles.
    const length=cycle?Math.min(run,Math.ceil(held.blockSize(run)/cycle)*cycle):run;
    for(let i=0;i<length;i++) draw.push(first+(cycle?i%cycle:i));
    for(let i=0;i<run;i++) timeline.push(startIndex+i%length);
  }
  append(0,intro,period);
  append(intro,end,0);
  append(end,count,1);
  return held.worthwhile(project,count-draw.length,count)?{draw,timeline}:null;
}

async function* frames(project,sources,options,signal,plan,compact) {
  const base=spin.layout(project), readers=new Map(), inputs=[];
  const pick=spin.pickup.transition(project,project.duration,base.items);
  const settled=pick?spin.pickup.start(project)+pick.seconds:Infinity;
  const restartFrame=spin.pickup.restartFrame(project,pick);
  const renderer=graphics.create(options.createCanvas,{software:options.softwareSpin,onFallback:options.onSpinFallback});
  const stop=()=>{ for (const reader of readers.values()) reader.controller.abort(); };
  signal.addEventListener('abort',stop,{once:true});
  try {
    for (const [i,source] of sources.entries()) {
      if (!source) continue;
      const chosen=pick && i===pick.slot;
      const card=project.cards[i], box=viewport(base,card,source,chosen?spin.pickup.layout(project).width:base.width);
      if (!box) continue;
      const offset=card.mediaType==='video'?card.mediaOffset:0;
      const single=card.mediaType==='image' && source.singleImage;
      const key=JSON.stringify([card.mediaPath,offset,single,box.size,box.viewport]);
      let reader=readers.get(key);
      if (!reader) {
        const controller=new AbortController();
        const extent=box.viewport || source;
        const downsample=box.size.width<extent.width || box.size.height<extent.height;
        const request={size:box.size,viewport:box.viewport,path:card.mediaPath,offset,
          panelMedia:true,filterAlpha:downsample && (source.decoder || canCarryAlpha(source.pixelFormat)),
          ffmpegPath:options.ffmpegPath || 'ffmpeg',fps:project.fps,duration:project.duration,
          decoder:source.decoder,frameRate:source.frameRate,rgba:true,single,signal:controller.signal,limitThreads:true,holdLast:true};
        reader={controller,request,stream:readFrames(request),targets:[],single,done:false};
        readers.set(key,reader);
      }
      if (chosen) reader.chosen=true;
      inputs[i]={...box.size,crop:box.crop};
      reader.targets.push(inputs[i]);
    }
    const count=compact?plan.draw.length:Math.ceil(project.duration*project.fps-1e-8);
    let complete=false,restart=false,held;
    async function advance(reader) {
      if (restart && reader.chosen) {
        // A short source may have reached EOF during the orbit.
        await reader.stream.return();
        reader.stream=readFrames(reader.request);
        reader.done=false;
      }
      if (reader.done) return;
      if (complete && !reader.chosen) {
        reader.done=true;
        await reader.stream.return();
        return;
      }
      const result=await reader.stream.next();
      if (!result.done) {
        // When e.g. 30 fps footage is placed in a 60 fps ring, FFmpeg
        // provides a fresh buffer for each repeated frame. Retain the
        // texture only on a byte-for-byte match, never by guessing timestamps.
        const previous=reader.targets[0].pixels;
        const repeat=reader.request.frameRate<project.fps && previous && previous.equals(result.value);
        if (!repeat) for (const target of reader.targets) target.pixels=result.value;
      }
      reader.done=result.done || reader.single;
      if (reader.single) await reader.stream.return();
    }
    for (let n=0;n<count;n++) {
      // Even a fallback export uses the same canonical phase. This avoids
      // rounding drift at identical angles computed several turns apart.
      const i=plan?plan.draw[compact?n:plan.timeline[n]]:n;
      if (signal.aborted) throw Object.assign(new Error('書き出しを中止しました。'),{code:'CANCELLED'});
      if (held) {yield held;continue;}
      const time=i/project.fps;
      complete=time>=settled-1e-9;
      restart=i===restartFrame;
      await Promise.all(Array.from(readers.values(),advance));
      const pixels=renderer.frame(project,time,inputs);
      const frame=Buffer.from(pixels.buffer,pixels.byteOffset,pixels.byteLength);
      if (complete && Array.from(readers.values()).every(r=>r.done)) held=frame;
      yield frame;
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
module.exports.framePlan=framePlan;
