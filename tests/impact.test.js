'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const scene=require('../js/impact');
const model=require('../js/model');
const library=require('../js/library');
const batch=require('../js/media-batch');
const output=require('../js/impact-export');
const {buildArgs}=require('../js/render');
const project=()=>library.baseProject('impact');
const copy=p=>JSON.parse(JSON.stringify(p));
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,actual+' != '+expected);

test('the opener has six editable scenes, five optional sources and a 1149-frame 60p clock',()=>{
  const p=project();
  assert.deepEqual([p.width,p.height,p.fps,p.duration],[1920,1080,60,19.15]);
  assert.deepEqual(model.validate(p),[]);
  assert.deepEqual(model.activeCards(p),p.cards);
  assert.deepEqual(batch.labels(p),['タイトル背景','左上','右上','左下','右下']);
  assert.equal(model.createProject('cards').impact,undefined);
  assert.equal(model.setMode(model.createProject('cards'),'impact').duration,19.15);
  assert.deepEqual(scene.scenes.map(s=>s.start),[0,196,413,788,887,1034]);
  for(let n=0;n<1149;n++){
    assert.equal(scene.at(p,n/60).index,n);
    close(scene.time(p,n),n/60);
  }
  assert.equal(scene.at(p,p.duration).index,1148);
  const args=buildArgs(p,path.resolve('冒頭.mov'));
  for(const flag of ['pipe:0','prores_ks','bt709','yuva444p10le','-an'])assert.ok(args.includes(flag));
  p.impact.upper='新しいタイトル';
  p.impact.lengths[1]+=2;
  assert.notEqual(project().impact.upper,p.impact.upper);
  assert.equal(project().impact.lengths[1],217);
});

test('solo edits retain every other scene and all media when rejoining',()=>{
  const p=project();
  p.cards[0].mediaPath='intro.mp4';p.cards[0].mediaType='video';
  p.cards[3].mediaPath='一覧.png';p.cards[3].mediaType='image';
  p.impact.endFont='游ゴシック';
  for(const s of scene.scenes){
    scene.choose(p,s.id);
    assert.equal(scene.at(p,0).index,s.start);
    assert.equal(scene.at(p,p.duration).index,s.end-1);
    assert.equal(scene.at(p,scene.peek(p)).index,s.peek);
    close(p.duration,(s.end-s.start)/60);
    const expected=s.id==='title'?[0]:s.id==='board'?[1,2,3,4]:[];
    assert.deepEqual(model.activeCards(p),expected.map(i=>p.cards[i]));
    assert.equal(batch.capacity(p),expected.length);
    assert.deepEqual(model.validate(p),[]);
    scene.duration(p,+p.duration.toFixed(4));
    assert.equal(scene.at(p,0).id,s.id);
    close(p.duration,(s.end-s.start)/60);
  }
  scene.choose(p,'ask');
  scene.duration(p,4);
  assert.equal(scene.time(p,660),null);
  scene.choose(p,'all');
  assert.deepEqual(p.impact.lengths,[196,240,375,99,147,115]);
  close(scene.time(p,413),436/60);
  close(p.duration,1172/60);
  assert.equal(p.cards[0].mediaPath,'intro.mp4');
  assert.equal(p.cards[3].mediaPath,'一覧.png');
  assert.deepEqual(model.upgrade(copy(p)),p);
});

test('a final still extends only the last frame, and timing edits remain exact and bounded',()=>{
  const p=project();
  scene.hold(p,1.5);
  assert.equal(p.duration,20.65);
  assert.equal(p.impact.tailHold,90);
  for(let n=0;n<1239;n++)assert.equal(scene.at(p,n/60).index,Math.min(n,1148));
  scene.choose(p,'end');close(p.duration,205/60);close(scene.time(p,1142),108/60);
  scene.hold(p,0);close(p.duration,115/60);
  scene.choose(p,'all');
  for(const seconds of [3,23.48,5.1444,120,76.5,0,19.15,1e5]){
    scene.duration(p,seconds);
    close(p.duration,Math.min(120,Math.max(3,Math.round(seconds*60)/60)));
    assert.deepEqual(model.validate(p),[]);
    for(const s of scene.scenes)assert.equal(scene.at(p,scene.time(p,s.start)).id,s.id);
  }
  scene.duration(p,200,'end');scene.hold(p,1e4);
  assert.deepEqual(model.validate(p),[]);
  close(p.duration,120);
});

