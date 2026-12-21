'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {execFileSync} = require('node:child_process');
const vm = require('node:vm');
const model = require('../js/model'), library = require('../js/library');
const batch = require('../js/media-batch'), renderer = require('../js/render');
const ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg';

function run(args, input) {
  return execFileSync(ffmpegPath, ['-hide_banner','-v','error','-nostdin','-y',...args],
    {input, maxBuffer:32 * 1024 * 1024});
}
function makeClip(dir) {
  // Every picture has a different luma. Sample the actual rendered movie,
  // including seeks between pictures and within the very last picture.
  const file = path.join(dir, '素材 01.mov');
  const pictures = Array.from({length:10}, (_, i) => Buffer.alloc(64*48*3, 20+i*23));
  run(['-f','rawvideo','-pixel_format','rgb24','-video_size','64x48','-framerate','10',
    '-i','pipe:0','-c:v','qtrle','-pix_fmt','rgb24',file], Buffer.concat(pictures));
  return file;
}

test('quad in points stay with their clips, not with the entrance order or a replacement file', () => {
  const p = library.baseProject('quad');
  model.setQuadCount(p,5);
  const files = p.cards.map((_, i) => ({type:'video',path:'/素材/'+i+'.mp4'}));
  p.cards.forEach((card, i) => {
    batch.assign(card,files[i],true);
    card.mediaOffset = .123+i;
  });
  const offsets = p.cards.map(c=>c.mediaOffset);
  model.applyMotionOrder(p,[2,1,3,0,4]);
  p.cards.forEach((c,i) => {
    const t = model.splitStart(p,i);
    assert.equal(model.splitPose(p,i,t).mediaTime,offsets[i]);
    assert.equal(model.splitPose(p,i,t+.5).mediaTime,offsets[i]+.5);
  });
  model.setQuadCount(p,4);
  const saved = model.upgrade(JSON.parse(JSON.stringify(p)));
  model.setQuadCount(saved,5);
  assert.deepEqual(saved.cards.map(c=>c.mediaOffset),offsets);
  batch.swap(saved.cards[0],saved.cards[4]);
  assert.equal(saved.cards[0].mediaOffset,offsets[4]);
  const plan = batch.plan(saved,2,0);
  const changed=batch.stage(plan,[files[4],files[2]],[0,1],false).project;
  assert.equal(changed.cards[0].mediaOffset,offsets[4]);
  assert.equal(changed.cards[1].mediaOffset,0);
  assert.equal(changed.cards[4].mediaOffset,offsets[0]);
  assert.deepEqual(model.validate(changed),[]);
});

test('five independent source playheads match the displayed picture in ProRes, including sub-frame entrance times and EOF', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'nolab-head-'));
  try {
    const file = makeClip(dir), outputPath = path.join(dir,'5分割.mov');
    const p = library.baseProject('quad');
    model.setQuadCount(p,5);
    Object.assign(p,{width:320,height:180,fps:20,duration:1.2});
    Object.assign(p.quad,{startAt:.025,slideDuration:.05,interval:.075,borderWidth:0});
    model.applyMotionOrder(p,[2,3,1,4,0]);
    const offsets=[.999,.125,.29,.4,0];
    p.cards.forEach((c,i) => Object.assign(c,{mediaPath:file,mediaType:'video',mediaOffset:offsets[i]}));
    await renderer.render(p,{ffmpegPath,outputPath});
    const bytes = run(['-i',outputPath,'-pix_fmt','rgba','-f','rawvideo','-']);
    assert.equal(bytes.length,24*p.width*p.height*4);
    p.cards.forEach((c,i) => {
      for(let n=0; n<24; n++){
        const t=n/p.fps, entrance=model.splitStart(p,i);
        const pos=((n*p.height+90)*p.width+i*64+32)*4;
        if (t < entrance - 1e-7) {assert.ok(bytes[pos+3] < 8);continue;}
        if (t < entrance + p.quad.slideDuration - 1e-7) continue;
        const sourceTime=model.splitPose(p,i,t).mediaTime;
        const expected=20+23*Math.min(9,Math.floor(sourceTime*10+1e-7));
        assert.ok(bytes[pos+3]>247 && Math.abs(bytes[pos]-expected)<6,
          'slot '+i+' at '+t+'s (source '+sourceTime+'s): '+bytes[pos]+' vs '+expected);
      }
    });
    p.cards[2].mediaOffset=1.1;
    await assert.rejects(renderer.render(p,{ffmpegPath,outputPath:path.join(dir,'past.mov')}),
      error=>error.code==='MEDIA_OFFSET_OUT_OF_RANGE' && /カード3/.test(error.message));
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});

