'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const model=require('../js/model');
const createSession=require('../js/recent-export');

function setup(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'card-reuse-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const p=model.createProject();
  const options={ffmpegPath:path.join(dir,'ffmpeg'),outputPath:path.join(dir,'a.mov')};
  fs.writeFileSync(options.ffmpegPath,'encoder');
  const source=path.join(dir,'source.png');
  fs.writeFileSync(source,'first');
  Object.assign(p.cards[0],{mediaType:'image',mediaPath:source});
  let count=0;
  const write=async function(project,settings){
    count++;fs.writeFileSync(settings.outputPath,'original frames '+count);return {outputPath:settings.outputPath};
  };
  return {p,options,source,dir,write,session:createSession(write),count:()=>count};
}

test('unchanged rerenders reuse checked bytes at the same or another selected movie path',async t=>{
  const {p,options,dir,session,count}=setup(t);
  const orig=options.outputPath,other=path.join(dir,'b.mov');
  await session(p,options);
  assert.equal((await session(p,options)).reused,true);
  let called=[];
  assert.equal((await session(p,{...options,outputPath:other,onProgress:step=>called.push(step)})).reused,true);
  assert.deepEqual(called,[{phase:'copy',progress:0},1]);
  assert.ok(fs.readFileSync(orig).equals(fs.readFileSync(other)));assert.equal(count(),1);
  fs.unlinkSync(orig);
  assert.equal((await session(p,{...options,outputPath:other})).reused,true);
});

test('edits to settings, sources, encoder, output, a missing movie or Shift force a fresh encode',async t=>{
  const {p,options,source,session,count}=setup(t);
  await session(p,options);
  for (const change of [
    ()=>{p.cards[0].mediaScale=110;},
    ()=>fs.writeFileSync(source,'new media'),
    ()=>fs.writeFileSync(options.ffmpegPath,'new encoder'),
    ()=>fs.writeFileSync(options.outputPath,'unrelated movie'),
    ()=>fs.unlinkSync(options.outputPath)
  ]){
    const before=count();change();await session(p,options);assert.equal(count(),before+1);
  }
  await session(p,{...options,forceRender:true});assert.equal(count(),7);
});

test('a changed source during encode cannot seed reuse, and a cancelled copy preserves the destination',async t=>{
  const {p,options,dir,write,count,source}=setup(t);let change=true;
  const session=createSession(async (p,o)=>{const output=await write(p,o);if(change){fs.writeFileSync(source,'replaced');change=false;}return output;});
  await session(p,options);await session(p,options);assert.equal(count(),2);
  const destination=path.join(dir,'existing.mov');fs.writeFileSync(destination,'previous movie');
  const controller=new AbortController();
  await assert.rejects(session(p,{...options,outputPath:destination,signal:controller.signal,onProgress:()=>controller.abort()}),{code:'CANCELLED'});
  assert.equal(fs.readFileSync(destination,'utf8'),'previous movie');
  assert.equal(fs.readdirSync(dir).some(f=>f.startsWith('.card-reveal-')),false);
});

test('if a source changes during a cached copy, only the freshly rendered output is committed',async t=>{
  const {p,options,dir,session,count,source}=setup(t);await session(p,options);
  const o={...options,outputPath:path.join(dir,'b.mov'),onProgress:step=>{
    if(step.phase==='copy')fs.writeFileSync(source,'new content');
  }};
  await session(p,o);assert.equal(count(),2);assert.equal(fs.readFileSync(o.outputPath,'utf8'),'original frames 2');
});
