'use strict';
// Optional runtime smoke. Requires @napi-rs/canvas, FFmpeg and FFprobe.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const {createCanvas}=require('@napi-rs/canvas');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
const load=name=>require(path.join(root,'js',name));
const model=load('model'),scene=load('impact'),encoder=load('impact-export'),render=load('render').render;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nolab-オープニング-'));
const ffmpegPath=process.env.FFMPEG_PATH || 'ffmpeg';
const outputPath=path.join(dir,'冒頭 テスト.mov');
const movie=path.join(dir,'色が変わる動画.mp4'),photo=path.join(dir,'縦長画像.png');
const ff=(args,input)=>execFileSync(ffmpegPath,['-nostdin','-v','error','-threads','2','-filter_threads','1',...args],
  {input,maxBuffer:48*1024*1024});
function rgba(p,n,x,y) {
  const buf=ff(['-ss',(n/p.fps).toFixed(8),'-i',outputPath,'-vf','format=rgba','-frames:v','1','-f','rawvideo','-']);
  assert.equal(buf.length,p.width*p.height*4);
  const at=(y*p.width+x)*4;
  return Array.from(buf.subarray(at,at+4));
}
async function encode(p,options={}) {
  const progress=[];
  await render(p,{createCanvas,outputPath,ffmpegPath,onProgress:t=>progress.push(t),...options});
  assert.equal(progress.at(-1),1);
  const result=JSON.parse(execFileSync('ffprobe',['-loglevel','error','-show_streams','-show_entries','packet=pts_time,dts_time',
    '-of','json',outputPath]));
  assert.equal(result.streams.length,1);
  const v=result.streams[0];
  assert.equal(v.codec_name,'prores');assert.equal(v.profile,'4444');
  assert.match(v.pix_fmt,/^yuva444p/);assert.equal(v.color_space,'bt709');
  assert.deepEqual([v.width,v.height,v.r_frame_rate],[p.width,p.height,p.fps+'/1']);
  assert.equal(+v.nb_frames,Math.ceil(p.duration*p.fps-1e-8));
  assert.equal(result.packets.length,+v.nb_frames);
  result.packets.forEach((pkt,i)=>{
    assert.ok(Math.abs(+pkt.pts_time-i/p.fps)<1e-6);
    assert.equal(pkt.pts_time,pkt.dts_time);
  });
  console.log(p.impact.part,v.width+'x'+v.height,v.nb_frames,'frames',v.duration+'s',v.pix_fmt);
}
function sources() {
  const c=createCanvas(256,1024),ctx=c.getContext('2d');
  ctx.fillStyle='#ed2245';ctx.fillRect(0,0,256,1024);
  ctx.fillStyle='#18bae9';ctx.fillRect(0,415,256,194);
  fs.writeFileSync(photo,c.toBuffer('image/png'));
  const raw=Buffer.alloc(96*48*3*36);
  for(let n=0;n<36;n++){
    const offset=96*48*3*n;
    raw.fill(Buffer.from(n<6?[220,25,15]:n<20?[10,225,40]:[25,15,235]),offset,offset+96*48*3);
  }
  ff(['-f','rawvideo','-s','96x48','-r','24','-pixel_format','rgb24','-i','pipe:0','-c:v','libx264',
    '-threads','2','-pix_fmt','yuv420p','-crf','14',movie],raw);
}
(async()=>{
  sources();
  const p=model.createProject('impact');
  scene.resize(p,640,360);p.backgroundMode='transparent';p.fps=24;
  model.applyMotionOrder(p,[3,2,0,1]);
  Object.assign(p.cards[0],{mediaPath:photo,mediaType:'image'});
  Object.assign(p.cards[4],{mediaPath:movie,mediaType:'video',mediaOffset:.25});
  p.impact.summary='';
  scene.choose(p,'board');
  await encode(p);
  const sample=n=>rgba(p,n,430,274);
  assert.equal(sample(32)[3],0);
  const green=sample(46),blue=sample(58),held=sample(141);
  assert.ok(green[1]>178 && green[2]<90 && green[3]>250,'initial video '+green);
  for(const color of [blue,held])assert.ok(color[2]>180 && color[1]<70 && color[3]>250,'video after seek/EOF '+color);
  assert.equal(rgba(p,141,4,4)[3],0);
  scene.choose(p,'title');
  p.impact.upper=p.impact.lower='';p.impact.burst=false;p.impact.shake=0;
  scene.duration(p,1);
  await encode(p);
  assert.equal(rgba(p,0,320,180)[3],0);
  const center=rgba(p,12,320,180);
  assert.ok(center[2]>180 && center[1]>145 && center[0]<80 && center[3]>250,'cropped image '+center);
  const before=fs.readFileSync(outputPath),cancel=new AbortController();
  await assert.rejects(render(p,{ffmpegPath,outputPath,signal:cancel.signal,
    createCanvas(w,h){cancel.abort();return createCanvas(w,h);}}),e=>e.code==='CANCELLED');
  assert.deepEqual(fs.readFileSync(outputPath),before);
  scene.choose(p,'aside');scene.resize(p,1920,1080);p.fps=60;scene.duration(p,.75);
  await encode(p);
  const alpha=ff(['-i',outputPath,'-frames:v','1','-vf','alphaextract,format=gray','-f','rawvideo','-']);
  assert.equal(alpha[0],0);assert.ok(alpha.some(v=>v>250));
  const fresh=model.createProject('impact');
  const all=encoder.framePlan(fresh,[]);
  assert.equal(all.timeline.length,1149);
  scene.resize(fresh,384,216);
  await encode(fresh);
  const rgb=rgba(fresh,0,192,108);
  assert.ok(rgb[0]<8 && rgb[1]<8 && rgb[2]<8 && rgb[3]>250);
  assert.ok(rgba(fresh,1148,0,0)[3]>250);
  if(process.env.IMPACT_4K){
    scene.choose(fresh,'title');scene.resize(fresh,3840,2160);scene.duration(fresh,1);fresh.fps=2;
    await encode(fresh);
    const frame=ff(['-ss','0.5','-i',outputPath,'-vf','scale=512:288','-frames:v','1','-f','image2pipe','-c:v','png','-']);
    assert.ok(frame.length>20000);
  }
  console.log('Impact MOV passed: timing, alpha, media, EOF hold, crop, cancellation, complete sequence.');
})().catch(e=>{console.error(e,e.technicalDetails || '');process.exitCode=1;})
  .finally(()=>fs.rmSync(dir,{recursive:true,force:true}));
