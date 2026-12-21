'use strict';

const scene=require('./impact');
const art=require('./impact-art');
const {readFrames,canCarryAlpha}=require('./alpha-source');
const held=require('./held-frames');

function framePlan(p,sources) {
  const moving=scene.slots(p).filter((slot,i)=>p.cards[slot].mediaPath &&
    !(p.cards[slot].mediaType==='image' && sources[i] && sources[i].singleImage));
  const plan=held.framePlan(p,t=>scene.stillState(p,t,moving));
  return held.worthwhile(p,plan.timeline.length-plan.draw.length,plan.timeline.length)?plan:null;
}

// Sample every active string with its own font. The file cache must also
// invalidate if the same family name starts mapping to different glyphs.
function fontStamp(p,make) {
  const hash=require('crypto').createHash('sha256'),canvas=make(520,80);
  try{
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    for(const s of scene.parts(p.impact.part)) {
      ctx.font='700 48px '+require('./fonts').family(p.impact[s.id+'Font'],'"Yu Gothic","Meiryo","Noto Sans CJK JP",sans-serif');
      for(const key of scene.fields[s.id]) {
        const text=Array.from(p.impact[key].normalize('NFC'));
        for(let offset=0;offset<text.length;offset+=8) {
          ctx.clearRect(0,0,520,80);
          ctx.fillText(text.slice(offset,offset+8).join(''),0,58,516);
          hash.update(ctx.getImageData(0,0,520,80).data);
        }
      }
    }
    return hash.digest('hex');
  }finally{canvas.width=canvas.height=1;}
}

// Decode only the visible rectangle plus a Lanczos guard band. A portrait
// clip behind a wide headline otherwise allocates several off-screen frames
// for each displayed frame. The rounded decode size must never change placement.
function viewport(p,slot,source) {
  const {width:w,height:h}=source, area=scene.artSize(p,slot);
  const rect=scene.mediaRect(p,slot,w,h);
  if(rect.x>=area.width || rect.y>=area.height || rect.x+rect.width<=0 || rect.y+rect.height<=0)return null;
  const ratio=Math.min(1,1.125*rect.zoom), pad=2*Math.ceil(2/ratio);
  const x=Math.max(0,2*Math.floor(-rect.x/(2*rect.zoom))-pad);
  const y=Math.max(0,2*Math.floor(-rect.y/(2*rect.zoom))-pad);
  const width=Math.min(w,2*Math.ceil((area.width-rect.x)/(2*rect.zoom))+pad)-x;
  const height=Math.min(h,2*Math.ceil((area.height-rect.y)/(2*rect.zoom))+pad)-y;
  const size={width:Math.ceil(width*ratio),height:Math.ceil(height*ratio)};
  return {crop:width===w && height===h?null:{x,y,width,height},size,
    rect:{x:rect.x+x*rect.zoom,y:rect.y+y*rect.zoom,width:width*rect.zoom,height:height*rect.zoom},
    scaled:size.width<width || size.height<height};
}

async function* frames(p,sources,options,signal,plan,compact) {
  const make=options.createCanvas,canvas=make(p.width,p.height);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const renderer=art.create(make),images=[],readers=[];
  const slots=scene.slots(p);
  try{
    for(const [index,source] of sources.entries()) {
      if(!source) continue;
      const slot=slots[index],win=scene.mediaWindow(p,slot);
      if(!win || win.from>=win.to) continue;
      const card=p.cards[slot], view=viewport(p,slot,source);
      // Preserve the fact a picture was assigned, even if moved outside the mask.
      if(!view){ images[slot]={empty:true};continue; }
      const {size,crop,rect,scaled}=view;
      const single=card.mediaType==='image' && source.singleImage;
      const stream=readFrames({size,viewport:crop,path:card.mediaPath,offset:card.mediaType==='video'?card.mediaOffset:0,
        ffmpegPath:options.ffmpegPath || 'ffmpeg',fps:p.fps,duration:win.to-win.from,signal,single,
        displayFrame:true,decoder:source.decoder,frameRate:source.frameRate,rgba:true,limitThreads:true,
        panelMedia:true,holdLast:true,filterAlpha:scaled && !!(source.decoder || canCarryAlpha(source.pixelFormat))});
      readers.push({win,stream,size,single,slot,rect});
    }
    async function advance(reader,t) {
      if(reader.done || t<reader.win.from-1e-9)return;
      if(t>=reader.win.to-1e-9) {
        reader.done=true;
        await reader.stream.return();
        return;
      }
      const {value,done}=await reader.stream.next();
      if(!done) {
        const {size,slot}=reader;
        if(!reader.ctx) {
          const layer=make(size.width,size.height);
          images[slot]={layer,rect:reader.rect};reader.ctx=layer.getContext('2d');
          reader.data=reader.ctx.createImageData(size.width,size.height);
        }
        reader.data.data.set(value);
        reader.ctx.putImageData(reader.data,0,0);
      }
      reader.done=reader.single || done;
      if(reader.single) await reader.stream.return();
    }
    const count=compact?plan.draw.length:Math.ceil(p.duration*p.fps-1e-8);
    let last,buffer;
    for(let i=0;i<count;i++) {
      if(signal.aborted)throw Object.assign(new Error('書き出しを中止しました。'),{code:'CANCELLED'});
      const n=plan?plan.draw[compact?i:plan.timeline[i]]:i;
      if(last!==n) {
        const t=n/p.fps;
        await Promise.all(readers.map(reader=>advance(reader,t)));
        ctx.clearRect(0,0,p.width,p.height);
        renderer.draw(ctx,p,t,images);
        const rgba=ctx.getImageData(0,0,p.width,p.height).data;
        buffer=Buffer.from(rgba.buffer,rgba.byteOffset,rgba.byteLength);
        last=n;
      }
      yield buffer;
    }
  } finally {
    await Promise.all(readers.map(reader=>reader.stream.return()));
    renderer.clear();
    for(const image of images)if(image && image.layer)image.layer.width=1;
    canvas.width=canvas.height=1;
  }
}
module.exports=frames;
module.exports.framePlan=framePlan;
module.exports.fontStamp=fontStamp;
module.exports.viewport=viewport;
