'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const model=require('../js/model'),gallery=require('../js/gallery'),library=require('../js/library');
test('three-image presets preserve individual captions and fonts across media swaps and save/load',()=>{
  const p=library.baseProject('gallery');
  assert.equal(p.fps,60);assert.equal(p.duration,6);assert.equal(p.backgroundMode,'solid');
  for(const [i,card] of p.cards.entries()){
    Object.assign(card,{mediaPath:'/images/a'+i+'.png',mediaType:'image',description:i?'説明\n'+i:'',descriptionFont:'書体'+i});
  }
  Object.assign(p.gallery,{footer:'全体の説明',footerFont:'Yu Mincho'});
  const state=library.create(),settings={name:'案内',groupId:state.activeGroupId,project:p};
  let preset=library.savePreset(state,settings);
  p.cards[1].mediaPath='/images/replacement.png';
  preset=library.savePreset(state,{...settings,id:preset.id});
  const copy=model.upgrade(JSON.parse(JSON.stringify(preset.project)));
  assert.deepEqual(copy.cards,p.cards);assert.deepEqual(copy.gallery,p.gallery);assert.deepEqual(model.validate(copy),[]);
  copy.cards[0].description='x\n'.repeat(4);assert.ok(model.validate(copy).length);
  assert.equal(model.activeCards(model.setMode(model.createProject('half'),'gallery')).length,3);
});
test('gallery entrances, staggered exit and hit targets follow the reference at multiple durations',()=>{
  for(const duration of [1,6,12]){
    const p=model.createProject('gallery');Object.assign(p,{width:900,height:506,duration});
    const phases=t=>[0,1,2].map(i=>gallery.pose(p,t*duration/6,i).alpha);
    assert.deepEqual(phases(0),[1,0,0]);assert.deepEqual(phases(.8),[1,1,0]);
    assert.deepEqual(phases(4),[1,1,1]);assert.deepEqual(phases(5.6),[0,0,0]);
    assert.ok(phases(5.12)[0]<phases(5.12)[1]);
    for(let i=0;i<3;i++){
      const center=gallery.pose(p,duration*4/6,i);
      assert.equal(gallery.hitTest(p,duration*4/6,center),i);
      assert.ok(gallery.pose(p,duration/2,1).y>gallery.pose(p,duration/2,0).y);
    }
    assert.equal(gallery.hitTest(p,duration/2,{x:0,y:0}),-1);
  }
});
