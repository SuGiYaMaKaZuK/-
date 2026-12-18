'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process'),{createCanvas}=require('@napi-rs/canvas');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
const load=name=>require(path.join(root,'js',name));
const model=load('model'),chart=load('line-chart'),render=load('render').render;
const ffmpegPath=process.env.FFMPEG_PATH || 'ffmpeg';
const ff=(...args)=>execFileSync(ffmpegPath,['-nostdin','-v','error','-threads','2',...args]);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nolab-チャート-'));
const outputPath=path.join(dir,'折れ線 テスト.mov');
function movie(p) {
  const info=JSON.parse(execFileSync('ffprobe',['-loglevel','error','-show_streams','-of','json',outputPath])).streams;
  assert.equal(info.length,1);
  const v=info[0];
  assert.equal(v.codec_name,'prores');assert.equal(v.profile,'4444');assert.match(v.pix_fmt,/^yuva444p/);
  assert.equal(v.width,p.width);assert.equal(v.height,p.height);
  assert.equal(v.r_frame_rate,p.fps+'/1');assert.equal(+v.nb_frames,Math.ceil(p.duration*p.fps-1e-8));
  const frames=ff('-i',outputPath,'-f','framemd5','-').toString().split('\n').filter(line=>line && !line.startsWith('#'));
  assert.equal(frames.length,+v.nb_frames);
  frames.forEach((line,i)=>{
    const cells=line.split(',').map(x=>x.trim());
    assert.equal(+cells[1],i);assert.equal(+cells[2],i);assert.equal(+cells[3],1);
  });
  return frames;
}
function alpha(t) {
  return ff('-ss',String(t),'-i',outputPath,'-frames:v','1','-vf','alphaextract,format=gray','-f','rawvideo','-');
}
(async()=>{
  const p=model.createProject('line');
  Object.assign(p,{width:640,height:360,fps:24,duration:5.03,backgroundMode:'transparent'});
  Object.assign(p.line,{start:.5,seconds:1.1,title:'売上の推移',unit:'万円',
    points:chart.parse('1月\t-20\n2月\t250.1\n3月\t15.5\n4月\t99')});
  const progress=[],plan=load('line-export').framePlan(p);
  assert.ok(load('held-frames').worthwhile(p,plan.timeline.length-plan.draw.length,plan.timeline.length));
  await render(p,{createCanvas,ffmpegPath,outputPath,onProgress:n=>progress.push(n)});
  assert.equal(progress.at(-1),1);assert.ok(progress.includes(.9));
  const compact=movie(p);
  const hashes=compact.map(line=>line.split(',').pop());
  assert.equal(hashes[0],hashes[12]);
  assert.notEqual(hashes[12],hashes[24]);assert.notEqual(hashes[24],hashes[48]);
  assert.equal(hashes[48],hashes.at(-1));
  const start=alpha(0),end=alpha(3);
  assert.equal(end.length,p.width*p.height);
  assert.equal(end[0],0);assert.ok(end.some(n=>n>250));
  assert.ok(end.filter(n=>n>10).length>start.filter(n=>n>10).length);
  await render(p,{createCanvas,ffmpegPath,outputPath,disableHeldFrames:true});
  assert.deepEqual(movie(p),compact);
  Object.assign(p,{width:360,height:640,fps:30,duration:.5,backgroundMode:'solid'});
  Object.assign(p.line,{start:0,seconds:.5,motion:'linear'});
  await render(p,{createCanvas,ffmpegPath,outputPath});
  const portrait=movie(p);
  assert.notEqual(portrait[0].split(',').pop(),portrait.at(-1).split(',').pop());
  assert.ok(alpha(.3).every(n=>n>=254));
  const controller=new AbortController(),old=fs.readFileSync(outputPath);
  await assert.rejects(render(p,{ffmpegPath,outputPath,signal:controller.signal,
    createCanvas(w,h) {const c=createCanvas(w,h);controller.abort();return c;}}),e=>e.code==='CANCELLED');
  assert.deepEqual(fs.readFileSync(outputPath),old);
  assert.deepEqual(fs.readdirSync(dir),[path.basename(outputPath)]);
  // Only Premiere's native save dialog and import are simulated. Exercise
  // the distributed bridge, font fingerprint, renderer and reuse path.
  const nativeImports=[];
  const window={CardModel:model,cep_node:{require},__adobe_cep__:{
    getSystemPath:()=>root,
    evalScript(script,callback){
      if (script.includes('CardReveal.pickOutput('))return callback(JSON.stringify(outputPath));
      assert.ok(script.includes('CardReveal.importRendered('+JSON.stringify(outputPath)+')'));
      nativeImports.push(outputPath);callback('{"ok":true}');
    }
  }};
  const document={fonts:{status:'loaded'},createElement:()=>createCanvas(1,1)};
  require('node:vm').runInNewContext(fs.readFileSync(path.join(root,'js','bridge.js'),'utf8'),
    {window,document,console,AbortController});
  const bridge=window.CardBridge;
  assert.ok(bridge.hasHost);
  const first=await bridge.render(p);
  assert.ok(first.imported && !first.reused);
  assert.deepEqual(movie(p),portrait);
  const cached=await bridge.render(p);
  assert.ok(cached.imported && cached.reused);
  p.line.points[0].value=33;
  const updated=await bridge.render(p);
  assert.ok(updated.imported && !updated.reused);
  assert.notDeepEqual(movie(p),portrait);
  assert.equal(nativeImports.length,3);
  console.log('Line MOV passed. '+compact.length+' decoded frames with identical alpha, color and timestamps. Portrait, transparency, cancellation OK.');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>fs.rmSync(dir,{recursive:true,force:true}));
