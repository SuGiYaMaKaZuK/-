'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const crypto = require('node:crypto');
const Lib = require('../js/library');
const Model = require('../js/model');
const Groups = require('../js/media-groups');
const Media = require('../js/media-library');

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), '共有テスト-'));
  t.after(() => fs.rm(dir, {recursive:true, force:true}));
  const source = path.join(dir, '送信元'), dest = path.join(dir, '受信先');
  const file = path.join(dir, '演出.nolab');
  await fs.mkdir(source);
  const image = path.join(source, '素材.PNG'), video = path.join(source, '紹介.mp4');
  await fs.writeFile(image, Buffer.from(await fs.readFile(path.join(__dirname,'../examples/media/boss.png.base64'),'utf8'),'base64'));
  await fs.writeFile(video, crypto.randomBytes(2100000));
  const state = Lib.create(), project = Model.createProject('quad');
  Model.setQuadCount(project, 5);
  Object.assign(project.cards[0], {mediaPath:image, mediaType:'image', mediaScale:134, mediaX:42, mediaY:-31});
  Object.assign(project.cards[4], {mediaPath:video, mediaType:'video', mediaOffset:2.7});
  Model.setQuadCount(project, 4);
  const group = Lib.addGroup(state, '配信');
  const preset = Lib.savePreset(state, {name:'紹介',groupId:group.id,project});
  Lib.savePlacement(state, {...Lib.placementFrom(project,project.cards[0].id),name:'配置'});
  const g = Groups.add(state,'image','立ち絵');
  Groups.assign(state,'image',[image],g.id);
  Groups.assign(state,'image',[path.join(dir,'不要.png')],g.id);
  const window = {
    CardLibrary:Lib, CardModel:Model, CardMediaGroups:Groups, CardMediaLibrary:Media,
    __adobe_cep__:{getSystemPath:()=>path.resolve(__dirname,'..'),evalScript:(script, cb)=>{
      assert.match(script,/CardReveal\.pick(Save|Load)Share\(\)/);
      cb(JSON.stringify(script.includes('pickSaveShare') ? file.slice(0,-6) : file));
    }},
    cep_node:{require:name=>name==='process'?{env:{LOCALAPPDATA:dest}}:require(name)}
  };
  vm.runInNewContext(await fs.readFile(path.join(__dirname,'../js/bridge.js'),'utf8'),{window,console});
  const transfer = require('../js/transfer')(Lib,Model,Groups,window.CardBridge.mediaTypeForName);
  return {state,project,group,preset,window,transfer,source,dest,file,image,video};
}

test('CEP library transfer moves original files once, maps groups, restores a hidden fifth slot and preserves existing names', async t=>{
  const {state,window,source,image,video,file} = await fixture(t);
  const target = Lib.create();
  const existing = Lib.addGroup(target,'配信');
  Lib.savePreset(target,{name:'紹介',groupId:existing.id,project:Model.createProject('half')});
  Lib.savePlacement(target,{...state.assets[0],id:null,mediaPath:'unrelated.png'});
  const incoming = await fs.readFile(image), movie = await fs.readFile(video);
  const before = Lib.clone(state);
  window.CardLibraryPanel = {getState:()=>state,commit:fn=>fn(target)};
  const progress=[];
  const result = await window.CardBridge.transferLibrary('all',{progress:n=>progress.push(n)});
  assert.equal(result.files,2);
  assert.equal(result.file,file);
  assert.equal(progress.at(-1),100);
  assert.deepEqual(state,before);
  assert.equal((await fs.readFile(file)).includes(Buffer.from(source)),false);
  await fs.rm(source,{recursive:true});
  await window.CardBridge.transferLibrary(null,{});
  Lib.validate(target);
  assert.deepEqual(target.presets.map(p=>p.name),['紹介','紹介 (2)']);
  assert.deepEqual(target.assets.map(a=>a.name),['配置','配置 (2)']);
  assert.equal(target.presets[0].project.mode,'half');
  assert.equal(target.presets[1].groupId,existing.id);
  const output=target.presets[1].project;
  const card=output.cards[0], asset=target.assets[1];
  assert.equal(asset.mediaPath,card.mediaPath);
  assert.deepEqual([card.mediaScale,card.mediaX,asset.mediaY],[134,42,-31]);
  const group=target.mediaGroups.image.groups.find(g=>g.name==='立ち絵');
  assert.equal(Groups.groupFor(target,'image',asset.mediaPath),group.id);
  assert.deepEqual(await fs.readFile(card.mediaPath),incoming);
  Model.setQuadCount(output,5);
  assert.equal(output.cards[4].mediaOffset,2.7);
  assert.deepEqual(await fs.readFile(output.cards[4].mediaPath),movie);
});

