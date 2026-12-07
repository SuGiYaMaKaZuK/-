'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const model=require('../js/model'),library=require('../js/library');

test('a standalone mystery introduction saves only the featured slot and its own editable settings',()=>{
  const p=model.createProject('mystery'),m=p.mystery;
  m.itemIndex=4;
  Object.assign(m.intros[4],{title:'宝物',description:'説明文',titleFont:'游明朝',descriptionFont:'Meiryo'});
  Object.assign(p.cards[4],{mediaPath:'movie.mp4',mediaType:'video',mediaOffset:1.5,mediaScale:130,mediaX:18,mediaY:-14});
  const saved=JSON.stringify(p),scene=model.extractRelic(p);
  assert.equal(scene.mode,'relic');assert.equal(scene.duration,p.duration-m.revealAt);
  assert.equal(scene.cards.length,1);assert.deepEqual(scene.cards[0],p.cards[4]);
  assert.deepEqual(scene.relic,{artIndex:4,...m.intros[4]});
  assert.deepEqual(model.validate(scene),[]);assert.deepEqual(model.activeCards(scene),scene.cards);
  scene.cards[0].mediaX=80;scene.relic.title='次の紹介';assert.equal(JSON.stringify(p),saved);
  const state=library.create();
  const record=library.savePreset(state,{groupId:state.activeGroupId,name:'独立',project:scene});
  assert.deepEqual(record.project,scene);
});
test('fresh relic preset starts with one source and supports short edits and independent ordering',()=>{
  const p=library.baseProject('relic');assert.equal(p.duration,5);assert.equal(p.cards.length,1);
  p.duration=.5;model.applyMotionOrder(p,[2,0,1]);assert.deepEqual(model.motionOrder(p),[2,0,1]);
  assert.deepEqual(model.validate(p),[]);p.relic.titleFont={};assert.ok(model.validate(p).length);
});
