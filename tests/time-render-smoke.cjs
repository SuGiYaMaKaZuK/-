'use strict';
// Optional integration checks using FFmpeg, FFprobe and @napi-rs/canvas.
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {createCanvas}=require('@napi-rs/canvas');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
const load=name=>require(path.join(root,'js',name));
const model=load('model'),title=load('time-title'),render=load('render').render;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nolab-日時-'));
const ffmpegPath=process.env.FFMPEG_PATH || 'ffmpeg';
const outputPath=path.join(dir,'タイトル 01.mov');
function ff(args,input) {
  return execFileSync(ffmpegPath,['-v','error','-nostdin','-threads','2','-filter_threads','1',...args],
    {input,maxBuffer:48*1024*1024});
}
function picture(p,n) {
  const buf=ff(['-ss',(n/p.fps).toFixed(8),'-i',outputPath,'-vf','format=rgba','-frames:v','1','-f','rawvideo','-']);
  assert.equal(buf.length,p.width*p.height*4);
  return (x,y)=>[...buf.subarray((y*p.width+x)*4,(y*p.width+x+1)*4)];
}
async function encode(p,options={}) {
  const progress=[];
  await render(p,{createCanvas,outputPath,ffmpegPath,onProgress:x=>progress.push(x),...options});
  assert.equal(progress.at(-1),1);
  const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_entries','packet=pts_time,dts_time',
    '-of','json',outputPath]));
  assert.equal(probe.streams.length,1);
  const v=probe.streams[0];
  assert.equal(v.codec_name,'prores');assert.equal(v.profile,'4444');
  assert.match(v.pix_fmt,/^yuva444p/);assert.equal(v.color_space,'bt709');
  assert.deepEqual([v.width,v.height,v.r_frame_rate],[p.width,p.height,p.fps+'/1']);
  assert.equal(+v.nb_frames,Math.ceil(p.duration*p.fps-1e-8));
  assert.equal(probe.packets.length,+v.nb_frames);
  probe.packets.forEach((pkt,i)=>{
    assert.ok(Math.abs(+pkt.pts_time-i/p.fps)<1e-6);
    assert.equal(pkt.pts_time,pkt.dts_time);
  });
  console.log(v.width+'x'+v.height,v.nb_frames,'frames',v.duration+'s',v.pix_fmt,p.cards[0].mediaType || (p.time.pattern?'pattern':'alpha'));
}
function hashes() {
  // The MOV tracks can use different time bases. Presentation times are
  // checked separately in seconds. Compare every encoded frame payload.
  return ff(['-i',outputPath,'-c:v','copy','-f','framemd5','-']).toString()
    .split('\n').filter(s=>s && !s.startsWith('#')).map(s=>s.split(',').at(-1).trim());
}
function checkFrames(p) {
  const frame=(n)=>picture(p,n);
  assert.equal(frame(0)(960,540)[3],0);
  const half=frame(2);
  assert.equal(half(750,540)[3],0);
  assert.ok(half(790,540)[3]>250);
  const bar=frame(7);
  assert.equal(bar(510,540)[3],0);
  assert.ok(bar(513,540)[3]>250 && bar(1406,540)[3]>250);
  assert.equal(bar(1408,540)[3],0);
  assert.equal(bar(960,423)[3],0);
  assert.equal(bar(960,640)[3],0);
  const bottom=frame(68);
  assert.ok(bottom(960,540)[3]>250);
  assert.equal(bottom(120,700)[3],0);
  for(const y of [418,625]){
    const pixels=Array.from({length:900},(_,n)=>bottom(n+510,y));
    assert.ok(pixels.some(([r,g,b,a])=>r>242 && g>242 && b>242 && a>250),'white letters');
    assert.ok(pixels.some(([r,g,b,a])=>a>15 && a<235),'soft edges');
  }
  const payloads=hashes();
  assert.equal(new Set(payloads.slice(5,8)).size,1);
  assert.equal(new Set(payloads.slice(8,12)).size,4);
  assert.equal(new Set(payloads.slice(11)).size,1);
}
(async()=>{
  const p=model.createProject('time');
  await encode(p);
  checkFrames(p);
  title.resize(p,640,360);p.time.pattern=true;p.duration=.5;
  await encode(p);
  const tile=picture(p,0);
  const reds=new Set(Array.from({length:620},(_,x)=>tile(10+x,62)[0]));
  assert.ok(reds.size>5 && Math.min(...reds)>195 && Math.max(...reds)>245);
  assert.equal(tile(0,0)[3],255);
  p.time.pattern=false;
  const source=path.join(dir,'背景 みずいろ.png');
  const c=createCanvas(800,800),ctx=c.getContext('2d');
  ctx.fillStyle='#38cede';ctx.fillRect(0,0,800,800);
  ctx.clearRect(0,0,130,800);
  ctx.fillStyle='#db5939';ctx.fillRect(0,0,800,80);
  fs.writeFileSync(source,c.toBuffer('image/png'));
  const card=p.cards[0];
  title.resize(p,960,540);p.fps=30;p.duration=2;
  Object.assign(card,{mediaPath:source,mediaType:'image'});
  Object.assign(p.time,{upper:'配信スタート',lower:'よる9時',lowerFont:'Noto Serif CJK JP',upperColor:'#ff8833'});
  await encode(p);
  const first=picture(p,0),last=picture(p,59);
  assert.equal(first(16,22)[3],0,'the alpha in a source PNG is preserved');
  for(const at of [first,last]){
    const [r,g,b,a]=at(475,4);
    assert.ok(r<66 && g>196 && b>210 && a>250,'cover crop removes red edge');
  }
  assert.ok(first(480,270)[1]>190 && last(480,270)[1]<12);
  const fast=hashes();
  await encode(p,{disableHeldFrames:true});
  assert.deepEqual(hashes(),fast);
  Object.assign(card,{mediaScale:50,mediaX:140,mediaY:120});
  await encode(p);
  const moved=picture(p,0);
  assert.equal(moved(320,270)[3],0);
  assert.ok(moved(620,390)[1]>190 && moved(620,390)[3]>250);
  const video=path.join(dir,'動画.mov');
  ff(['-f','lavfi','-i','color=red:s=320x180:d=0.3:r=30','-f','lavfi','-i','color=blue:s=320x180:d=0.3:r=30',
    '-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0','-c:v','mpeg4',video]);
  Object.assign(card,{mediaPath:video,mediaType:'video',mediaScale:100,mediaX:0,mediaY:0});
  title.resize(p,320,180);p.duration=1;
  await encode(p);
  assert.ok(picture(p,0)(10,9)[0]>220);
  assert.ok(picture(p,11)(10,9)[2]>220 && picture(p,29)(10,9)[2]>220);
  Object.assign(card,{mediaPath:'',mediaType:''});
  if(process.platform!=='win32') {
    const incomplete=path.join(dir,'minimal-ffmpeg');
    const before=fs.readFileSync(outputPath);
    fs.writeFileSync(incomplete,`#!/bin/sh
cat >/dev/null
echo "No such filter: 'setparams'" >&2
echo "Error opening output file" >&2
exit 1
`,{mode:0o700});
    await assert.rejects(render(p,{createCanvas,outputPath,ffmpegPath:incomplete}),
      e=>e.code==='FFMPEG_FILTER_MISSING' && e.message.includes('setparams'));
    assert.deepEqual(fs.readFileSync(outputPath),before);
  }
  if(process.env.TIME_4K) {
    p.fps=4;p.duration=.5;
    for(const [w,h] of [[3840,2160],[2160,3840]]) {
      title.resize(p,w,h);await encode(p);
      const view=picture(p,1);assert.equal(view(0,0)[3],0);assert.ok(view(w/2,h/2)[3]>250);
    }
  }
  console.log('Title MOV verified, including alpha, holds, image placement, background video and presentation times.');
})().catch(err=>{console.error(err,err.technicalDetails || '');process.exitCode=1;})
  .finally(()=>fs.rmSync(dir,{recursive:true,force:true}));
