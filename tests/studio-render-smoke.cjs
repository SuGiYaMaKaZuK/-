'use strict';
const path=require('node:path'),os=require('node:os'),fs=require('node:fs');
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {createCanvas}=require('@napi-rs/canvas');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
const Model=require(path.join(root,'js/model')),Studio=Model.studio;
const Scenes=require(path.join(root,'js/studio-scenes'));
const {render}=require(path.join(root,'js/render')),held=require(path.join(root,'js/held-frames'));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'NOLAB 10本 #日本語-'));
const ffmpeg=(...args)=>execFileSync('ffmpeg',['-loglevel','error','-threads','2',...args],{maxBuffer:24*1024*1024});
const probe=file=>JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=nb_frames,width,height,codec_name,pix_fmt,r_frame_rate','-of','json',file])).streams;
const frame=(file,n)=>ffmpeg('-i',file,'-vf','select=eq(n\\,'+n+')','-frames:v','1','-f','rawvideo','-pix_fmt','rgba','-');
const digest=data=>crypto.createHash('sha256').update(data).digest('hex');
function opacity(pixels){let lo=255,hi=0;for(let i=3;i<pixels.length;i+=4){lo=Math.min(lo,pixels[i]);hi=Math.max(hi,pixels[i]);}return [lo,hi];}
function canvas(p){
  const ctx=createCanvas(p.width,p.height).getContext('2d');
  return function(t,images){
    ctx.clearRect(0,0,p.width,p.height);
    Scenes.draw(ctx,p,t,images,createCanvas);
    return ctx.getImageData(0,0,p.width,p.height).data;
  };
}
function testCut() {
  const p=Model.createProject('stinger');
  for(const [w,h] of [[320,180],[180,320],[218,218]])for(const direction of ['left','right','down','up']){
    Object.assign(p,{width:w,height:h,fps:24});
    const draw=canvas(p);
    for(const tilt of [-35,0,35])for(const duration of [.5,.55,1.2,2.07]){
      p.duration=duration;Object.assign(p.stinger,{hold:8,direction,tilt});
      const cut=Studio.cutFrame(p),last=Math.ceil(p.duration*p.fps-1e-8)-1;
      const alpha=opacity(draw(cut/p.fps));
      assert.equal(alpha[0],255,[w,h,direction,tilt,duration,alpha].join(' '));
      assert.equal(opacity(draw(0))[1],0);
      assert.equal(opacity(draw(last/p.fps))[1],0);
    }
  }
}
function testHolds(){
  let repeats=0;
  for(const mode of Studio.modes){
    const p=Model.createProject(mode);
    Object.assign(p,{width:176,height:100,duration:3,fps:18});
    const draw=canvas(p);
    const plan=held.framePlan(p,t=>Scenes.stillState(p,t));
    repeats+=plan.repeats;
    const hashes=new Map();
    for(let i=0;i<plan.timeline.length;i++){
      const source=plan.draw[plan.timeline[i]];
      if(source===i && plan.draw[plan.timeline[i+1]]!==i)continue;
      const hash=digest(draw(i/p.fps));
      if(source===i)hashes.set(source,hash);
      else assert.equal(hash,hashes.get(source),mode+' hold '+i+' == '+source);
    }
  }
  assert.ok(repeats>140);return repeats;
}
async function exportMovie(p,file){
  const logs=[];
  await render(p,{outputPath:file,createCanvas,onProgress:item=>logs.push(item)});
  const streams=probe(file),info=streams[0];
  assert.equal(streams.length,1);assert.equal(info.width,p.width);assert.equal(info.height,p.height);
  assert.equal(+info.nb_frames,Math.ceil(p.duration*p.fps-1e-8),p.mode);
  assert.equal(info.r_frame_rate,p.fps+'/1');assert.equal(info.codec_name,'prores');
  assert.match(info.pix_fmt,/^yuva444p/);
  return info;
}
async function realMovies(){
  const image=path.join(dir,'原本 #青い円.png'),clip=path.join(dir,'テスト %20.mp4');
  const img=createCanvas(512,512),c=img.getContext('2d');
  c.fillStyle='#1375ff';c.beginPath();c.arc(256,256,227,0,2*Math.PI);c.fill();
  fs.writeFileSync(image,img.toBuffer('image/png'));
  ffmpeg('-f','lavfi','-i','testsrc2=size=432x244:rate=15:duration=1.6','-pix_fmt','yuv420p',clip);
  const before=digest(fs.readFileSync(clip));
  for (const mode of Studio.modes){
    const p=Model.createProject(mode),portrait=mode==='shorts';
    Object.assign(p,{width:portrait?216:384,height:portrait?384:216,fps:15,duration:3});
    if(mode==='captions'){
      p.captions.script='1\n00:00:00,100 --> 00:00:01,000\n字幕１\n\n2\n00:00:02,000 --> 00:00:03,000\n二つめ\nです！';
      p.captions.timing='srt';p.captions.style='marker';
    }
    if(mode==='compare')p.compare.travel='fixed';
    if(mode==='ranking'){p.ranking.count=5;Model.applyMotionOrder(p,[4,2,3,1,0]);}
    Model.activeCards(p).forEach((card,i)=>{
      const video=(['compare','shorts','loupe'].includes(mode) && i===0) || (mode==='ranking' && i===4);
      Object.assign(card,video?{mediaType:'video',mediaPath:clip,mediaOffset:.2}:{mediaType:'image',mediaPath:image});
    });
    const file=path.join(dir,mode+'.mov');
    const info=await exportMovie(p,file);
    const n=mode==='captions'?6:mode==='stinger'?Studio.cutFrame(p):17;
    const center=frame(file,n),alpha=opacity(center);
    assert.ok(alpha[1]>=245,mode+' should be visible');
    if(['captions','nameplate','timer','pointer','ranking'].includes(mode))assert.equal(alpha[0],0,mode);
    if(mode==='stinger'){
      assert.ok(alpha[0]>=254);assert.equal(opacity(frame(file,0))[1],0);assert.equal(opacity(frame(file,44))[1],0);
    }
    if(mode==='captions')assert.equal(opacity(frame(file,22))[1],0);
    if(['shorts','loupe','compare'].includes(mode)){
      assert.notEqual(digest(frame(file,12)),digest(center),mode+' should keep playing');
      assert.equal(digest(frame(file,36)),digest(frame(file,39)),mode+' freezes final video frame');
    }
    console.log(mode,info.nb_frames+' frames',info.pix_fmt,alpha.join('…'));
  }
  assert.equal(before,digest(fs.readFileSync(clip)));
}
async function compact(){
  const p=Model.createProject('captions');p.captions.motion='cut';
  Object.assign(p,{width:640,height:360,fps:24,duration:4.125});
  const plan=held.framePlan(p,t=>Scenes.stillState(p,t));
  assert.ok(held.worthwhile(p,plan.repeats,plan.timeline.length));
  const file=path.join(dir,'静止保持.mov');
  await exportMovie(p,file);
  assert.equal(digest(frame(file,1)),digest(frame(file,22)));
  assert.notEqual(digest(frame(file,1)),digest(frame(file,98)));
  console.log('compact',plan.draw.length,'encoded /',plan.timeline.length,'displayed');
}
(async()=>{
  try {
    testCut();console.log('144 combinations fully opaque at the cut, transparent at both ends');
    console.log('Verified identical pixels across',testHolds(),'held frames');
    await realMovies();await compact();
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
