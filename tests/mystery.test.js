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
  p.mystery.itemIndex=4; p.mystery.title='流星'; p.mystery.description='1行目\n2行目';
  assert.deepEqual(model.upgrade(JSON.parse(JSON.stringify(p))).mystery,p.mystery);
  assert.deepEqual(model.validate(model.createProject('cards')),[]);
  for (const settings of [{itemIndex:5},{itemIndex:.5},{revealAt:1.4},{revealAt:p.duration},{description:42},{title:'x'.repeat(81)}]) {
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
    assert.ok(slots[2].x<slots[3].x && slots[3].x<slots[4].x);
    for (const b of slots) assert.ok(b.x-b.w/2>=0 && b.x+b.w/2<=width && b.y-b.h/2>=0 && b.y+b.h/2<=height);
    assert.equal(scene.mediaTime(p,0),0); assert.ok(scene.mediaTime(p,p.mystery.revealAt+1)>1.6);
    assert.deepEqual(model.validate(p),[]);
    const args=renderer.buildArgs(p,'/tmp/mystery-test.mov');
    for (const v of ['rawvideo','rgba',width+'x'+height,'prores_ks']) assert.ok(args.includes(v));
  }
});
