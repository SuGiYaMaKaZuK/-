'use strict';
// Test the real MOV encoder, optionally with the extracted extension root in argv[2].
// The fixture and independent readback use the system FFmpeg/FFprobe.
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
const load=name=>require(path.join(root,'js',name));
const model=load('model'),score=load('scoreboard'),renderer=load('render');
const ffmpegPath=process.env.FFMPEG_PATH || 'ffmpeg';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nolab-左動画 右文字-'));
const outputPath=path.join(dir,'記録.mov');
function ff(args,input){
  return execFileSync('ffmpeg',['-v','error','-y','-nostdin','-threads','2','-filter_threads','1',...args],
    {input,maxBuffer:48*1024*1024});
}
function frame(p,n){
  const raw=ff(['-ss',(n/p.fps).toFixed(8),'-i',outputPath,'-vf','format=rgba','-frames:v','1','-f','rawvideo','-']);
  assert.equal(raw.length,p.width*p.height*4);
  return (x,y)=>[...raw.subarray((y*p.width+x)*4,(y*p.width+x+1)*4)];
}
async function encode(p,options={}){
  const progress=[];
  let canvases=0;
  await renderer.render(p,{outputPath,ffmpegPath,createCanvas:(w,h)=>{canvases++;return createCanvas(w,h);},
    onProgress:v=>progress.push(v),...options});
  assert.equal(progress.at(-1),1);
  assert.equal(canvases,1,'only the single text layer crosses the pipe');
  const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_entries',
    'packet=pts_time,dts_time,duration_time,data_hash','-show_data_hash','sha256','-of','json',outputPath]));
  assert.equal(probe.streams.length,1);
  const v=probe.streams[0],count=Math.ceil(p.fps*p.duration-1e-8);
  assert.deepEqual([v.codec_name,v.profile,v.color_space,v.color_transfer,v.color_primaries],
    ['prores','4444','bt709','bt709','bt709']);
  assert.match(v.pix_fmt,/^yuva444p/);
  assert.deepEqual([v.width,v.height,v.r_frame_rate,+v.nb_frames],[p.width,p.height,p.fps+'/1',count]);
  assert.equal(probe.packets.length,count);
  assert.ok(Math.abs(+v.duration-count/p.fps)<1e-5);
  probe.packets.forEach((a,i)=>{
    assert.ok(Math.abs(+a.pts_time-i/p.fps)<1e-6);
    assert.ok(Math.abs(+a.duration_time-1/p.fps)<1e-6);
    assert.equal(a.pts_time,a.dts_time);
    assert.ok(a.data_hash);
  });
  console.log(p.width+'x'+p.height,count+'f',p.cards[0].mediaType || 'empty',p.score.mode,p.backgroundMode);
  return probe.packets.map(a=>a.data_hash);
}
(async()=>{
  try{
    assert.ok(GlobalFonts.registerFromPath(path.join(root,'css/fonts/score-mincho.woff2'),score.fontAlias));
    const p=model.createProject('score'),card=p.cards[0],movie=path.join(dir,'左 [01].mp4');
    const sw=160,sh=90;
    const input=Buffer.alloc(sw*sh*3*10);
    for(let i=0;i<10;i++){
      const offset=(i<4?0:i<7?1:2);
      for(let j=0;j<sw*sh;j++)input[(i*sw*sh+j)*3+offset]=255;
    }
    ff(['-f','rawvideo','-pix_fmt','rgb24','-s',sw+'x'+sh,'-r','10','-i','pipe:0',
      '-an','-c:v','libx264','-g','10','-crf','5','-pix_fmt','yuv420p',movie],input);
    Object.assign(card,{mediaPath:movie,mediaType:'video',mediaOffset:.35});
    p.fps=10;p.duration=.92;
    const hashes=await encode(p);
    const first=frame(p,0);
    for(const [x,y] of [[70,209],[1149,209],[70,813],[1149,813],[600,500]])assert.ok(first(x,y)[0]>220,'outside film at '+x+','+y);
    for(const [x,y] of [[69,210],[1150,210],[71,208],[71,814],[0,0]])assert.ok(first(x,y)[0]<15 && first(x,y)[3]===255);
    assert.ok(frame(p,1)(600,500)[1]>210);
    assert.ok(frame(p,4)(600,500)[2]>230);
    assert.equal(hashes.at(-1),hashes.at(-3),'hold only after end of source');
    const ink=createCanvas(p.width,p.height).getContext('2d');
    score.drawText(ink,p);
    const target=ink.getImageData(0,0,p.width,p.height).data;
    let bright=0,missing=0,unexpected=0;
    for(let y=0;y<p.height;y+=2)for(let x=1150;x<p.width;x+=2){
      const a=target[(y*p.width+x)*4+3],v=first(x,y)[0];
      if(a>230){bright++;if(v<190)missing++;}
      if(!a && v>32)unexpected++;
    }
    assert.ok(bright>5000 && !missing && !unexpected,JSON.stringify({bright,missing,unexpected}));

    p.duration=.5;p.backgroundMode='transparent';
    score.resize(p,1280,720);
    Object.assign(p.score,{mode:'text',message:'勝敗のポイント\nラスト30秒の攻防。',align:'right',color:'#F47989'});
    Object.assign(card,{mediaOffset:.795});
    await encode(p);
    const detail=frame(p,0);
    assert.equal(detail(0,0)[3],0);assert.ok(detail(501,361)[2]>220);
    let red=0;
    for(let y=0;y<720;y+=3)for(let x=810;x<1280;x+=3){
      const a=detail(x,y);if(a[3]>245 && a[0]>220 && a[1]<160)red++;
    }
    assert.ok(red>150);
    const narrow=createCanvas(80,240),ctx=narrow.getContext('2d');
    ctx.fillStyle='#ffd928';ctx.fillRect(0,0,80,120);
    ctx.fillStyle='rgba(22,200,40,0.5)';ctx.fillRect(0,120,80,120);
    const still=path.join(dir,'透過 縦長.png');fs.writeFileSync(still,narrow.toBuffer('image/png'));
    Object.assign(card,{mediaPath:still,mediaType:'image',mediaOffset:0,mediaX:55,mediaY:-12,mediaScale:85});
    Object.assign(p.score,{fit:'contain',left:140,width:885,shift:78});
    p.fps=30;p.duration=.75;
    const compact=await encode(p);
    const check=frame(p,0),r=score.layout(p).video,m=score.mediaRect(p,80,240);
    assert.equal(check(r.x+5,r.y+10)[3],0);
    assert.ok(check(r.x+m.x+10,r.y+m.y+8)[3]>245);
    assert.ok(Math.abs(check(r.x+m.x+10,r.y+m.y+m.height-10)[3]-128)<5);
    assert.deepEqual(await encode(p,{disableHeldFrames:true}),compact);
    assert.equal(new Set(compact).size,1);
    score.resize(p,3840,2160);p.fps=2;p.duration=.5;
    Object.assign(card,{mediaPath:'',mediaType:'',mediaX:0,mediaY:0,mediaScale:100});
    p.score=score.defaults();
    await encode(p);
    const uhd=frame(p,0);
    assert.equal(uhd(900,1024)[3],0,'guide is never exported');
    let amount=0;
    for(let y=515;y<680;y+=3)for(let x=2350;x<2930;x+=3)if(uhd(x,y)[3]>210)amount++;
    assert.ok(amount>1200);
    console.log('MOV verified including held packets, position, start time, last frame, alpha and type.');
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e.message,e.stack,e.technicalDetails);process.exitCode=1;});