test('the four panels follow the requested order, including batch input and the first output sample',()=>{
  const p=project(),order=[3,1,0,2];
  model.applyMotionOrder(p,order);
  assert.deepEqual(model.motionOrder(p),order);
  const slots=order.map(i=>i+1);
  assert.deepEqual(slots.map(i=>scene.entry(p,i)),[503,549,608,640]);
  assert.deepEqual(batch.targets(batch.plan(p,5),'motion'),[0,4,2,1,3]);
  assert.equal(scene.hit(p,10,{x:1300,y:765}),4);
  assert.equal(scene.hit(p,8,{x:1300,y:765}),-1);
  assert.equal(scene.hit(p,8,{x:1300,y:765},true),4);
  assert.equal(scene.hit(p,6,{x:1300,y:765},true),-1);
  scene.choose(p,'board');p.fps=30;
  close(scene.mediaWindow(p,4).from,1.5);
  close(scene.mediaWindow(p,1).from,98/30);
  assert.equal(scene.mediaWindow(p,0),null);
  assert.equal(scene.hit(p,4.5,{x:630,y:290}),1);
  const plan=batch.plan(p,4);
  assert.deepEqual(plan.labels,scene.labels.slice(1));
  assert.deepEqual(batch.targets(plan,'motion'),order);
  const files=order.map(i=>({path:i+'.png',type:'image'}));
  const staged=batch.stage(plan,files,order);
  assert.deepEqual(staged.slots,slots);
  assert.deepEqual(staged.project.cards.map(c=>c.mediaPath),['','0.png','1.png','2.png','3.png']);
  assert.equal(p.cards[4].mediaPath,'');
  const c=p.cards[4];c.mediaX=23;c.mediaY=-85;
  const area=scene.artSize(p,4);
  scene.resize(p,3840,2160);
  assert.deepEqual([c.mediaX,c.mediaY],[46,-170]);
  close(scene.artSize(p,4).width,2*area.width);
  assert.equal(scene.hit(p,4.5,{x:1260,y:580}),1);
});

test('only genuine holds are shared, including when stills and moving clips are mixed',()=>{
  const p=project();
  const plan=output.framePlan(p,[]);
  assert.equal(plan.timeline.length,1149);
  assert.ok(plan.draw.length<650);
  const source=(plan,n)=>plan.draw[plan.timeline[n]];
  for(const n of [10,123,279,426,550,675,904,1047,1142])assert.equal(source(plan,n),n);
  for(const [i,n] of [[261,208],[494,433],[548,511],[674,671],[772,676],[879,788],[1134,1048],[1148,1142]])
    assert.equal(source(plan,i),n);
  scene.choose(p,'board');
  Object.assign(p.cards[2],{mediaPath:'video.mp4',mediaType:'video'});
  const mixed=output.framePlan(p,[null,{singleImage:false}]);
  assert.ok(mixed);
  for(let i=549-413;i<375;i++)assert.equal(source(mixed,i),i);
  assert.equal(source(mixed,490-413),433-413);
  p.cards[2].mediaType='image';
  assert.equal(source(output.framePlan(p,[null,{singleImage:true}]),774-413),676-413);
  assert.equal(scene.stillState(p,scene.time(p,774),[4]),-1);
  assert.equal(scene.stillState(p,scene.time(p,438),[4]),425);
});

