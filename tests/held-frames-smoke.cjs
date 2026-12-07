'use strict';
const path=require('node:path'),os=require('node:os'),fs=require('node:fs'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {createCanvas}=require('@napi-rs/canvas');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
const model=require(path.join(root,'js/model')), renderer=require(path.join(root,'js/render'));
const held=require(path.join(root,'js/held-frames')), pips=require(path.join(root,'js/pips-export'));
const scene=require(path.join(root,'js/pips'));
const ffmpeg=process.env.FFMPEG_PATH || 'ffmpeg';

(async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'card-holds-'));
  try{
    for(const mode of ['pips','highlight','gallery','quad','cards']){
      const project=model.createProject(mode);
      Object.assign(project,{width:512,height:288,duration:8.375,fps:24});
      if(mode==='gallery'){
        Object.assign(project,{width:960,height:540,backgroundMode:'transparent'});
      }
      if(mode==='cards'){
        project.cards.forEach((card,i)=>Object.assign(card,{x:90+160*i,y:145}));
      }
      if(mode==='pips'){
        project.pips.interval=4;
        const plan=pips.framePlan(project);
        assert.ok(held.worthwhile(project,plan.timeline.length-plan.draw.length,plan.timeline.length));
        plan.timeline.forEach((encoded,index)=>{
          for(let pip=0;pip<project.pips.count;pip++){
            const expected=scene.phase(project.pips,index/project.fps,pip);
            const actual=scene.phase(project.pips,plan.draw[encoded]/project.fps,pip);
            assert.equal(expected.fill,actual.fill);assert.equal(expected.glow,actual.glow);
            if(expected.glow)assert.equal(expected.pulse,actual.pulse);
          }
        });
      } else {
        Object.assign(project.cards[0],{mediaPath:path.join(root,'examples/media/treasure.png'),mediaType:'image'});
      }
      const base={createCanvas,ffmpegPath:ffmpeg,outputPath:path.join(dir,mode+'.mov')};
      const exactFrames=[];
      for(const disableHeldFrames of [true,false]){
        await renderer.render(project,{...base,disableHeldFrames});
        const raw=execFileSync(ffmpeg,['-v','error','-threads','2','-i',base.outputPath,'-f','framemd5','-'],{encoding:'utf8'});
        exactFrames.push(raw.split('\n').filter(s=>s && !s.startsWith('#')));
      }
      assert.equal(exactFrames[0].length,201);
      assert.deepEqual(exactFrames[1],exactFrames[0],mode+' picture, alpha and timestamp');
      const controller=new AbortController();
      fs.writeFileSync(base.outputPath,'existing output');
      await assert.rejects(renderer.render(project,{...base,signal:controller.signal,onProgress:f=>{
        if(f>.9 && f<1)controller.abort();
      }}),{code:'CANCELLED'});
      assert.equal(fs.readFileSync(base.outputPath,'utf8'),'existing output');
    }
    console.log('Held ProRes frames, alpha, timestamps and cancelled remux verified.');
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