test('group and preset exports exclude other records, placements and unused originals',async t=>{
  const {state,transfer,group,preset,file,dest,video} = await fixture(t);
  Lib.savePreset(state,{name:'別の演出',groupId:'main',project:Model.createProject('cards')});
  await fs.unlink(video);
  for(const scope of ['group:'+group.id,'preset:'+preset.id]){
    const target = Lib.create(), out=file+scope.replace(':','-');
    const result = await transfer.pack(state,scope,out);
    assert.equal(result.files,1);
    await transfer.unpack(out,dest,fn=>fn(target));
    assert.equal(target.presets.length,1);
    assert.equal(target.presets[0].project.cards[4].mediaPath,'');
    assert.equal(target.assets.length,0);
    assert.equal(Media.collect(target).length,1);
  }
  await assert.rejects(transfer.pack(state,'all',file),/元の素材/);
});

test('all templates and format settings survive a library transfer without media',async t=>{
  const {transfer,file,dest} = await fixture(t);
  const state=Lib.create(),target=Lib.create();
  for(const mode of ['cards','half','trapezoid','quad','highlight','mystery','gallery','showcase','pips','relic']){
    const project=Model.createProject(mode);
    if(mode==='showcase') Object.assign(project.showcase,{nameFont:'メイリオ',name:'紹介'});
    Lib.savePreset(state,{groupId:'main',name:mode,project});
  }
  await transfer.pack(state,'all',file);
  await transfer.unpack(file,dest,fn=>fn(target));
  assert.deepEqual(target.presets.map(p=>p.project),state.presets.map(p=>p.project));
});

test('corruption, cancellation, conflicts and quota errors leave no partial imports or overwritten files',async t=>{
  const {transfer,state,dest,file}=await fixture(t);
  const controller=new AbortController();
  await assert.rejects(transfer.pack(state,'all',file,{signal:controller.signal,progress:()=>controller.abort()}),/中止/);
  await assert.rejects(fs.stat(file),{code:'ENOENT'});
  await transfer.pack(state,'all',file);
  const original=await fs.readFile(file);
  await assert.rejects(transfer.pack(state,'all',file),{code:'EEXIST'});
  assert.deepEqual(await fs.readFile(file),original);
  await assert.rejects(transfer.unpack(file,dest,fn=>{fn(Lib.create());throw new Error('quota');}),/quota/);
  const cancel = new AbortController();
  await assert.rejects(transfer.unpack(file,dest,assert.fail,{signal:cancel.signal,progress:()=>cancel.abort()}),/中止/);
  const corrupt=Buffer.from(original);corrupt[corrupt.length-40]^=1;
  await fs.writeFile(file,corrupt);
  await assert.rejects(transfer.unpack(file,dest,assert.fail),/共有ファイル/);
  await fs.writeFile(file,original.subarray(0,-1));
  await assert.rejects(transfer.unpack(file,dest,assert.fail),/共有ファイル/);
  assert.deepEqual(await fs.readdir(dest),[]);
});

test('untrusted metadata cannot supply an external path or a file extension outside the media types',async t=>{
  const {transfer,state,file,dest}=await fixture(t);
  await transfer.pack(state,'all',file,{legacy:true});
  const bytes=await fs.readFile(file), offset=12+bytes.readUInt32LE(8);
  for(const change of [d=>d.bundle.assets[0].mediaPath='../elsewhere',d=>d.files[0].ext='../evil.png',d=>d.files[0].ext='.cmd']){
    const data=JSON.parse(bytes.subarray(12,offset));
    change(data);
    const json=Buffer.from(JSON.stringify(data)),header=Buffer.from(bytes.subarray(0,12));
    header.writeUInt32LE(json.length,8);
    const payload=Buffer.concat([header,json,bytes.subarray(offset,-32)]);
    await fs.writeFile(file,Buffer.concat([payload,crypto.createHash('sha256').update(payload).digest()]));
    await assert.rejects(transfer.unpack(file,dest,assert.fail),/共有ファイル|対象外/);
  }
  await assert.rejects(fs.stat(dest),{code:'ENOENT'});
});