test('malformed times, colors, font names, and order are rejected before drawing',()=>{
  for(const patch of [
    {part:'missing'},{lengths:[60,60]},{lengths:[196,217,375,99,147,0]},
    {lengths:[6850,217,375,99,147,115]},{tailHold:86},{tailHold:-1},{shake:NaN},{burst:'off'},
    {columns:'1\n2\n3\n4\n5\n6\n7'},{heading:'改\n行'},{lower:'x'.repeat(101)},
    {boardColor:'rgb(2,4,5)'},{titleFont:'Bad\0font'},{motionOrder:[0,3,2,0]}]){
    const p=project();Object.assign(p.impact,patch);
    assert.notDeepEqual(model.validate(p),[],JSON.stringify(patch));
  }
  const p=project();p.cards.pop();
  assert.ok(model.validate(p).length);
});

test('the decoder crops off-screen pixels but the visible sample positions stay in register',()=>{
  const p=project();
  const source={width:2160,height:3840};
  p.cards[0].mediaY=43;
  const view=output.viewport(p,0,source);
  assert.ok(view.crop && view.crop.height<1300);
  assert.ok(view.size.height<1300);
  const rect=scene.mediaRect(p,0,source.width,source.height);
  close(view.rect.y,view.crop.y*rect.zoom+rect.y);
  close(view.rect.width/view.crop.width,rect.zoom);
  assert.equal(view.crop.y%2,0);
  const tile=output.viewport(p,2,source);
  assert.equal(tile.crop,null);
  assert.ok(tile.size.height<265 && tile.size.width<161);
  p.cards[2].mediaX=1900;
  assert.equal(output.viewport(p,2,source),null);
});

test('the opener uses Kana A on both new and edited titles, without changing other scenes',()=>{
  const p=project();
  assert.equal(p.impact.titleFont,'851チカラヅヨク-かなA');
  assert.equal(scene.needsFont(p),true);
  for(const s of scene.scenes.slice(1))assert.equal(p.impact[s.id+'Font'],'');
  p.impact.upper='また別の編集を';
  p.impact.lower='ゲームで試したい!!';
  const face=scene.titleFace(p.impact.titleFont,194);
  assert.ok(face.includes(scene.fontAlias) && face.startsWith('400 '));
  for(const name of ['',undefined,'　','851CHIKARA-DZUYOKU-KANA-A','851チカラヅヨク かなA']) {
    p.impact.titleFont=name;
    assert.equal(scene.needsFont(p),true);
    assert.equal(scene.titleFace(name,194),face);
  }
  for(const name of ['Meiryo','游明朝','851チカラヅヨク-かなB']) {
    p.impact.titleFont=name;
    assert.equal(scene.needsFont(p),false);
    const chosen=scene.titleFace(name,194);
    assert.ok(chosen.startsWith('700 ') && chosen.includes(name) && !chosen.includes(scene.fontAlias));
  }
  p.impact.titleFont='';
  scene.choose(p,'ask');assert.equal(scene.needsFont(p),false);
  scene.choose(p,'title');assert.equal(scene.needsFont(p),true);
  p.impact.lower='';assert.equal(scene.needsFont(p),true);
  p.impact.upper='  ';assert.equal(scene.needsFont(p),false);
  assert.equal(scene.needsFont(model.createProject('time')),false);
});

test('the bundled brush face and its notice ship with the stylesheets',()=>{
  const fs=require('node:fs');
  const dir=path.join(__dirname,'..','css','fonts');
  const file=fs.readFileSync(path.join(dir,'851-chikara-a.woff2'));
  assert.equal(file.toString('ascii',0,4),'wOF2');
  assert.equal(file.readUInt32BE(8),file.length);
  assert.equal(require('node:crypto').createHash('sha256').update(file).digest('hex'),
    'c02a4f1754832e68f57e39d9c6c7de957ce1f2d951a438ebe5463789feee084e');
  const notice=fs.readFileSync(path.join(dir,'README.txt'),'utf8');
  assert.match(notice,/851チカラヅヨク/);
  assert.match(notice,/851fontTerm\.html/);
});
