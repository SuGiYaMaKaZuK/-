'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const title=require('../js/time-title');
const numerals=require('../js/time-numerals');
const model=require('../js/model');
const library=require('../js/library');
const batch=require('../js/media-batch');
const stream=require('../js/scene-export')(title,title);
const {buildArgs}=require('../js/render');
const project=()=>library.baseProject('time');

test('date titles open on a transparent 69-frame 60p canvas with one optional background',()=>{
  const p=project();
  assert.deepEqual([p.width,p.height,p.fps,p.duration,p.backgroundMode],[1920,1080,60,1.15,'transparent']);
  assert.deepEqual([p.time.upper,p.time.lower],['12月1日','AM9:00']);
  assert.deepEqual(model.validate(p),[]);
  assert.equal(p.cards.length,1);
  assert.equal(batch.capacity(p),1);
  assert.deepEqual(batch.labels(p),['背景']);
  assert.equal(model.createProject('cards').time,undefined);
  assert.equal(library.baseProject('impact').time,undefined);
  const args=buildArgs(p,path.resolve('日時.mov'));
  for(const flag of ['rawvideo','rgba','prores_ks','yuva444p10le','bt709','-an'])assert.ok(args.includes(flag),flag);
  assert.equal(args[args.indexOf('-alpha_bits')+1],'16');
});

test('the center bar leads both captions, which settle at 11/60 regardless of the hold length',()=>{
  const p=project();
  for(let f=0;f<69;f++) {
    const {bar,text}=title.phase(p,f/60);
    assert.ok(Math.abs(bar-Math.min(1,f/5))<1e-8);
    assert.ok(Math.abs(text-Math.min(1,Math.max(0,(f-7)/4)))<1e-8);
  }
  assert.equal(title.phase(p,title.peek(p)).text,1);
  for(const fps of [24,25,30,60,90,120])for(const speed of [50,100,200]) {
    p.fps=fps;p.duration=12;p.time.speed=speed;
    const last=Math.ceil(11*fps/60*100/speed-1e-8);
    assert.equal(title.phase(p,last/fps).text,1);
    assert.ok(title.phase(p,(last-1)/fps).text<1);
    assert.equal(title.phase(p,11/60*100/speed).text,1);
    assert.equal(title.phase(p,p.duration).text,1);
    assert.equal(title.phase(p,title.peek(p)).text,1);
  }
});

test('the hold optimizer never collapses moving pictures, even after the title settles',()=>{
  const p=project();
  const plan=stream.framePlan(p,[]);
  const source=n=>plan.draw[plan.timeline[n]];
  assert.equal(plan.timeline.length,69);
  assert.deepEqual(Array.from({length:13},(_,n)=>source(n)),[0,1,2,3,4,5,5,5,8,9,10,11,11]);
  assert.equal(source(68),11);
  assert.ok(plan.draw.length<22);
  Object.assign(p.cards[0],{mediaPath:'背景.png',mediaType:'image'});
  assert.deepEqual(stream.framePlan(p,[{singleImage:true}]),plan);
  assert.equal(stream.framePlan(p,[{singleImage:false}]),null);
  p.cards[0].mediaType='video';
  assert.equal(stream.framePlan(p,[{singleImage:true}]),null);
});

