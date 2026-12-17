'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),os=require('node:os'),fs=require('node:fs/promises');
const {Readable}=require('node:stream');
const Link=require('../js/youtube-link'),Tools=require('../js/youtube-tools'),Import=require('../js/youtube-import');
const Batch=require('../js/media-batch'),Model=require('../js/model');
const id='AbC_Def-gHi',url='https://www.youtube.com/watch?v='+id;
const clip={link:'https://youtu.be/'+id+'?t=90&si=private',length:3.5};

test('single-video YouTube links normalize to the same HTTPS watch URL with a separate start time',()=>{
  for(const [input,start] of [
    [url,0],['youtu.be/'+id+'?t=1m30s',90],['http://youtube.com/watch?v='+id+'&list=xyz&index=3&t=512.23',512.23],
    ['https://m.youtube.com/shorts/'+id+'/?si=extra&start=1:02.5',62.5],['youtube.com/embed/'+id+'#t=00:01:23',83],
    ['youtube.com/live/'+id+'?time_continue=1h2m3s',3723],['https://www.youtube-nocookie.com/embed/'+id,0],
    ['  https://music.youtube.com/watch?v='+id+'&foo=bar  ',0]
  ]) assert.deepEqual(Link.parse(input),{id,url,start});
  assert.deepEqual(Link.request(clip),{id,url,start:90,length:3.5});
  assert.deepEqual(Link.request({...clip,start:0,length:'.5'}),{id,url,start:0,length:.5});
  assert.equal(Link.request({...clip,start:'02:00.2347',length:'120'}).start,120.235);
});

test('untrusted URLs and out-of-range timestamps are rejected before any I/O',async()=>{
  for(const link of [null,{},'',id,'file:///a.mp4','data:text/plain,'+url,'javascript:'+url,
    'https://youtu.be:444/'+id,'https://youtube.com@example.org/watch?v='+id,'https://example.org@youtube.com/watch?v='+id,
    'https://youtube.com.example.org/watch?v='+id,'//youtu.be/'+id,'https://127.0.0.1/'+id,
    'youtube.com/playlist?list='+id,'youtu.be/'+id+'/two',url+'&v='+id,url+'a',url+' --exec foo',url+'\n'+url,
    url+'&t=-1',url+'&start=bad',url+'#'+'x'.repeat(2048),'youtu.be/'+id+'\\segment'
  ]) await assert.rejects(Import.importClip({link,length:2},{}),/リンク|開始位置/);
  for(const start of ['-1','1:60','1:60:20','Infinity','x','1.5m',86401,true,[1]])assert.throws(()=>Link.request({...clip,start}),/開始位置/);
  for(const length of [null,undefined,-1,0,.499,120.001,Infinity,NaN,'0x20',true,[4]])assert.throws(()=>Link.request({...clip,length}),/長さ/);
});

test('extractor accepts one permitted public item, requests silent MP4 and never forwards pasted parameters',()=>{
  const input=Link.request({...clip,start:'2:00.1',length:.6});
  const args=Import.argsFor(input,'C:\\テスト folder\\deno.exe','C:\\FFmpeg\\ffmpeg.exe');
  const value=k=>args[args.indexOf(k)+1];
  assert.deepEqual(args.slice(-2),['--',url]);
  assert.equal(value('--download-sections'),'*120.1-120.7');
  assert.equal(value('--js-runtimes'),'deno:C:\\テスト folder\\deno.exe');
  assert.equal(value('--downloader'),'ffmpeg');assert.equal(value('--use-extractors'),'youtube');
  assert.equal(value('--output'),'clip.mp4');assert.match(value('--format'),/ext=mp4.*avc1/);
  assert.match(value('--match-filters'),/availability=public & !is_live & !has_drm & duration>120.1/);
  for(const flag of ['--ignore-config','--no-plugin-dirs','--no-remote-components','--no-playlist','--no-update'])assert.ok(args.includes(flag));
  assert.ok(args.some(a=>a.startsWith('ffmpeg_o:-an ') && a.includes('-fs 536870912')));
  assert.doesNotMatch(args.join(' '),/si=private|--cookies|--exec|--username|--password|--allow-unplayable-formats/);
});

test('all ten media layouts can replace just one source and keep independent framing and timing',()=>{
  for(const mode of ['cards','half','trapezoid','quad','highlight','mystery','relic','showcase','gallery','spin']){
    const p=Model.createProject(mode), index=Model.activeCards(p).length-1;
    const c=p.cards[index];Object.assign(c,{mediaPath:'old.mp4',mediaType:'video',mediaOffset:52,mediaX:43,mediaY:-8,mediaScale:120});
    const plan=Batch.plan(p,1,index),file={name:'動画 · 3秒',path:'local.mp4',type:'video',resetOffset:true};
    const {project}=Batch.stage(plan,[file],[index],false);
    assert.equal(project.cards[index].mediaOffset,0);
    assert.deepEqual(project.cards[index],{...c,mediaPath:file.path,mediaOffset:0,name:file.name},mode);
    assert.equal(c.mediaOffset,52);
    assert.equal(Batch.stage(plan,[{...file,resetOffset:false}],[index],false).project.cards[index].mediaOffset,52);
  }
  assert.equal(Batch.capacity(Model.createProject('pips')),0);
});

test('cancelled or failed acquisitions leave no partial media and do not touch other files',async t=>{
  const base=await fs.mkdtemp(path.join(os.tmpdir(),'yt-abort-'));
  t.after(()=>fs.rm(base,{recursive:true,force:true}));
  const folder=path.join(base,'YouTube');await fs.mkdir(folder);
  const original=path.join(folder,'original.mp4');await fs.writeFile(original,'keep');
  const c=new AbortController(),options={base,signal:c.signal,prepare:async()=>({})};
  const partial=async(_,dir)=>fs.writeFile(path.join(dir,'clip.mp4'),'partial');
  await assert.rejects(Import.importClip(clip,{...options,download:partial}),/空か大きすぎ/);
  await assert.rejects(Import.importClip(clip,{...options,download:async(...args)=>{
    await partial(...args);throw Object.assign(new Error(),{code:'ENOSPC'});
  }}),/空き容量/);
  await assert.rejects(Import.importClip(clip,{...options,download:async(...args)=>{
    await partial(...args);c.abort();
  }}),{name:'AbortError'});
  await assert.rejects(Import.importClip(clip,{...options,prepare:()=>assert.fail('cancelled before setup')}),{name:'AbortError'});
  assert.deepEqual(await fs.readdir(folder),['original.mp4']);assert.equal(await fs.readFile(original,'utf8'),'keep');
});

test('tool integrity checks reject untrusted downloads and remove the staged executables',async t=>{
  const base=await fs.mkdtemp(path.join(os.tmpdir(),'yt-tools-'));t.after(()=>fs.rm(base,{recursive:true,force:true}));
  let calls=0;
  const c=new AbortController(),options={signal:c.signal,progress:()=>{},download:url=>{
    calls++;assert.match(url,/^https:\/\/github\.com\/yt-dlp\/yt-dlp\/releases\/download\/[0-9.]+\/yt-dlp\.exe$/);
    return Readable.from([Buffer.from('not an executable')]);
  }};
  await assert.rejects(Tools.ensure(base,options),/yt-dlp.*GitHub/);
  for(const name of await fs.readdir(base))assert.deepEqual(await fs.readdir(path.join(base,name)),[]);
  c.abort();await assert.rejects(Tools.ensure(base,options));assert.equal(calls,1);
});
