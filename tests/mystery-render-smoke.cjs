'use strict';
// Integration check with FFmpeg, ffprobe and a Canvas implementation for Node.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {createCanvas} = require('@napi-rs/canvas');
const root = path.resolve(process.argv[2] || path.join(__dirname,'..'));
const model = require(path.join(root,'js/model'));
const scene = require(path.join(root,'js/mystery'));
const renderer = require(path.join(root,'js/render'));
const ffmpeg = args => execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y',...args]);

(async () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'card-mystery-clock-'));
  try {
    const source=path.join(dir,'source.mp4'), output=path.join(dir,'opening.mov');
    ffmpeg(['-f','lavfi','-i','color=c=blue:s=80x48:r=60:d=1',
      '-f','lavfi','-i','color=c=red:s=80x48:r=60:d=2','-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0[v]',
      '-map','[v]','-threads','1',source]);
    const p=model.createProject('mystery');
    Object.assign(p,{width:320,height:180,duration:7.5});
    Object.assign(p.mystery,{openAt:[2.5,4.15,3.4,4.8,5.5],revealAt:6.5,itemIndex:1});
    p.mystery.intros.forEach((intro,i)=>Object.assign(intro,{title:'Item '+(i+1),description:'Notes '+(i+1)}));
    for (const i of [0,1]) Object.assign(p.cards[i],{mediaType:'video',mediaPath:source});
    const drawn=new Set();
    function traceCanvas(w,h) {
      const canvas=createCanvas(w,h),ctx=canvas.getContext('2d'),original=ctx.fillText;
      ctx.fillText=function(value,...args){drawn.add(value);return original.call(this,value,...args);};
      return canvas;
    }
    await renderer.render(p,{createCanvas:traceCanvas,outputPath:output});
    assert.deepEqual([...drawn].filter(s=>s.startsWith('Notes ')),['Notes 2']);
    assert.deepEqual([...drawn].filter(s=>s.startsWith('Item ')),['Item 2']);
    const info=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',output])).streams[0];
    assert.equal(info.profile,'4444'); assert.equal(info.avg_frame_rate,'60/1'); assert.equal(+info.nb_frames,450);
    const slots=scene.layout(p);
    // Inspect the empty strip between cards 1 and 2 in every encoded intro frame.
    const left=Math.ceil(slots[0].x+slots[0].w/2)+1;
    const right=Math.floor(slots[1].x-slots[1].w/2)-1;
    const stripWidth=(right-left)&~1;
    const stripHeight=12, bytes=stripWidth*stripHeight*3;
    const strips=ffmpeg(['-i',output,'-frames:v','160','-vf',
      'crop='+stripWidth+':'+stripHeight+':'+left+':'+Math.floor(slots[0].y-stripHeight/2),
      '-pix_fmt','rgb24','-f','rawvideo','pipe:1']);
    function redPixels(frame) {
      let count=0;
      for(let pos=frame*bytes;pos<(frame+1)*bytes;pos+=3) {
        if(strips[pos]>105 && strips[pos]>strips[pos+1]*1.8 && strips[pos]>strips[pos+2]*1.6) count++;
      }
      return count;
    }
    assert.equal(strips.length,160*bytes);
    for(let frame=0;frame<=85;frame++) assert.equal(redPixels(frame),0,'early arrow in frame '+frame);
    assert.ok(redPixels(105)>0,'first arrow should now be drawing');
    assert.ok(redPixels(150)>redPixels(105),'arrow should reach full length');
    function pixel(time,box) {
      const x=Math.floor(box.x/2)*2, y=Math.floor(box.y/2)*2;
      return ffmpeg(['-ss',String(time),'-i',output,'-frames:v','1','-vf','crop=2:2:'+x+':'+y,
        '-pix_fmt','rgb24','-f','rawvideo','pipe:1']).subarray(0,3);
    }
    const early=pixel(4.9,slots[0]), later=pixel(4.9,slots[1]), advanced=pixel(5.4,slots[1]);
    assert.ok(early[0]>185 && early[2]<50,early); assert.ok(later[2]>185 && later[0]<50,later);
    assert.ok(advanced[0]>185 && advanced[2]<50,advanced);
    const hero=pixel(7.4,scene.itemBox(p)); assert.ok(hero[0]>185 && hero[2]<50,hero);
    console.log('ProRes 4444, 60 fps, 450 frames: staggered source clocks and continuous showcase verified');
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
