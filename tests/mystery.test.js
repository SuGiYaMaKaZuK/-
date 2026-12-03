'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const model = require('../js/model');
const scene = require('../js/mystery');
const library = require('../js/library');
const renderer = require('../js/render');
test('five mystery slots and an editable showcase survive library round trips', () => {
  const p=library.baseProject('mystery');
  assert.equal(model.activeCards(p).length,5);
  assert.deepEqual(model.validate(p),[]);
  p.mystery.itemIndex=4; p.mystery.intros[4].title='流星'; p.mystery.intros[4].description='1行目\n2行目';
  assert.deepEqual(model.upgrade(JSON.parse(JSON.stringify(p))).mystery,p.mystery);
  assert.deepEqual(model.validate(model.createProject('cards')),[]);
  for (const settings of [{itemIndex:5},{itemIndex:.5},{revealAt:1.4},{revealAt:p.duration},{intros:[]},{intros:Array(5).fill({title:'x'.repeat(81),description:''})},{intros:Array(5).fill({title:'',description:42})}]) {
    assert.ok(model.validate({...p,mystery:{...p.mystery,...settings}}).length);
  }
  assert.ok(model.validate({...p,cards:p.cards.slice(0,4)}).length);
});
test('mystery board and showcase stay in frame for portrait and landscape', () => {
  const p=model.createProject('mystery');
  for (const [width,height] of [[1920,1080],[1080,1920],[320,180]]) {
    Object.assign(p,{width,height});
    const slots=scene.layout(p);
    assert.equal(slots[0].y,slots[1].y); assert.ok(slots[0].y<slots[2].y);
    assert.equal(slots[3].y,slots[4].y); assert.ok(slots[2].y<slots[3].y);
    assert.equal(slots[0].x,slots[4].x); assert.equal(slots[1].x,slots[3].x);
    assert.ok(slots[0].x<slots[1].x && slots[1].x<slots[2].x);
    for (const b of slots) assert.ok(b.x-b.w/2>=0 && b.x+b.w/2<=width && b.y-b.h/2>=0 && b.y+b.h/2<=height);
    assert.equal(scene.mediaTime(p,0,4),0); assert.ok(scene.mediaTime(p,p.mystery.revealAt+1,4)>1.6);
    assert.deepEqual(model.validate(p),[]);
    const args=renderer.buildArgs(p,'/tmp/mystery-test.mov');
    for (const v of ['rawvideo','rgba',width+'x'+height,'prores_ks']) assert.ok(args.includes(v));
  }
});

test('legacy simultaneous opens preserve the original clock and frame rate', () => {
  const p=model.createProject('mystery');
  delete p.mystery.openAt; p.mystery.revealAt=3.2; p.fps=24;
  assert.equal(scene.start(p,4),2.5); // A stored preset thumbnail can draw before upgrade.
  assert.deepEqual(model.validate(p),[]);
  model.upgrade(p);
  assert.deepEqual(p.mystery.openAt,[2.5,2.5,2.5,2.5,2.5]); assert.equal(p.fps,24);
  p.mystery.revealAt=6; model.upgrade(p);
  assert.equal(scene.start(p,3),2.5);
});
test('cards open in any order, even together or at zero, with independent video clocks', () => {
  const p=model.createProject('mystery');
  assert.equal(p.fps,60); p.mystery.openAt=[6.5,3.75,2.5,3.75,5];
  assert.deepEqual(model.validate(p),[]);
  const slots=scene.layout(p);
  function faces(time) {return slots.map((box,i)=>scene.pose(p,i,time,box).front);}
  assert.deepEqual(faces(3.2),[false,false,true,false,false]);
  assert.deepEqual(faces(4.5),[false,true,true,true,false]);
  assert.deepEqual(faces(5.7),[false,true,true,true,true]);
  assert.equal(scene.pose(p,2,2.5,slots[2]).scaleX,1);
  assert.equal(scene.mediaTime(p,4.75,1),1);
  assert.equal(scene.mediaTime(p,4.75,4),0);
  assert.equal(scene.hitTest(p,4.4,slots[3]),3);
  for (const bad of [[1,2],null,[1,2,3,4,NaN],[1,2,-1,4,5],[0,1,2,3,7.5]]) {
    assert.ok(model.validate({...p,mystery:{...p.mystery,openAt:bad}}).length);
  }
});

test('the fourth arrow completes before any turn, even for early legacy cues', () => {
  const p=model.createProject('mystery');
  p.mystery.openAt=[0,1,2,3,4]; model.upgrade(p);
  assert.deepEqual(p.mystery.openAt,[2.5,2.5,2.5,3,4]);
  for (const time of [1.5,2.48,2.5]) {
    scene.layout(p).forEach((box,i)=>{
      const at=scene.pose(p,i,time,box);
      assert.equal(at.front,false);assert.equal(at.scaleX,1);assert.equal(scene.mediaTime(p,time,i),0);
    });
  }
  assert.ok(scene.pose(p,0,2.6,scene.layout(p)[0]).scaleX<1);
});

test('all card proportions fit the board and preserve clear arrow gaps', () => {
  const p=model.createProject('mystery');
  for (const [width,height] of [[1920,1080],[1080,1920],[720,720]]) {
    Object.assign(p,{width,height});
    for (const [name,ratio] of [['5:7',5/7],['2:3',2/3],['3:4',3/4]]) {
      p.mystery.ratio=name;
      const b=scene.layout(p);
      assert.ok(Math.abs(b[0].w/b[0].h-ratio)<1e-10);
      for (const a of b) assert.ok(a.x>a.w/2 && a.y>a.h/2 && width-a.x>a.w/2 && height-a.y>a.h/2);
      assert.ok(b[1].x-b[0].x>b[0].w*1.1);
      assert.ok(b[4].y-b[0].y>b[0].h);
    }
  }
  delete p.mystery.ratio;model.upgrade(p);assert.equal(p.mystery.ratio,'5:7');
  p.mystery.ratio='?';assert.ok(model.validate(p).length);
});

test('legacy showcase text migrates once to its chosen card; empty intros remain independent', () => {
  const p=model.createProject('mystery'),m=p.mystery;
  delete m.intros;Object.assign(m,{itemIndex:1,title:'月',description:'古い紹介文'});
  assert.deepEqual(model.validate(p),[]); model.upgrade(p);
  assert.deepEqual(m.intros[1],{title:'月',description:'古い紹介文'});
  m.intros[4].description='雪';m.itemIndex=4;
  m.intros[1].description='';
  model.upgrade(p);assert.equal(m.intros[4].description,'雪');
  assert.ok(m.intros.slice(0,4).every(value=>value.description===''));
  assert.equal(m.title,undefined);assert.deepEqual(model.validate(p),[]);
});
