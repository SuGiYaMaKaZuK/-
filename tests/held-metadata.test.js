'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const {EventEmitter}=require('node:events');

// Single video-track metadata as produced by the compact ProRes encoder.
function word(n){const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;}
function box(type,...children){
  const data=Buffer.concat(children);
  return Buffer.concat([word(data.length+8),Buffer.from(type),data]);
}
function movie({count=90,delta=1000,base=30000,version=0,variable=false}={}){
  const mdhd=box('mdhd',word(version<<24),Buffer.alloc(version===1?16:8),word(base),Buffer.alloc(12));
  const stts=box('stts',word(0),word(1),word(count),word(delta));
  const stsz=box('stsz',word(0),word(variable?0:10),word(count),Buffer.alloc(variable?count*4:0));
  const mdat=Buffer.concat([word(1),Buffer.from('mdat'),word(0),word(40),Buffer.alloc(24)]);
  return Buffer.concat([box('ftyp'),mdat,box('moov',box('trak',box('mdia',mdhd,
    box('minf',box('stbl',stts,stsz)))))]);
}

function fixture(t){
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'nolab-held-'));
  t.after(()=>fs.rmSync(directory,{force:true,recursive:true}));
  const module={exports:{}};
  let extra='',status=0;
  const spawn=()=>{
    const child=new EventEmitter();
    child.stdout=new EventEmitter();child.stderr=new EventEmitter();
    queueMicrotask(()=>{
      child.stdout.emit('data',Buffer.from(extra+'out_time_us=2000000\nprogress=end\n'));
      child.emit('close',status);
    });
    return child;
  };
  const script=fs.readFileSync(path.join(__dirname,'../js/held-frames.js'),'utf8');
  vm.runInNewContext(script,{module,Buffer,require:name=>name==='child_process'?{spawn}:require(name)});
  const output=path.join(directory,'試合.mov'),progress=[];
  const task=module.exports.create(directory,{fps:30},{onProgress:n=>progress.push(n)},Array(90).fill(0),1);
  return {progress,run(data,report='',code=0){
    status=code;extra=report;
    fs.writeFileSync(output,data);
    return task.expand(output);
  }};
}

test('older FFmpeg missing the stream-copy counter accepts only complete matching MOV tables',async t=>{
  const f=fixture(t);
  await f.run(movie());await f.run(movie({variable:true,version:1}));
  assert.ok(f.progress[0]>.9 && f.progress[0]<1);
  for(const data of [movie({count:89}),movie({base:24000}),movie({delta:999}),
    movie().subarray(0,-1),Buffer.alloc(0),Buffer.alloc(128),box('mdat',movie())]){
    await assert.rejects(f.run(data),{code:'HELD_FRAMES_UNSUPPORTED'});
  }
  await assert.rejects(f.run(movie(),'frame=89\n'),{code:'HELD_FRAMES_UNSUPPORTED'});
  await assert.rejects(f.run(movie(),'',1),/書き込めません/);
});