test('multiple groups and checked individual presets share one portable, lossless selection', async t=>{
  const {state,transfer,window,source,group,file,image,video,dest} = await fixture(t);
  const main=Model.createProject('half');
  Object.assign(main.cards[0],{mediaPath:image,mediaType:'image'});
  Object.assign(main.cards[1],{mediaPath:video,mediaType:'video',mediaOffset:0.75});
  Lib.savePreset(state,{groupId:'main',name:'初回',project:main});
  const extra=Lib.addGroup(state,'予備');
  const single=Lib.savePreset(state,{groupId:extra.id,name:'進行',project:Model.createProject('pips')});
  const missing=Model.createProject('highlight');
  Object.assign(missing.cards[0],{mediaPath:path.join(source,'欠落.png'),mediaType:'image'});
  Lib.savePreset(state,{groupId:extra.id,name:'対象外',project:missing});
  const excluded=Lib.addGroup(state,'非公開');
  Lib.savePreset(state,{groupId:excluded.id,name:'不要',project:missing});
  window.CardLibraryPanel={getState:()=>state};
  const scope={groupIds:[group.id,'main','main'],presetIds:[single.id,single.id]};
  const before=Lib.clone(state);
  const expected=(await fs.stat(image)).size+(await fs.stat(video)).size;
  const summary=await window.CardBridge.describeShare(scope,{state});
  assert.deepEqual(summary,{groups:3,presets:3,files:2,mediaBytes:expected});
  await assert.rejects(transfer.describe(state,{groupIds:['main','missing']}),/見つかりません/);
  await assert.rejects(transfer.describe(state,{presetIds:[]}),/保存/);
  await assert.rejects(transfer.describe(state,'all'),/元の素材/);
  const originals=await Promise.all([image,video].map(source=>fs.readFile(source)));
  const result=await transfer.pack(state,scope,file);
  assert.equal(result.files,2);
  assert.deepEqual(state,before);
  await fs.rm(source,{recursive:true});
  const target=Lib.create();
  await transfer.unpack(file,dest,fn=>fn(target));
  assert.deepEqual(target.groups.map(g=>g.name),['Main','配信','予備']);
  assert.deepEqual(target.presets.map(p=>p.name),['紹介','初回','進行']);
  assert.equal(target.assets.length,0);
  assert.equal(target.presets[0].project.cards[4].mediaPath,'');
  assert.equal(target.presets[0].project.cards[0].mediaPath,target.presets[1].project.cards[0].mediaPath);
  assert.deepEqual(await Promise.all(target.presets[1].project.cards.map(c=>fs.readFile(c.mediaPath))),originals);
  assert.equal(target.presets[1].project.cards[1].mediaOffset,0.75);
});

test('v2 deduplicates file copies and repeated blocks, retaining distinct identities and group assignments', async t=>{
  const {state,transfer,video,file,dest}=await fixture(t);
  const old=file+'.v1', copy=video+'-copy.mp4';
  const block=crypto.randomBytes(1024*1024);
  const content=Buffer.concat([block,Buffer.alloc(block.length,4),block,Buffer.from('末尾')]);
  await fs.writeFile(video,content);
  await fs.copyFile(video,copy);
  Lib.savePlacement(state,{...state.assets[0],id:null,name:'別の動画',mediaPath:copy,mediaType:'video'});
  const group=Groups.add(state,'video','別フォルダ');
  Groups.assign(state,'video',[copy],group.id);
  const legacy=await transfer.pack(state,'all',old,{legacy:true});
  const progress=[];
  const result=await transfer.pack(state,'all',file,{progress:n=>progress.push(n)});
  assert.ok(progress.at(-1)===100 && progress.every((n,i)=>i===0 || n>progress[i-1]));
  assert.equal(result.bytes,(await fs.stat(file)).size);
  assert.equal(result.originalBytes,(await fs.stat(old)).size);
  assert.ok(result.bytes < legacy.bytes/4);
  assert.equal(result.deduplicatedBytes,content.length+block.length);
  for(const [input,signature] of [[file,'NOLAB2'],[old,'NOLAB1']]){
    assert.equal((await fs.readFile(input)).subarray(0,6).toString(),signature);
    const target=Lib.create();
    await transfer.unpack(input,dest,fn=>fn(target));
    const first=target.presets[0].project.cards[4].mediaPath,second=target.assets[1].mediaPath;
    assert.notEqual(first,second);
    assert.notEqual(Groups.groupFor(target,'video',first),Groups.groupFor(target,'video',second));
    for(const output of [first,second])assert.deepEqual(await fs.readFile(output),content);
  }
});

