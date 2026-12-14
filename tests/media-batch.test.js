'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Model = require('../js/model');
const Batch = require('../js/media-batch');

const image = name => ({type:'image', name, path:'C:/画像/' + name});
const video = {type:'video', name:'A #3.mov', path:'C:/動画/A #3.mov'};
const files = Array.from({length:12}, (_, i) => image((i+1) + '.png'));

test('batch planning respects the actual active slots of every template, without mutating it', () => {
  for (const [mode,limit] of Object.entries({cards:12, quad:5, half:2, trapezoid:3, gallery:3, mystery:5, relic:1, showcase:1, highlight:1, pips:0})) {
    const p = Model.createProject(mode), before = structuredClone(p);
    assert.equal(Batch.capacity(p),limit);
    assert.throws(() => Batch.plan(p,0));
    assert.throws(() => Batch.plan(p,limit+1));
    if (limit) {
      const plan = Batch.plan(p,limit,0);
      for (const rule of ['slots','empty','motion']) {
        const slots = Batch.targets(plan,rule);
        assert.equal(slots.length,limit);
        const staged = Batch.stage(plan,files.slice(0,limit),slots,mode==='cards');
        assert.deepEqual(Model.validate(staged.project),[],mode);
        assert.equal(Model.activeCards(staged.project).length,limit);
        assert.equal(new Set(slots).size,limit);
      }
      assert.deepEqual(plan.project.cards.map(c=>c.mediaPath),plan.project.cards.map(()=>''),mode);
    }
    assert.deepEqual(p,before,mode);
  }
});

test('batch from a particular row wraps and prioritizes empty frames, including browser-only sources', () => {
  const p = Model.createProject('quad');
  Batch.assign(p.cards[1],video);
  const plan = Batch.plan(p,3,2,new Set([p.cards[2].id]));
  assert.deepEqual(Batch.targets(plan,'slots'),[2,3,0]);
  assert.deepEqual(Batch.targets(plan,'empty'),[3,0,2]);
  const slots = Batch.targets(plan,'slots');
  assert.deepEqual(Batch.retarget(slots,0,3),[3,2,0]);
  assert.deepEqual(Batch.retarget(slots,1,1),[2,1,0]);
  assert.deepEqual(slots,[2,3,0]);
  assert.throws(()=>Batch.stage(plan,files.slice(0,3),[0,0,1]),/配置先/);
  assert.throws(()=>Batch.stage(plan,files.slice(0,3),[0,1,4]),/配置先/);
  assert.throws(()=>Batch.stage(plan,[video,{},image('3.png')],slots),/素材/);
  assert.deepEqual(plan.project,p);
});

test('motion follows manual opening times, arbitrary panel order, and the fifth panel retained across layout switches', () => {
  const p = Model.createProject('quad');
  Model.setQuadCount(p,5);
  p.quad.layout = 'grid';
  Model.applyMotionOrder(p,[2,1,3,0,4]);
  Batch.assign(p.cards[4],video);
  p.cards[4].mediaScale = 170;
  Model.setQuadCount(p,4);
  const plan = Batch.plan(p,5);
  assert.deepEqual(plan.labels,['左上','上中央','右上','左下','右下']);
  assert.equal(plan.occupied[4],true);
  assert.deepEqual(Batch.targets(plan,'motion'),[2,1,3,0,4]);
  const staged=Batch.stage(plan,files.slice(0,5),Batch.targets(plan,'motion'));
  assert.equal(staged.project.cards[4].mediaScale,170);
  assert.equal(p.quad.count,4);
  assert.equal(p.cards[4].mediaPath,video.path);
  const cards = Model.createProject('cards');
  cards.cards[1].flipAt = 1;
  assert.deepEqual(Batch.targets(Batch.plan(cards,2,2),'motion'),[1,0]);
  const mystery = Model.createProject('mystery');
  mystery.mystery.openAt=[4.2,4,3,3.5,4.8];
  assert.deepEqual(Batch.targets(Batch.plan(mystery,4),'motion'),[2,3,1,0]);
});

test('optional grid expands cards safely and rejects an impossible timeline before assignment', () => {
  const p = Model.createProject('cards');
  p.cards[0].x = 765;
  const plan = Batch.plan(p,6);
  const slots = Batch.targets(plan,'slots');
  const custom = Batch.stage(plan,files.slice(0,6),slots);
  const grid = Batch.stage(plan,files.slice(0,6),slots,true);
  assert.equal(custom.project.cards[0].x,765);
  assert.equal(new Set(grid.project.cards.map(c=>c.y)).size,2);
  assert.equal(new Set(grid.project.cards.map(c=>c.x)).size,3);
  assert.deepEqual(Model.validate(grid.project),[]);
  assert.equal(p.cards.length,3);
  p.duration = 120;
  p.cards[2].flipAt = 119;
  assert.throws(()=>Batch.plan(p,5),/120秒/);
  assert.equal(p.cards.length,3);
});

test('natural ordering is reversible and only media moves between slots', () => {
  const sequence = [files[9],files[0],files[1]];
  assert.deepEqual(Batch.orderFiles(sequence,true,false), [files[0],files[1],files[9]]);
  assert.deepEqual(Batch.orderFiles(sequence,true,true), [files[9],files[1],files[0]]);
  assert.deepEqual(Batch.orderFiles(sequence,false,true), [files[1],files[0],files[9]]);
  assert.equal(sequence[0],files[9]);
  const p = Model.createProject('gallery');
  const [a,b] = p.cards;
  a.mediaOffset = 2.75; a.mediaScale = 130; a.mediaX = -19; b.mediaY = 32;
  const before = structuredClone(p);
  const staged=Batch.stage(Batch.plan(p,2),[video,files[0]],[0,1]).project;
  Batch.swap(staged.cards[0],staged.cards[1]);
  assert.deepEqual(staged.cards[0],{...a,mediaType:'image',mediaOffset:0,name:files[0].name,mediaPath:files[0].path});
  assert.deepEqual(staged.cards[1],{...b,mediaType:'video',mediaOffset:2.75,name:video.name,mediaPath:video.path});
  assert.deepEqual(staged.gallery,p.gallery);
  assert.deepEqual(p,before);
});

test('append targets only the new cards, preserving previous placements and allowing the exact time limit', () => {
  const p=Model.createProject('cards');
  Batch.assign(p.cards[0],video);
  p.cards[2].x=700;
  assert.equal(Batch.canAppend(p,9),true);
  assert.equal(Batch.canAppend(p,10),false);
  assert.equal(Batch.canAppend(Model.createProject('gallery'),1),false);
  assert.throws(()=>Batch.plan(p,10,0,null,true),/12/);
  const plan=Batch.plan(p,2,1,null,true);
  assert.deepEqual(Batch.targets(plan,'append'),[3,4]);
  const placed=Batch.stage(plan,files.slice(0,2),[3,4],false).project;
  assert.deepEqual(placed.cards.slice(0,3),p.cards);
  assert.deepEqual(placed.cards.slice(3).map(c=>c.mediaPath),files.slice(0,2).map(f=>f.path));
  assert.equal(p.cards.length,3);
  p.duration=120;
  p.cards[2].flipAt=118.6;
  const nearEnd=Batch.plan(p,1,0,null,true);
  assert.equal(nearEnd.project.duration,120);
  assert.deepEqual(Model.validate(nearEnd.project),[]);
});
