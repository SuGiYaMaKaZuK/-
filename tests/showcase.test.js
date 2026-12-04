'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const model=require('../js/model'), library=require('../js/library'), scene=require('../js/showcase');

test('showcase presets keep one active source and independently editable text and fonts',()=>{
  const p=library.baseProject('showcase');
  assert.deepEqual(model.validate(p),[]);
  assert.equal(p.fps,60);assert.equal(p.cards.length,1);
  p.showcase.details[0]={text:'',font:'游明朝'};
  p.showcase.details[2]={text:'宝物を発見',font:'Meiryo'};
  p.showcase.name='星の結晶';p.showcase.nameFont='Yu Gothic UI';
  const restored=model.upgrade(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(restored.showcase,p.showcase);
  assert.deepEqual(model.validate(restored),[]);
  assert.deepEqual(model.activeCards(model.setMode(library.baseProject('cards'),'showcase')).length,1);
  restored.showcase.details.pop();assert.ok(model.validate(restored).length);
  assert.equal(library.baseProject('showcase').showcase.details[0].text,'Description 1');
});

test('portrait and landscape keep illustration and text on separate sides of the composition',()=>{
  const p=library.baseProject('showcase'), wide=scene.layout(p);
  assert.ok(wide.textX+wide.textWidth<=wide.x-wide.size*.2);
  p.width=1080;p.height=1920;
  const tall=scene.layout(p);
  assert.ok(tall.y+tall.size/2<=tall.textY);
  assert.ok(tall.textY+250<tall.height);
});
