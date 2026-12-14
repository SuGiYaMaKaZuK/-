'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Model=require('../js/model'),Lib=require('../js/library'),Studio=Model.studio;
const Batch=require('../js/media-batch'),Scenes=require('../js/studio-scenes');
const {createProject:make}=Model;
test('ten independent templates use the same defaults in the library and in the editor',()=>{
  assert.equal(new Set(Studio.modes).size,10);
  assert.equal(Studio.has('__proto__'),false);
  const state=Lib.create();
  for(const mode of Studio.modes){
    const p=Lib.baseProject(mode),spec=Studio.tools[mode];
    assert.equal(p.mode,mode);
    assert.deepEqual(Model.validate(p),[]);
    assert.equal(Model.activeCards(p).length,Batch.labels(p).length);
    assert.equal(p.duration,spec.duration);
    assert.equal(p.fps,spec.fps || 30);
    assert.ok(Studio.sampleTime(p)>0 && Studio.sampleTime(p)<p.duration);
    assert.equal(p[mode].font,'');
    p[mode].font='游ゴシック';p[mode].ink='#010203';p[mode].accent='#ffce29';
    const saved=Lib.savePreset(state,{groupId:'main',name:spec.name,project:p});
    assert.deepEqual(Model.validate(saved.project),[]);
    assert.deepEqual(saved.project[mode],p[mode]);
    assert.equal(make(mode)[mode].font,'');
  }
  assert.deepEqual(Lib.validate(JSON.parse(JSON.stringify(state))),state);
  assert.deepEqual([make('shorts').width,make('shorts').height],[1080,1920]);
});
test('schema refuses missing fields, invalid numeric values, line breaks in a font name, and foreign enum keys',()=>{
  for(const mode of Studio.modes)for(const spec of Studio.tools[mode].fields){
    const p=make(mode);
    delete p[mode][spec.key];assert.ok(Model.validate(p).length);
    const bad=spec.choices?'toString':spec.type==='number'?spec.max+1:spec.type==='font'?'游ゴシック\nMeiryo':spec.type==='color'?'red':'\0';
    p[mode][spec.key]=bad;
    assert.ok(Model.validate(p).length,mode+' '+spec.key);
  }
  const r=make('ranking');r.ranking.count=4.2;assert.ok(Model.validate(r).length);
  r.ranking.count=2;r.ranking.motionOrder=[1,1];assert.ok(Model.validate(r).length);
  const w=make('compare');w.cards.length=1;assert.ok(Model.validate(w).length);
  const s=make('stinger');s.fps=1;assert.ok(Model.validate(s).length);
});
test('script weights, blank lines, cache invalidation, and lossless SRT text round-trip',()=>{
  const p=make('captions'),s=p.captions;p.duration=9;s.script='あいうえ\n\n長い行を１２３４';
  let items=Studio.cues(p);
  assert.equal(items.length,2);assert.equal(items[0].to,3);
  assert.equal(items,Studio.cues(p));assert.equal(items[1].to,9);
  s.timing='equal';items=Studio.cues(p);assert.equal(items[0].to,4.5);
  assert.equal(Studio.cueAt(items,-1),-1);assert.equal(Studio.cueAt(items,4.5),1);
  assert.equal(Studio.cueAt(items,9),-1);
  p.duration=12;assert.equal(Studio.cues(p)[0].to,6);
  assert.deepEqual(Studio.readSrt(Studio.srt(p)),Studio.cues(p));
  assert.equal(Studio.timestamp(59.9998),'00:01:00,000');
});
test('SRT keeps gaps and manual line breaks, accepts BOM, strips style tags and rejects impossible blocks',()=>{
  const p=make('captions'),s=p.captions;
  s.timing='srt';s.script='\ufeff1\r\n00:00:00,125 --> 00:00:01,000\r\n<b>青空</b>\r\nです\r\n\r\n2\r\n00:00:03.25 --> 00:00:04,055\r\n次へ\r\n';
  assert.deepEqual(Model.validate(p),[]);
  const items=Studio.cues(p);
  assert.equal(Studio.cueAt(items,0),-1);assert.equal(Studio.cueAt(items,1.5),-1);
  assert.equal(items[0].text,'青空\nです');assert.equal(items[1].from,3.25);
  assert.deepEqual(Studio.readSrt(Studio.srt(p)),items);
  assert.throws(()=>Studio.readSrt(s.script.replace('03.25','00.25')),/字幕 2/);
  assert.throws(()=>Studio.readSrt(s.script.replace('03.25','60.25')),/字幕 2/);
  assert.throws(()=>Studio.readSrt('0:00:01,0 --> 00:02:01,234\n長すぎます'),/120秒/);
  assert.throws(()=>Studio.readSrt('壊れた原稿'),/字幕 1/);
  s.script='0:00:00.001 --> 0:00:00.002\n短い';
  assert.match(Model.validate(p).join(''),/1フレーム/);
  s.timing='equal';s.script='字幕\n'.repeat(121);
  assert.match(Model.validate(p).join(''),/120行/);
});
test('timer uses actual frame boundaries at 24, 30, 60 fps, with a visible endpoint',()=>{
  const p=make('timer');
  for(const fps of [24,30,60]){
    p.fps=fps;p.duration=62;
    p.timer.format='clock';p.timer.direction='down';
    assert.equal(Studio.clockFrame(p,0).label,'01:02');
    assert.equal(Studio.clockFrame(p,60-1/fps).label,'00:03');
    assert.equal(Studio.clockFrame(p,60).label,'00:02');
    assert.equal(Studio.clockFrame(p,62-1/fps).label,'00:00');
    assert.equal(Studio.clockFrame(p,51).alert,true);
    p.timer.format='tenths';p.timer.direction='up';
    assert.equal(Studio.clockFrame(p,1.5).label,'1.5');
    assert.equal(Studio.clockFrame(p,62-1/fps).label,'62.0');
    assert.equal(Studio.clockFrame(p,61.5).alert,false);
  }
});
test('rank, motion timing and media identity are independent, even after a change of participant count',()=>{
  const p=make('ranking'),s=p.ranking;s.count=5;
  const ids=p.cards.map(c=>c.id);
  s.score0=10;s.score1=0;s.score2=900;s.score3=10;s.score4=33;
  assert.deepEqual(Studio.rankList(s).map(r=>r.i),[2,4,0,3,1]);
  s.sort='asc';assert.deepEqual(Studio.rankList(s).map(r=>r.i),[1,0,3,4,2]);
  s.sort='input';assert.deepEqual(Studio.rankList(s).map(r=>r.i),[0,1,2,3,4]);
  Model.applyMotionOrder(p,[2,3,1,0,4]);
  assert.ok(Studio.start(p,2)<Studio.start(p,0));s.count=2;
  assert.deepEqual(Model.motionOrder(p),[1,0]);assert.equal(Model.activeCards(p).length,2);
  s.count=5;assert.deepEqual(Model.motionOrder(p),[2,3,1,0,4]);assert.deepEqual(p.cards.map(c=>c.id),ids);
});
test('wipe travel modes are clamped; a moving wipe, a live timer and an outgoing fade cannot use a hold',()=>{
  const p=make('compare');
  assert.deepEqual([0,2,4].map(t=>Studio.compareFraction(p,t)),[0,.5,1]);
  assert.equal(Scenes.stillState(p,1),-1);
  p.compare.travel='return';assert.deepEqual([0,2,4].map(t=>Studio.compareFraction(p,t)),[0,1,0]);
  p.compare.travel='fixed';p.compare.split=23;
  assert.equal(Studio.compareFraction(p,0),.23);assert.equal(Scenes.stillState(p,1),0);
  assert.equal(Scenes.stillState(make('timer'),1),-1);
  const lower=make('nameplate');assert.equal(Scenes.stillState(lower,2),0);assert.equal(Scenes.stillState(lower,3.98),-1);
});
test('decode covers requested visible pixels, including zoom, media scale and portrait foreground',()=>{
  const p=make('loupe');p.loupe.zoom=2;
  assert.equal(Studio.sourceScale(p,{width:3840,height:2160},0),1);
  p.width=960;p.height=540;
  assert.equal(Studio.sourceScale(p,{width:3840,height:2160},0),.5);
  p.cards[0].mediaScale=220;
  assert.equal(Studio.sourceScale(p,{width:3840,height:2160},0),1);
  const q=make('shorts');const source={width:1920,height:1080};
  assert.ok(Studio.sourceScale(q,source,0)>=1080/1920);
  q.shorts.fit='cover';assert.ok(Studio.sourceScale(q,source,0)>=1920*.42/1080);
});

test('comparison uses before/after order even when both inputs start together',()=>{
  const p=make('compare'),plan=Batch.plan(p,2,1);
  assert.deepEqual(Batch.targets(plan,'motion'),[0,1]);
  const plan5=Batch.plan(make('ranking'),5,0);
  assert.equal(Model.activeCards(plan5.project).length,5);
  assert.deepEqual(Batch.targets(plan5,'motion'),[0,1,2,3,4]);
});
