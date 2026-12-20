'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{createCanvas}=require('@napi-rs/canvas');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
const load=name=>require(path.join(root,'js',name));
const model=load('model'),renderer=load('render'),spin=load('spin');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'spin-動画-'));
function ff(...args) {
  return execFileSync('ffmpeg',['-v','error','-y','-threads','2',...args],{maxBuffer:32*1024*1024});
}
function info(f) {
  return JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',f])).streams;
}
(async()=>{
  const clip=path.join(dir,'緑に変わる.mp4'),image=path.join(dir,'静止画.png'),landscape=path.join(dir,'camera.mp4');
  const rotated=path.join(dir,'縦に回転.mp4'),out=path.join(dir,'重ねる.mov');
  const red='color=c=red:s=180x320:d=0.7:r=10,drawbox=w=iw:h=ih:color=lime:t=fill:enable=gte(t\\,0.4)';
  ff('-f','lavfi','-i',red,'-c:v','libx264','-pix_fmt','yuv420p',clip);
  ff('-f','lavfi','-i','color=c=blue:s=426x240','-frames:v','1',image);
  ff('-f','lavfi','-i','color=c=white:s=320x180:d=1:r=10,drawbox=x=0:y=0:w=160:h=180:color=yellow:t=fill','-c:v','libx264',landscape);
  ff('-display_rotation:v:0','90','-i',landscape,'-c','copy',rotated);
  assert.ok(info(rotated)[0].side_data_list.some(data=>data.rotation===90),'fixture needs a 90° display matrix');
  const p=model.createProject('spin');
  assert.equal(p.backgroundMode,'transparent');
  Object.assign(p,{width:480,height:270,duration:2,fps:10});
  Object.assign(p.spin,{density:20,motion:'wave',tilt:19,turns:1});
  for(const [i,file] of [clip,image,clip,rotated].entries()) {
    Object.assign(p.cards[i],{mediaPath:file,mediaType:i===1?'image':'video',mediaOffset:i===2?.4:0});
  }
  const progress=[];
  await renderer.render(p,{createCanvas,outputPath:out,onProgress:n=>progress.push(n)});
  assert.equal(progress.at(-1),1);
  const streams=info(out);assert.equal(streams.length,1);
  const [v]=streams;
  assert.deepEqual([v.color_space,v.color_transfer,v.color_primaries],['bt709','bt709','bt709']);
  assert.equal(v.codec_name,'prores');assert.match(v.pix_fmt,/^yuva444p/);
  assert.deepEqual([v.width,v.height,+v.nb_frames,+v.duration],[480,270,20,2]);
  const pixels=ff('-i',out,'-pix_fmt','rgba','-f','rawvideo','-');
  assert.equal(pixels.length,20*480*270*4);
  function pixel(n,x,y){
    const offset=((n*p.height+Math.floor(y))*p.width+Math.floor(x))*4;
    return Array.from(pixels.subarray(offset,offset+4));
  }
  const sample=(n,u=0,v=0)=>{
    const q=spin.scene(p,n/p.fps).at(-1);assert.equal(q.slot,n%4);
    const point=spin.projectPoint(q,u,v);
    return pixel(n,point.x,point.y);
  };
  for(let n=0;n<20;n++){
    const rgba=sample(n);assert.ok(rgba[3]>250,'opaque panel '+n);
    assert.equal(pixel(n,0,0)[3],0);
    if(n%4===3){
      assert.ok(sample(n,0,-.64)[2]>210 && sample(n,0,.64)[2]<36,'phone rotation metadata applied '+n);
    } else {
      const channel=n===0?0:n%4===1?2:1;
      assert.ok(rgba[channel]>212 && rgba[(channel+1)%3]<40 && rgba[(channel+2)%3]<40,'source and video time '+n+' '+rgba);
    }
  }
  // Re-import over a moving background. The original color must survive in
  // both corners, even after the underlay changes from white to black.
  const bg='color=c=white:s=480x270:d=2:r=10,drawbox=w=iw:h=ih:color=black:t=fill:enable=gte(t\\,1)';
  const over=ff('-f','lavfi','-i',bg,'-i',out,'-filter_complex','[0:v][1:v]overlay=alpha=straight:format=rgb',
    '-frames:v','20','-pix_fmt','rgb24','-f','rawvideo','-');
  const stride=p.width*p.height*3;
  assert.equal(over.length,20*stride);
  for(let i=0;i<20;i++){
    for(const off of [0,stride-3]) {
      const rgb=over.subarray(i*stride+off,i*stride+off+3);
      assert.ok(rgb.every(v=>i<10 ? v>247 : v<8),'visible underlay on frame '+i);
    }
  }
  // Half the pixels are opaque red. The hidden half contain bright cyan.
  // Scaling unassociated color first would produce a gray fringe.
  const pattern=path.join(dir,'透過.png'),w=128,h=128,rgba=Buffer.alloc(w*h*4);
  for(let i=0;i<rgba.length;i+=4)rgba.set(i%8?[255,0,0,255]:[0,255,255,0],i);
  execFileSync('ffmpeg',['-v','error','-f','rawvideo','-s','128x128','-pix_fmt','rgba','-i','-','-frames:v','1',pattern],{input:rgba});
  const scaled=await load('alpha-source').firstFrame({ffmpegPath:'ffmpeg',path:pattern,size:{width:32,height:32},panelMedia:true,filterAlpha:true,rgba:true});
  const mid=scaled.subarray(4*(16*32+16),4*(16*32+17));
  assert.ok(mid[0]>244 && mid[1]<5 && mid[2]<5 && Math.abs(mid[3]-128)<3,'filtered RGBA '+[...mid]);
  const original=fs.readFileSync(out);
  p.duration=10;
  const controller=new AbortController();
  await assert.rejects(renderer.render(p,{createCanvas,outputPath:out,signal:controller.signal,
    onProgress:progress=>{if(progress>0 && progress<1)controller.abort();}}),e=>e.code==='CANCELLED');
  assert.deepEqual(fs.readFileSync(out),original,'cancel must preserve previous MOV');
  assert.deepEqual(fs.readdirSync(dir).filter(f=>f.endsWith('.mov')),['重ねる.mov']);
  p.cards[0].mediaOffset=19;
  await assert.rejects(renderer.render(p,{createCanvas,outputPath:out}),e=>e.code==='MEDIA_OFFSET_OUT_OF_RANGE');
  console.log('20 ProRes 4444 frames, alpha, animated video, independent offsets, final-frame hold, phone orientation, static image, cancellation and invalid offsets passed.');
})().finally(()=>fs.rmSync(dir,{force:true,recursive:true})).catch(error=>{console.error(error);process.exitCode=1;});