test('v2 validates the compressed index, block references, decoded lengths, signatures and content before committing', async t=>{
  const z=require('node:zlib');
  const {transfer,state,file,dest,video}=await fixture(t);
  const block=Buffer.alloc(1024*1024,7);
  await fs.writeFile(video,Buffer.concat([block,block,block,Buffer.from('tail')]));
  await transfer.pack(state,'all',file);
  const bytes=await fs.readFile(file);
  const start=bytes.length-36-bytes.readUInt32LE(bytes.length-36);
  const json=z.brotliDecompressSync(bytes.subarray(start,-36));
  const original=JSON.parse(json);
  assert.deepEqual(original.chunks.slice(2,4),[-2,-2]);
  const resign=body=>Buffer.concat([body,crypto.createHash('sha256').update(body).digest()]);
  for (const change of [
    d=>{d.bundle.assets[0].mediaPath='../outside';},d=>{d.files[0].ext='.exe';},
    d=>{d.chunks[1]=-3;}, d=>{d.chunks[2]=-3;}, d=>{d.chunks[3]=-3;},
    d=>{d.chunks[4]=-2;},d=>{d.chunks[1]=2**32;},d=>{d.chunks[2]=1.5;},
    d=>{d.files[1].size=Number.MAX_SAFE_INTEGER;},d=>{d.files[1].size-=1;},
    d=>{d.chunks.pop();},d=>{d.chunks[0]=0;d.chunks[1]=0;},
    d=>{d.mediaHash='0'.repeat(64);},d=>{d.bundle.constructor={};}
  ]) {
    const data=JSON.parse(json);
    change(data);
    const index=z.brotliCompressSync(Buffer.from(JSON.stringify(data)));
    const length=Buffer.alloc(4);length.writeUInt32LE(index.length);
    const body=Buffer.concat([bytes.subarray(0,start),index,length]);
    await fs.writeFile(file,resign(body));
    await assert.rejects(transfer.unpack(file,dest,assert.fail),/共有ファイル|対象外/);
    assert.deepEqual(await fs.readdir(dest).catch(()=>[]),[]);
  }
  for (const i of [0,8,start-1,start+1,bytes.length-1]){
    const corrupt=Buffer.from(bytes);
    corrupt[i]^=1;
    await fs.writeFile(file,corrupt);
    await assert.rejects(transfer.unpack(file,dest,assert.fail));
  }
  assert.deepEqual(await fs.readdir(dest).catch(()=>[]),[]);
});

test('bounded expansion, cancellation and failed saves leave no files or imports',async t=>{
  const {state,transfer,video,dest,file}=await fixture(t);
  const z=require('node:zlib');
  await fs.writeFile(video,Buffer.alloc(1024*1024,22));
  await transfer.pack(state,'all',file);
  const bytes=await fs.readFile(file);
  const start=bytes.length-36-bytes.readUInt32LE(bytes.length-36);
  const data=JSON.parse(z.brotliDecompressSync(bytes.subarray(start,-36)));
  data.files[1].size=600*1024*1024;
  data.chunks.push(...Array(599).fill(-2));
  const index=z.brotliCompressSync(Buffer.from(JSON.stringify(data)));
  const length=Buffer.alloc(4);length.writeUInt32LE(index.length);
  const body=Buffer.concat([bytes.subarray(0,start),index,length]);
  await fs.writeFile(file,Buffer.concat([body,crypto.createHash('sha256').update(body).digest()]));
  let requested;
  await assert.rejects(transfer.unpack(file,dest,assert.fail,{confirmExpansion:n=>{requested=n;return false;}}),/中止/);
  assert.equal(requested,data.files[0].size+data.files[1].size);
  await assert.rejects(fs.stat(dest),{code:'ENOENT'});
  const c=new AbortController();c.abort();
  await assert.rejects(transfer.describe(state,'all',{signal:c.signal}),/中止/);
  await assert.rejects(transfer.unpack(file,dest,assert.fail,{signal:c.signal}),/中止/);
});

