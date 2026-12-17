'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{createCanvas}=require('@napi-rs/canvas');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
const load=name=>require(path.join(root,'js',name));
const model=load('model'),render=load('render').render,spin=load('spin'),pickup=spin.pickup;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pickup-書き出し-'));
function ff(...args) {
  return execFileSync('ffmpeg',['-v','error','-y','-threads','2',...args],{maxBuffer:32*1024*1024});
}
const file=name=>path.join(dir,name);
(async()=>{
  const short=file('短い.mp4'),other=file('長い.mp4'),still=file('写真.png');
  const colors='color=c=red:s=180x320:d=0.9:r=10,drawbox=w=iw:h=ih:color=lime:t=fill:enable=gte(t\\,0.2),drawbox=w=iw:h=ih:color=blue:t=fill:enable=gte(t\\,0.6)';
  ff('-f','lavfi','-i',colors,'-c:v','libx264','-pix_fmt','yuv420p',short);
  ff('-f','lavfi','-i','color=c=red:s=270x480:d=8:r=10','-c:v','libx264','-pix_fmt','yuv420p',other);
  ff('-f','lavfi','-i','color=c=yellow:s=180x320','-frames:v','1',still);
  const p=model.createProject('spin');
  Object.assign(p,{width:480,height:270,duration:1,fps:10,backgroundMode:'transparent'});
  Object.assign(p.spin,{density:16,motion:'pulse',turns:1});
  for(const [i,source] of [other,short,still,short].entries()) {
    Object.assign(p.cards[i],{mediaPath:source,mediaType:i===2?'image':'video',mediaOffset:i===1 || i===3?.2:0});
  }
  pickup.toggle(p,true,1);pickup.setTiming(p,1,2.6);
  const s=p.spin.pickup;
  Object.assign(s,{title:'紹介シーン',description:'選んだ映像を\n拡大します。'});
  async function check(name,slot,restart) {
    s.slot=slot;s.restart=restart;
    const outputPath=file(name+'.mov'),progress=[];
    await render(p,{createCanvas,outputPath,onProgress:n=>progress.push(n),softwareSpin:true});
    assert.equal(progress.at(-1),1);
    const [v]=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',outputPath])).streams;
    assert.equal(v.codec_name,'prores');assert.match(v.pix_fmt,/^yuva444p/);
    assert.deepEqual([v.width,v.height,+v.nb_frames,+v.duration],[p.width,p.height,36,3.6]);
    const raw=ff('-i',outputPath,'-pix_fmt','rgba','-f','rawvideo','-');
    const stride=p.width*p.height*4;
    assert.equal(raw.length,36*stride);
    function pixel(frame,x,y){
      const i=frame*stride+(Math.floor(y)*p.width+Math.floor(x))*4;
      return Array.from(raw.subarray(i,i+4));
    }
    const start=spin.projectPoint(spin.scene(p,0).at(-1),0,0);
    assert.ok(pixel(0,start.x,start.y)[0]>225,'first ring clip');
    // At 0.2 s the video with the 0.2 s in-point is still green. Applying
    // the ring's 2× rate to the video as well would expose its blue frames.
    const near=spin.scene(p,.2).filter(panel=>panel.slot===1).at(-1);
    const point=spin.projectPoint(near,0,0);
    assert.ok(pixel(2,point.x,point.y)[1]>205,'clip plays at normal speed during rotation');
    const selection=pickup.transition(p,p.duration,spin.sequence(p));
    const target=pickup.layout(p);
    const end=Math.ceil((pickup.start(p)+selection.seconds)*p.fps-1e-8);
    const sample=n=>pixel(n,target.x,target.y);
    if(slot===1){
      assert.ok(sample(end)[restart?1:2]>220,'first enlarged frame honors replay and source offset '+sample(end));
      assert.ok(sample(35)[2]>220 && sample(35)[0]<20,'last video frame is held');
    }else assert.ok(sample(end)[0]>215 && sample(end)[1]>215 && sample(end)[2]<30,'chosen still');
    for(let n=0;n<36;n++)assert.equal(pixel(n,0,0)[3],p.backgroundMode==='transparent'?0:255);
    if(p.backgroundMode==='transparent')assert.equal(pixel(35,p.width*.955,p.height*.5)[3],0,'other clips fade out');
    const b=target.box;
    let whites=0,aqua=0;
    for(let j=Math.ceil(b.y);j<b.y+b.height;j++)for(let i=Math.ceil(b.x);i<b.x+b.width;i++){
      const [r,g,blue,a]=pixel(35,i,j);
      if(r>185 && g>195 && blue>205 && a>=250)whites++;
      if(r<159 && g>185 && blue>174 && a>=248)aqua++;
    }
    assert.ok(whites>90 && aqua>6,'glyphs and accent '+whites+' '+aqua);
    assert.ok(raw.subarray(34*stride,35*stride).equals(raw.subarray(35*stride)),'static tail');
  }
  await check('連続再生',1,false);
  p.spin.turns=2;
  await check('紹介で再生',1,true);
  Object.assign(p,{width:270,height:480,backgroundMode:'solid'});
  s.title='';await check('縦長の写真',2,true);
  const ffmpegPath=process.env.FFMPEG_PATH || (process.platform==='win32'?'':execFileSync('which',['ffmpeg']).toString().trim());
  if (ffmpegPath) {
    let encodes=0;
    const exportProject=load('recent-export')(async(project,options)=>{
      fs.writeFileSync(options.outputPath,'movie '+(++encodes));return {outputPath:options.outputPath};
    });
    const options={outputPath:file('cache.mov'),ffmpegPath,createCanvas,fontsReady:()=>true};
    await exportProject(p,options);
    assert.equal((await exportProject(p,options)).reused,true);
    s.description+='変更';await exportProject(p,options);assert.equal(encodes,2);
    s.descriptionFont='Yu Gothic';await exportProject(p,options);assert.equal(encodes,3);
    p.spin.turns=3;await exportProject(p,options);assert.equal(encodes,4);
    await exportProject(p,{...options,fontsReady:()=>false});assert.equal(encodes,5);
  }
  console.log('3 ProRes 4444 MOVs, 108 frames. Continuous playback, replay with in-point, alpha, captions, portrait photo, held frames and font-aware reuse passed.');
})().finally(()=>fs.rmSync(dir,{force:true,recursive:true})).catch(error=>{console.error(error);process.exitCode=1;});
