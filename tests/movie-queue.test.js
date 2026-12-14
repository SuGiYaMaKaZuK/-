'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {mkdtemp,rm,readdir,readFile,writeFile}=require('node:fs/promises');
const os=require('node:os'),path=require('node:path');
const queue=require('../js/movie-queue');
const Model=require('../js/model');

async function setup(t){
  const parent=await mkdtemp(path.join(os.tmpdir(),'NOLAB #100% 試験-'));
  t.after(()=>rm(parent,{recursive:true,force:true}));
  const jobs=['timer','cards','ranking','stinger'].map((mode,i)=>({name:['../../CON','同名','同名','D:\\上書き*?.jpg'][i],project:Model.createProject(mode)}));
  return {parent,jobs};
}
test('batch uses numbered Windows-safe names and a new folder even for identical runs',async t=>{
  const {parent,jobs}=await setup(t);
  const updates=[];
  let concurrent=0;
  const run=()=>queue.run(jobs,parent,async(p,output,progress,force,load)=>{
    assert.equal(++concurrent,1);
    assert.equal(force,false);assert.equal(load,false);
    progress({phase:'copy',progress:0});progress(.511);progress(.519);progress(.3);progress(1);
    await writeFile(output,p.mode,{flag:'wx'});
    concurrent--;return {outputPath:output,imported:false};
  },{importAfter:false,onUpdate:e=>updates.push(e)});
  const a=await run(),b=await run();
  assert.notEqual(a.folder,b.folder);
  assert.deepEqual(updates.slice(0,4).map(e=>e.progress),[0,51,99,100]);
  assert.equal((await readdir(a.folder)).length,jobs.length);
  for(const {outputPath,index} of a.results) {
    assert.equal(path.dirname(outputPath),a.folder);
    assert.doesNotMatch(path.basename(outputPath),/[<>:"/\\|?*]/);
    assert.equal(await readFile(outputPath,'utf8'),jobs[index].project.mode);
  }
  assert.match(queue.filename(1,'😄'.repeat(100)),/^02 😄{48}\.mov$/u);
  assert.equal(queue.filename(0,'.  .'),'01 演出.mov');
});
test('invalid drafts and a missing source do not skip subsequent jobs or count an import error as a lost movie',async t=>{
  const {parent,jobs}=await setup(t);
  jobs[0].project.fps=-1;
  const result=await queue.run(jobs,parent,async(p,output)=>{
    if(p.mode==='cards')throw new Error('素材がありません');
    await writeFile(output,p.mode);
    return {outputPath:output,importError:p.mode==='ranking'?'Premiereが応答しません':''};
  });
  assert.deepEqual(result.results.map(x=>x.state),['failed','failed','warning','done']);
  assert.match(result.results[1].error,/素材/);
  assert.equal((await readdir(result.folder)).length,2);
});
test('cancel stops the current job, preserves complete movies and never schedules the next one',async t=>{
  const {parent,jobs}=await setup(t);
  const ac=new AbortController(),seen=[],events=[];
  const result=await queue.run(jobs,parent,async(p,output)=>{
    seen.push(p.mode);
    if(p.mode==='cards'){ac.abort();throw new Error('stop');}
    await writeFile(output,p.mode);
    return {outputPath:output};
  },{signal:ac.signal,onUpdate:e=>events.push(e)});
  assert.deepEqual(seen,['timer','cards']);
  assert.equal(result.cancelled,true);
  assert.equal(events.at(-1).state,'cancelled');
  assert.equal((await readdir(result.folder)).length,1);
  assert.equal(await queue.run(jobs,parent,async()=>assert.fail(),{signal:ac.signal}),null);
});
test('empty selections, cancelled dialogs and total failures leave no stray output folders',async t=>{
  const {parent,jobs}=await setup(t);
  await assert.rejects(queue.run([],parent),/選んで/);
  await assert.rejects(queue.run(jobs,'./relative'),/フォルダー/);
  const result=await queue.run(jobs,parent,async()=>{throw new Error('error');});
  assert.equal(result.folder,null);assert.deepEqual(await readdir(parent),[]);
});