test('settings-only transfers discard embedded previews and match renamed originals on the receiving PC',async t=>{
  const {state,window,file,source,image,video,dest,group}=await fixture(t);
  const target=Lib.create(), bridge=window.CardBridge;
  Model.setQuadCount(state.presets[0].project,5);
  state.presets[0].thumbnail='data:image/png;base64,'+(await fs.readFile(image)).toString('base64');
  const before=Lib.clone(state);
  window.CardLibraryPanel={getState:()=>state};
  const summary=await bridge.transferLibrary({groupIds:[group.id]},{references:true});
  assert.deepEqual(state,before);
  assert.equal(summary.references,true);
  assert.equal(summary.files,2);
  assert.ok(summary.bytes<4096);
  const bytes=await fs.readFile(file);
  assert.equal(bytes.readUInt32LE(bytes.length-36),bytes.length-44);
  const index=require('node:zlib').brotliDecompressSync(bytes.subarray(8,-36));
  assert.ok(!index.includes(Buffer.from(source)));
  assert.ok(!index.includes(Buffer.from('base64,')));
  const data=JSON.parse(index);
  assert.deepEqual(data.files.map(f=>f.name),['素材.PNG','紹介.mp4']);
  assert.deepEqual(data.links,await Promise.all([image,video].map(async original=>
    crypto.createHash('sha256').update(await fs.readFile(original)).digest('hex'))));
  await fs.mkdir(dest);
  const renamed=path.join(dest,'別名.png'), local=path.join(dest,'2026.MP4');
  await fs.copyFile(image,renamed);
  await fs.copyFile(video,local);
  await fs.rm(source,{recursive:true});
  Media.register(target,[{type:'image',path:renamed,name:'参考画像'}]);
  window.CardLibraryPanel={getState:()=>target,commit:fn=>fn(target)};
  const progress=[];
  const result=await bridge.transferLibrary(null,{
    progress:(n,stage)=>progress.push([n,stage]),
    pickMissing:async(count,names)=>{
      assert.equal(count,1);
      assert.deepEqual(names,['紹介.mp4']);
      return [local];
    }
  });
  assert.equal(result.references,true);
  assert.equal(result.folder,undefined);
  assert.equal(progress[0][1],'matching');
  assert.equal(progress.at(-1)[0],100);
  assert.ok(progress.every(([n],i)=>!i || n>progress[i-1][0]));
  assert.deepEqual(target.presets[0].project.cards.map(c=>c.mediaPath),[renamed,'','','',local]);
  assert.equal(target.presets[0].project.cards[4].mediaOffset,2.7);
  assert.equal(target.presets[0].thumbnail,null);
  assert.deepEqual((await fs.readdir(dest)).sort(),['2026.MP4','別名.png']);
  await bridge.transferLibrary(null,{pickMissing:assert.fail});
  assert.deepEqual(target.presets.map(p=>p.name),['紹介','紹介 (2)']);
});

test('settings-only matches across folders are atomic, compare bytes and never trust names or unverified requests',async t=>{
  const {state,transfer,file,source,image,video,dest,group}=await fixture(t);
  Model.setQuadCount(state.presets[0].project,5);
  const scope={groupIds:[group.id]};
  await assert.rejects(transfer.pack(state,'all',file,{references:true}),/グループ/);
  await assert.rejects(transfer.pack(state,scope,file,{references:true,legacy:true}),/グループ/);
  await transfer.pack(state,scope,file,{references:true});
  const copy=path.join(path.dirname(source),'素材.PNG'), unchanged=await fs.readFile(image);
  const wrong=Buffer.from(unchanged);
  wrong[wrong.length-1]^=1;
  await fs.writeFile(copy,wrong);
  const candidates=()=>[copy,copy,path.join(source,'missing.png'),video,'relative.png',source];
  await assert.rejects(transfer.unpack(file,dest,assert.fail,{candidates}),/一致しないものが1点/);
  await assert.rejects(transfer.unpack(file,dest,assert.fail,{candidates,pickMissing:()=>[copy]}),/一致しないものが1点/);
  await assert.rejects(transfer.unpack(file,dest,assert.fail,{pickMissing:count=>count===2?[image]:null}),/中止/);
  const cancel=new AbortController();
  await assert.rejects(transfer.unpack(file,dest,assert.fail,{
    candidates,signal:cancel.signal,progress:n=>{if(n>0)cancel.abort();},pickMissing:assert.fail
  }),/中止/);
  const target=Lib.create(), requests=[];
  await transfer.unpack(file,dest,fn=>fn(target),{pickMissing:(count,names)=>{
    requests.push([count,names]);
    return count===2?[image]:[video];
  }});
  assert.deepEqual(requests,[[2,['素材.PNG','紹介.mp4']],[1,['紹介.mp4']]]);
  assert.equal(target.presets.length,1);
  const bytes=await fs.readFile(file);
  bytes[bytes.length-1]^=32;
  await fs.writeFile(file,bytes);
  await assert.rejects(transfer.unpack(file,dest,assert.fail,{candidates:assert.fail,pickMissing:assert.fail}),/共有ファイル/);
  await assert.rejects(fs.stat(dest),{code:'ENOENT'});
});

