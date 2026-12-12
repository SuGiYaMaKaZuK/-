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
    CardLibrary:Lib, CardModel:Model, CardMediaGroups:Groups,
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
    const target = Lib.create(), out=file+scope;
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
  await transfer.pack(state,'all',file);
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