test('clock numerals scale as vector outlines and normal text keeps the native shaping path',()=>{
  const sizes=['12月1日','AM9:00'].map(t=>numerals.measure(t));
  assert.equal(sizes[0].height,171);
  assert.equal(sizes[1].height,146);
  assert.ok(sizes[0].width>500 && sizes[0].width<555);
  assert.ok(sizes[1].width>555 && sizes[1].width<610);
  assert.equal(numerals.measure('試合開始'),null);
  const calls=[],c={};
  for(const [method,n] of Object.entries({save:0,restore:0,translate:2,beginPath:0,moveTo:2,lineTo:2,
    quadraticCurveTo:4,bezierCurveTo:6,closePath:0,stroke:0,fill:1})) {
    c[method]=(...args)=>{
      assert.equal(args.length,n);
      if(method==='fill')assert.equal(args[0],'evenodd');
      else assert.ok(args.every(Number.isFinite));
      calls.push(method);
    };
  }
  const sample='0123456789年月日AMP:./-';
  const row=numerals.measure(sample);
  row.paint(c,true);row.paint(c,false);
  assert.equal(calls.filter(v=>v==='stroke').length,1);
  assert.equal(calls.filter(v=>v==='fill').length,1);
  assert.equal(calls.filter(v=>v==='translate').length,2*sample.length);
  assert.equal(calls.filter(v=>v==='save').length,calls.filter(v=>v==='restore').length);
});

test('one background fills the output without stretching and follows horizontal or portrait resizing',()=>{
  const p=project(),plan=batch.plan(p,1);
  const q=batch.stage(plan,[{name:'背景',path:'背景.png',type:'image'}],[0]).project;
  assert.equal(p.cards[0].mediaPath,'');
  assert.equal(q.cards[0].mediaPath,'背景.png');
  assert.deepEqual(title.mediaRect(q,0,1920,1920),{x:0,y:-420,width:1920,height:1920,zoom:1});
  const c=q.cards[0];
  c.mediaScale=125;c.mediaX=120;c.mediaY=-90;
  const rect=title.mediaRect(q,0,3840,3840);
  const view=stream.viewport(q,0,{width:3840,height:3840});
  assert.ok(view.crop.y>0 && view.size.width<3840);
  assert.equal(view.rect.x,rect.x+view.crop.x*rect.zoom);
  assert.equal(view.rect.y,rect.y+view.crop.y*rect.zoom);
  const placement=library.placementFrom(q,c.id);
  assert.deepEqual([placement.frameWidth,placement.frameHeight],[1920,1080]);
  title.resize(q,3840,2160);
  assert.deepEqual([c.mediaX,c.mediaY],[240,-180]);
  title.resize(q,2160,3840);
  assert.deepEqual([c.mediaX,c.mediaY],[135,-320]);
  assert.deepEqual(model.validate(q),[]);
  c.mediaX=2*q.width;
  assert.equal(stream.viewport(q,0,{width:1920,height:3840}),null);
  title.resize(q,3840,3840);
  assert.ok(model.validate(q).length);
});

test('typed lines, intentional blanks, independent fonts and style survive library and JSON reloads',()=>{
  const p=project(),state=library.create();
  Object.assign(p.time,{upper:'配信はじまるよ！',lower:'',lowerFont:'游ゴシック',upperFont:'Yu Mincho',
    upperSize:110,lowerSize:60,upperColor:'#ff0099',lineColor:'#bbaacc',shadow:false,gap:4,thickness:8});
  library.savePreset(state,{groupId:'main',name:'配信',project:p});
  const restored=library.validate(JSON.parse(JSON.stringify(state))).presets[0].project;
  assert.deepEqual(restored.time,p.time);
  assert.equal(model.upgrade(restored).time.lower,'');
  p.time.lower='別の文字';
  assert.equal(restored.time.lower,'');
});

test('bad colors, sizes, speeds, font names and multiline data are rejected before rendering',()=>{
  for(const bad of [{upper:'bad\ntext'},{lower:'あ'.repeat(81)},{lowerFont:'x\0x'},{upperFont:7},
    {upperColor:'rgb(1,2,3)'},{lineColor:'red'},{speed:0},{speed:201},{scale:1e8},{gap:-1},{shadow:'on'},{pattern:'no'},
    {thickness:0},{lowerSize:500},{upperSize:NaN}]) {
    const p=project();Object.assign(p.time,bad);
    assert.ok(model.validate(p).length,JSON.stringify(bad));
    assert.throws(()=>buildArgs(p,path.resolve('無効.mov')));
  }
});