test('CEP source monitor uses FFmpeg for a MOV still and cancels outstanding requests', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'nolab-still-'));
  try {
    const file = makeClip(dir);
    const window = {cep_node:{require},__adobe_cep__:{
      evalScript(){throw new Error('Source monitor must never change the Premiere sequence');},
      getSystemPath(){return path.resolve(__dirname,'..');}
    }};
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/bridge.js'),'utf8'),{window,console});
    const bridge = window.CardBridge;
    const info = await bridge.playheadInfo(file);
    assert.equal(info.width,64);assert.equal(info.height,48);
    assert.equal(info.duration,1);
    for (const [time,frame] of [[0,0],[.299,2],[.3,3],[.999,9]]) {
      const pixel = await bridge.playheadFrame(file,info,time);
      assert.equal(pixel.length,64*48*4);
      assert.ok(Math.abs(pixel[0]-(20+frame*23))<=1);
      assert.equal(pixel[3],255);
    }
    const stop = new AbortController();
    stop.abort();
    await assert.rejects(bridge.playheadInfo(file,stop.signal),e=>e.code==='CANCELLED');
    await assert.rejects(bridge.playheadFrame(file,info,.4,stop.signal),e=>e.code==='CANCELLED');
    await assert.rejects(bridge.playheadFrame(file,{width:1920,height:1080},.2));
    await assert.rejects(bridge.playheadFrame(file,info,-1));
    await assert.rejects(bridge.playheadInfo('relative.mp4'));
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});

test('an in point in an audio-only tail holds the last picture, but a seek outside the movie is rejected', async () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nolab-tail-'));
  try {
    const video=makeClip(dir), longer=path.join(dir,'音声が長い.mov'), outputPath=path.join(dir,'held.mov');
    execFileSync(process.env.FFMPEG_FIXTURE_PATH || ffmpegPath,['-v','error','-y','-i',video,
      '-f','lavfi','-i','anullsrc=r=48000:cl=stereo:d=1.18','-c:v','copy','-c:a','pcm_s16le',longer]);
    const p=library.baseProject('quad');
    model.setQuadCount(p,5);
    Object.assign(p,{width:320,height:180,fps:20,duration:.75});
    Object.assign(p.quad,{startAt:0,slideDuration:.1,interval:0,borderWidth:0});
    Object.assign(p.cards[4],{mediaType:'video',mediaPath:longer,mediaOffset:1.179});
    const info=await renderer.playheadInfo(longer,{ffmpegPath});
    assert.equal(info.duration,1.18);
    const still=await require('../js/alpha-source').firstFrame({path:longer,ffmpegPath,size:info,rgba:true,
      displayFrame:true,offset:1.179,tail:1.179});
    assert.ok(Math.abs(still[0]-227)<2);
    await renderer.render(p,{ffmpegPath,outputPath});
    const frames=run(['-i',outputPath,'-pix_fmt','rgba','-f','rawvideo','-']);
    for(let n=2;n<15;n++){
      const pos=((n*180+90)*320+288)*4;
      assert.ok(Math.abs(frames[pos]-227)<6 && frames[pos+3]>248);
    }
    p.cards[4].mediaOffset=1.25;
    await assert.rejects(renderer.render(p,{ffmpegPath,outputPath:path.join(dir,'past.mov')}),e=>e.code==='MEDIA_OFFSET_OUT_OF_RANGE');
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
