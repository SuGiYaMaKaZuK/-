'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process'),{createCanvas}=require('@napi-rs/canvas');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
const load=name=>require(path.join(root,'js',name));
const model=load('model'),spin=load('spin'),render=load('render').render;
const ffmpegPath=process.env.FFMPEG_PATH || 'ffmpeg';
const ff=(...args)=>execFileSync(ffmpegPath,['-nostdin','-v','error','-y',...args],{encoding:'utf8',maxBuffer:32*1024*1024});
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nolab-最適化-'));
const file=name=>path.join(dir,name);
(async()=>{
  const still=path.join(root,'examples/media/treasure.png'),clip=file('動き.mp4');
  ff('-f','lavfi','-i','testsrc2=size=180x320:rate=60:duration=2','-threads','1','-pix_fmt','yuv420p',clip);
  const opts={createCanvas,softwareSpin:true,ffmpegPath,outputPath:file('プレビュー.mov')};
  let comparisons=0;
  async function compare(p){
    const refs=[];
    for (const legacy of [false,true]) {
      const stages=[],progress=[];
      await render(p,{...opts,onStage:step=>stages.push(step),onProgress:n=>progress.push(n),
        disableSplitMasks:legacy,disableHeldFrames:legacy});
      assert.equal(progress.at(-1),1);
      assert.equal(stages.at(-1).phase,'prepare');
      const media=stages.filter(s=>s.phase==='media');
      assert.equal(media.length,model.activeCards(p).filter(c=>c.mediaPath).length);
      media.forEach((s,i)=>assert.deepEqual(s,{phase:'media',current:i+1,total:media.length}));
      const info=JSON.parse(execFileSync('ffprobe',['-loglevel','error','-show_streams','-of','json',opts.outputPath])).streams;
      assert.equal(info.length,1);const [v]=info;
      assert.equal(v.codec_name,'prores');assert.match(v.pix_fmt,/^yuva444p/);
      if(p.mode==='spin')assert.deepEqual([v.color_space,v.color_transfer,v.color_primaries],['bt709','bt709','bt709']);
      assert.equal(+v.nb_frames,Math.ceil(p.duration*p.fps-1e-8));
      refs.push(ff('-threads','2','-i',opts.outputPath,'-f','framemd5','-').split('\n').filter(line=>line&&!line.startsWith('#')));
    }
    assert.deepEqual(refs[0],refs[1],p.mode+' decoded color, alpha and timestamps');
    comparisons+=refs[0].length;
  }
  const p=model.createProject('spin');
  Object.assign(p,{width:512,height:288,fps:30,duration:5,backgroundMode:'transparent'});
  Object.assign(p.spin,{turns:2,angle:-23,direction:'right'});
  for(const c of p.cards)Object.assign(c,{mediaType:'image',mediaPath:still});
  spin.pickup.toggle(p,true,1);p.spin.pickup.title='紹介';p.spin.pickup.description='海と山\n二行目';
  assert.ok(load('spin-export').framePlan(p,p.cards.map(()=>({singleImage:true}))));
  await compare(p);
  const previous=fs.readFileSync(opts.outputPath);
  const controller=new AbortController();
  await assert.rejects(render(p,{...opts,signal:controller.signal,onProgress:n=>{if(n>0 && n<1)controller.abort();}}),{code:'CANCELLED'});
  assert.deepEqual(previous,fs.readFileSync(opts.outputPath));
  const early=new AbortController();
  await assert.rejects(render(p,{...opts,signal:early.signal,onStage:()=>early.abort()}),{code:'CANCELLED'});
  assert.deepEqual(previous,fs.readFileSync(opts.outputPath));
  // Observe the actual buffers sent to the compositor. The frame rate
  // converter repeats the source, while the ring must move every frame.
  const slow=file('低速.mp4');
  ff('-f','lavfi','-i','testsrc2=size=180x320:rate=30:duration=1','-threads','1','-pix_fmt','yuv420p',slow);
  const q=model.createProject('spin');
  Object.assign(q,{width:320,height:180,fps:60,duration:1});
  Object.assign(q.cards[0],{mediaType:'video',mediaPath:slow});
  const graphics=load('spin-render'),create=graphics.create;
  const references=[],motion=[];
  try {
    graphics.create=(...args)=>{
      const renderer=create(...args),draw=renderer.frame;
      renderer.frame=(project,t,inputs)=>{
        references.push(inputs[0].pixels);
        motion.push(t);
        return draw(project,t,inputs);
      };
      return renderer;
    };
    await render(q,opts);
  } finally {graphics.create=create;}
  assert.equal(references.length,60);
  assert.equal(new Set(motion).size,60);
  assert.equal(new Set(references).size,30);
  for (let i=0;i<60;i+=2) assert.equal(references[i],references[i+1]);
  for (const [mode,count,layout,angle] of [
    ['half',2,'rows',0],['trapezoid',3,null,-12],['quad',4,'columns',20],['quad',5,'grid',0]
  ]) {
    const split=model.createProject(mode);if(count===5)model.setQuadCount(split,5);
    Object.assign(split,{width:322,height:182,fps:12,duration:2,backgroundMode:'transparent'});
    const settings=model.splitSettings(split);
    Object.assign(settings,{borderWidth:5,borderColor:'#56aaff',slideDuration:.35,interval:.15});
    if(layout)settings.layout=layout;
    if(mode!=='half')settings.angle=angle;
    else settings.dimming[0].cues=[{time:.5,dark:true},{time:1.1,dark:false}];
    split.cards.forEach((c,i)=>Object.assign(c,{mediaType:i?'image':'video',mediaPath:i?still:clip,mediaOffset:i?0:.15}));
    await compare(split);
    if (mode==='trapezoid') {
      // A restricted temp folder must not make a previously possible export fail.
      const original=fs.mkdtempSync;
      let attempted=false;
      const hashes=()=>ff('-threads','2','-i',opts.outputPath,'-f','framemd5','-');
      const expected=hashes();
      try {
        fs.mkdtempSync=function(prefix,...args){
          if (!prefix.endsWith('card-reveal-split-')) return original(prefix,...args);
          attempted=true;
          throw Object.assign(new Error('read-only test folder'),{code:'EACCES'});
        };
        await render(split,opts);
      } finally {fs.mkdtempSync=original;}
      assert.ok(attempted);
      assert.equal(hashes(),expected);
    }
  }
  console.log('Matched '+comparisons+' decoded pictures with alpha and timestamps. Compact ring, caption, masks, dimming, early and late cancellation passed.');
})().finally(()=>fs.rmSync(dir,{recursive:true,force:true})).catch(error=>{console.error(error,error.technicalDetails);process.exitCode=1;});
