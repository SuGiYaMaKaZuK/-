'use strict';

const scene=require('./impact');
const art=require('./impact-art');
const frames=require('./scene-export')(scene,art);

// Sample every active string with its own font. The file cache must also
// invalidate if the same family name starts mapping to different glyphs.
function fontStamp(p,make) {
  const hash=require('crypto').createHash('sha256'),canvas=make(520,80);
  try{
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    for(const s of scene.parts(p.impact.part)) {
      ctx.font=s.id==='title'?scene.titleFace(p.impact.titleFont,48):
        '700 48px '+require('./fonts').family(p.impact[s.id+'Font'],'"Yu Gothic","Meiryo","Noto Sans CJK JP",sans-serif');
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

module.exports=frames;
module.exports.fontStamp=fontStamp;