test('settings-only files match duplicate copies once and never require media for text-only effects',async t=>{
  const {state,transfer,file,image,dest,group}=await fixture(t);
  const other=image+'.png';
  await fs.copyFile(image,other);
  Object.assign(state.presets[0].project.cards[1],{mediaPath:other,mediaType:'image'});
  await transfer.pack(state,{groupIds:[group.id]},file,{references:true});
  const target=Lib.create();
  await fs.unlink(other);
  await transfer.unpack(file,dest,fn=>fn(target),{candidates:()=>[image],pickMissing:assert.fail});
  assert.deepEqual(target.presets[0].project.cards.slice(0,2).map(c=>c.mediaPath),[image,image]);
  Lib.savePreset(state,{groupId:'main',name:'進行',project:Model.createProject('pips')});
  const exported=await transfer.pack(state,{groupIds:['main']},file+'.text',{references:true});
  assert.equal(exported.files,0);
  await transfer.unpack(file+'.text',dest,fn=>fn(target),{candidates:assert.fail,pickMissing:assert.fail});
  assert.equal(target.presets[1].name,'進行');
  await assert.rejects(fs.stat(dest),{code:'ENOENT'});
});

test('lossless sharing detects a source changing during creation and removes incomplete output',async t=>{
  const {state,transfer,video,file,group}=await fixture(t);
  Model.setQuadCount(state.presets[0].project,5);
  for (const options of [{},{references:true},{legacy:true}]) {
    let changed=false;
    await assert.rejects(transfer.pack(state,{groupIds:[group.id]},file,{...options,progress:n=>{
      if (n>0 && n<100 && !changed) {
        changed=true;
        require('node:fs').appendFileSync(video,'changed');
      }
    }}),/素材が変更/);
    assert.ok(changed);
    await assert.rejects(fs.stat(file),{code:'ENOENT'});
  }
});

test('all data supports media and placements even without saved effects',async t=>{
  const {state,transfer,image,file,dest}=await fixture(t);
  state.presets=[];
  const original=await fs.readFile(image), target=Lib.create();
  const summary=await transfer.pack(state,'all',file);
  assert.equal(summary.files,1);
  assert.equal(summary.presets,0);
  await fs.unlink(image);
  await transfer.unpack(file,dest,fn=>fn(target));
  assert.deepEqual(await fs.readFile(target.assets[0].mediaPath),original);
  assert.equal(target.assets[0].mediaScale,134);
  const group=target.mediaGroups.image.groups.find(g=>g.name==='立ち絵');
  assert.equal(Groups.groupFor(target,'image',target.assets[0].mediaPath),group.id);
});

test('impact opener preset shares only active media and preserves the complete editable script',async t=>{
  const {transfer,file,dest,image,video}=await fixture(t),state=Lib.create(),target=Lib.create();
  const scene=require('../js/impact'),p=Model.createProject('impact');
  Object.assign(p.cards[0],{mediaPath:video,mediaType:'video'});
  Object.assign(p.cards[4],{mediaPath:image,mediaType:'image',mediaScale:150,mediaX:30,mediaY:-20});
  p.impact.columns='縦書き\nの例';p.impact.titleFont='メイリオ';
  Model.applyMotionOrder(p,[3,0,1,2]);
  scene.hold(p,2);scene.choose(p,'board');
  const preset=Lib.savePreset(state,{name:'4分割の図解',groupId:'main',project:p});
  const scope='preset:'+preset.id;
  await assert.rejects(transfer.pack(state,scope,file,{legacy:true}),/v0.47/);
  await fs.unlink(video);
  const info=await transfer.pack(state,scope,file);
  assert.equal(info.files,1);
  await transfer.unpack(file,dest,apply=>apply(target));
  const imported=target.presets[0].project;
  assert.deepEqual(imported.impact,p.impact);
  assert.equal(imported.cards[0].mediaPath,'');
  assert.deepEqual(await fs.readFile(imported.cards[4].mediaPath),await fs.readFile(image));
  assert.deepEqual(Model.validate(imported),[]);
  assert.equal(p.cards[0].mediaPath,video);
});

