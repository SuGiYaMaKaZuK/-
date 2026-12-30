'use strict';
// Run against the checkout or an extracted ZIP. Pass a default full-size MOV
// as argv[3] to verify that exact file instead of encoding the short fixture.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const {createCanvas}=require('@napi-rs/canvas');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
const load=file=>require(path.join(root,'js',file));
const renderer=load('render'),scene=load('pips');
const ffmpegPath=process.env.FFMPEG_PATH || 'ffmpeg';

function inspect(file,p){
  const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_entries',
    'packet=pts_time,dts_time,duration_time,data_hash','-show_data_hash','sha256','-of','json',file]));
  const v=probe.streams[0],count=Math.ceil(p.duration*p.fps-1e-8);
  assert.equal(probe.streams.length,1);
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
  const hashes=probe.packets.map(a=>a.data_hash);
  const cue=scene.flagTime(p.pips);
  const start=Math.floor(cue*p.fps)+1,end=Math.ceil((cue+scene.flagLength)*p.fps);
  assert.equal(new Set(hashes.slice(start,end)).size,end-start,'the falling flag never freezes');
  assert.equal(new Set(hashes.slice(Math.ceil((cue+.84)*p.fps))).size,1,'last hold');
  return hashes;
}

function pixels(file,p){
  const cue=scene.flagTime(p.pips),unit=Math.min(p.width/860,p.height/406);
  function sample(frame){
    const data=execFileSync('ffmpeg',['-v','error','-nostdin','-threads','2','-filter_threads','1',
      '-ss',(frame/p.fps).toFixed(8),'-i',file,'-vf','format=rgba','-frames:v','1','-f','rawvideo','-'],
      {maxBuffer:p.width*p.height*4+65536});
    assert.equal(data.length,p.width*p.height*4);
    function at(x,y){
      const n=4*(Math.round(y*unit+p.height/2)*p.width+Math.round(x*unit+p.width/2));
      return data.subarray(n,n+4);
    }
    assert.equal(at(0,-180)[3],0,'alpha is clear outside the scene');
    let red=0,sumY=0;
    for(let y=-153;y<13;y++)for(let x=198;x<284;x++){
      const [r,g,b,a]=at(x,y);
      if(r>155 && g<90 && b<115 && a>=205){red++;sumY+=y;}
    }
    return {at,red,centerY:sumY/(red || 1)};
  }
  const previous=sample(Math.floor(cue*p.fps)-1);
  const falling=sample(Math.round((cue+.07)*p.fps));
  const final=sample(Math.ceil(p.duration*p.fps-1e-8)-1);
  assert.equal(previous.red,0,'no flag before Day7');
  assert.equal(previous.at(225,58)[3],0,'last square starts empty');
  assert.ok(falling.red>750 && final.red>750,'the red flag appears');
  assert.ok(falling.centerY<final.centerY-42,'it drops from above');
  for(let i=0;i<7;i++){
    const x=(i-3)*75,[r,g,b,a]=final.at(x,58);
    assert.ok(Math.abs(r-238)<6 && Math.abs(g-51)<6 && Math.abs(b-21)<6 && a===255,'lit Day'+(i+1));
    let label=0;
    for(let y=14;y<=31;y++)for(let j=-32;j<=32;j++){
      const [r,g,b,a]=final.at(x+j,y);
      if(r>180 && g>180 && b>180 && a>180)label++;
    }
    assert.ok(label>50,'legible label above square '+(i+1));
  }
  console.log(p.width+'x'+p.height,p.fps+'fps','flag at '+cue+'s','red pixels',previous.red,falling.red,final.red);
}

(async()=>{
  const p=load('model').createProject('pips');
  if(process.argv[3]){
    const file=path.resolve(process.argv[3]);
    console.log(inspect(file,p).length+' frames, alpha, Rec.709 and all timestamps OK');
    pixels(file,p);return;
  }
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nolab-week-'));
  try{
    const outputPath=path.join(dir,'進行トラッカー 7日間.mov');
    Object.assign(p,{width:860,height:484,fps:30,duration:5.5});p.pips.interval=.28;
    const plan=load('pips-export').framePlan(p);
    assert.ok(load('held-frames').worthwhile(p,plan.timeline.length-plan.draw.length,plan.timeline.length));
    const options={createCanvas,ffmpegPath,outputPath};
    await renderer.render(p,{...options,disableHeldFrames:true});
    const straight=inspect(outputPath,p);
    await renderer.render(p,options);
    assert.deepEqual(inspect(outputPath,p),straight,'all optimized ProRes packets match');
    pixels(outputPath,p);
    console.log(straight.length+' frames, direct and compact match with alpha, Rec.709 and all timestamps');
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