test('date titles share independent fonts and image placement, and transparent titles need no files',async t=>{
  const {transfer,file,dest,image}=await fixture(t),state=Lib.create(),target=Lib.create();
  const p=Model.createProject('time');
  Object.assign(p.time,{upper:'今夜の予定',lower:'PM8:30',upperFont:'游明朝',lowerFont:'Georgia',scale:95});
  const clear=Lib.savePreset(state,{name:'透過',groupId:'main',project:p});
  Object.assign(p.cards[0],{mediaPath:image,mediaType:'image',mediaScale:125,mediaX:36,mediaY:-22});
  Lib.savePreset(state,{name:'背景付き',groupId:'main',project:p});
  await assert.rejects(transfer.pack(state,'all',file,{legacy:true}),/v0.49/);
  assert.equal((await transfer.pack(state,'preset:'+clear.id,file+'.clear.nolab')).files,0);
  assert.equal((await transfer.pack(state,'group:main',file)).files,1);
  await transfer.unpack(file,dest,apply=>apply(target));
  assert.equal(target.presets[0].project.cards[0].mediaPath,'');
  const restored=target.presets[1].project,background=restored.cards[0];
  assert.deepEqual(restored.time,p.time);
  assert.deepEqual([background.mediaScale,background.mediaX,background.mediaY],[125,36,-22]);
  assert.deepEqual(await fs.readFile(background.mediaPath),await fs.readFile(image));
  assert.deepEqual(Model.validate(restored),[]);
});

test('edited impact titles carry the selected family and never copy private font files into a share',async t=>{
  const {transfer,file,dest}=await fixture(t),state=Lib.create(),target=Lib.create();
  const p=Model.createProject('impact');
  require('../js/impact').choose(p,'title');
  p.impact.upper='配信の準備';p.impact.lower='できました！';
  Lib.savePreset(state,{name:'配信の準備',groupId:'main',project:p});
  assert.equal((await transfer.pack(state,'all',file)).files,0);
  assert.ok((await fs.stat(file)).size<32000);
  await transfer.unpack(file,dest,apply=>apply(target));
  assert.deepEqual(target.presets[0].project.impact,p.impact);
  assert.equal(target.presets[0].project.impact.titleFont,'851チカラヅヨク-かなA');
});

test('group transfer keeps both score layouts and one lossless copy of a reused movie',async t=>{
  const {transfer,file,dest,video}=await fixture(t),state=Lib.create(),target=Lib.create();
  const p=Model.createProject('score');
  Object.assign(p.cards[0],{mediaPath:video,mediaType:'video',mediaOffset:1.37,mediaScale:125,mediaX:-5,mediaY:7});
  Object.assign(p.score,{rows:[{label:'試合数',value:'12戦'}],delimiter:'',message:'今日の記録\n更新しました',width:970,shift:-34,fit:'contain'});
  const group=Lib.addGroup(state,'大会');
  Lib.savePreset(state,{name:'試合',groupId:group.id,project:p});
  p.score.mode='text';p.score.font='游明朝';p.score.align='center';
  Lib.savePreset(state,{name:'まとめ',groupId:group.id,project:p});
  await assert.rejects(transfer.pack(state,'all',file,{legacy:true}),/v0.50/);
  const saved=await transfer.pack(state,'group:'+group.id,file);
  assert.equal(saved.files,1);
  await transfer.unpack(file,dest,apply=>apply(target));
  assert.equal(target.presets.length,2);
  for(const [i,preset] of target.presets.entries()){
    const project=preset.project,card=project.cards[0];
    assert.deepEqual(Model.validate(project),[]);
    assert.deepEqual(project.score,state.presets[i].project.score);
    assert.deepEqual([card.mediaOffset,card.mediaScale,card.mediaX,card.mediaY],[1.37,125,-5,7]);
    assert.notEqual(card.mediaPath,video);
    assert.deepEqual(await fs.readFile(card.mediaPath),await fs.readFile(video));
    assert.equal(card.mediaPath,target.presets[0].project.cards[0].mediaPath);
  }
});
