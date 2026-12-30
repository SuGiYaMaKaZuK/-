'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const model = require('../js/model'), order = require('../js/motion-order');
const gallery = require('../js/gallery'), mystery = require('../js/mystery'), pips = require('../js/pips');

test('all templates preserve a custom order when reopened and keep media in place', () => {
  for (const mode of ['half','trapezoid','quad','gallery','pips','cards','mystery','showcase','highlight']) {
    const p=model.createProject(mode), ids=p.cards.map(c=>c.id);
    const slots=order.preset('reverse',model.motionOrder(p).length);
    model.applyMotionOrder(p,slots);
    assert.deepEqual(model.motionOrder(p),slots,mode);
    model.applyMotionOrder(p,slots);
    assert.deepEqual(model.motionOrder(model.upgrade(JSON.parse(JSON.stringify(p)))),slots,mode);
    assert.deepEqual(model.validate(p),[],mode);
    assert.deepEqual(p.cards.map(c=>c.id),ids);
  }
  assert.deepEqual(order.preset('center',4),[1,2,0,3]);
  assert.deepEqual(order.indices({motionOrder:[3,0,2,1]},3),[0,2,1]);
  assert.deepEqual(order.indices({motionOrder:[1,0]},4),[1,0,2,3]);
});

test('scene cues follow slot rank, including reused card timings and the first lit pip', () => {
  const g=model.createProject('gallery');
  model.applyMotionOrder(g,[2,0,1]);
  assert.equal(gallery.pose(g,0,2).alpha,1);
  assert.equal(gallery.pose(g,0,0).alpha,0);
  assert.ok(gallery.pose(g,5,2).alpha<gallery.pose(g,5,0).alpha);
  const m=model.createProject('mystery');
  model.applyMotionOrder(m,[4,2,3,1,0]);
  assert.equal(mystery.start(m,4),2.5);
  assert.ok(mystery.pose(m,4,.11,mystery.layout(m)[4]).opacity>mystery.pose(m,0,.11,mystery.layout(m)[0]).opacity);
  const p=model.createProject('pips'); model.applyMotionOrder(p,[4,3,1,0,2,5,6]);
  assert.equal(pips.phase(p.pips,0,4).fill,1);
  assert.equal(pips.phase(p.pips,0,0).fill,0);
  const cards=model.createProject('cards');
  cards.cards.forEach(c=>{ c.flipAt=2; c.dropAt=.4; });
  model.applyMotionOrder(cards,[2,0,1]);
  assert.ok(cards.cards[2].dropAt<cards.cards[0].dropAt);
  model.sequence(cards,2,.5);
  assert.deepEqual(cards.cards.map(c=>c.flipAt),[2.5,3,2]);
});

test('center-out quad preview and encoded ProRes reveal the same stationary slots', async () => {
  const p=model.createProject('quad'), renderer=require('../js/render');
  Object.assign(p,{width:256,height:160,fps:20,duration:1.8});
  Object.assign(p.quad,{slideDuration:.1,interval:.4,borderWidth:0});
  model.applyMotionOrder(p,order.preset('center',4));
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'quad-order-'));
  const movie=path.join(temp,'center.mov'), ffmpeg=process.env.FFMPEG_PATH || 'ffmpeg';
  try {
    await renderer.render(p,{outputPath:movie,ffmpegPath:ffmpeg});
    const rgba=execFileSync(ffmpeg,['-v','error','-i',movie,'-pix_fmt','rgba','-f','rawvideo','-'],{maxBuffer:16*1024*1024});
    const cases=[[.2,[1]],[.6,[1,2]],[1,[0,1,2]],[1.4,[0,1,2,3]]];
    for(const [time,expected] of cases){
      const visible=[],encoded=[];
      for(let i=0;i<4;i++){
        if(model.splitPose(p,i,time).visible)visible.push(i);
        const pixel=(Math.round(time*p.fps)*p.height+80)*p.width+32+64*i;
        if(rgba[pixel*4+3]>128)encoded.push(i);
      }
      assert.deepEqual(visible,expected);
      assert.deepEqual(encoded,expected);
    }
  } finally {fs.rmSync(temp,{recursive:true,force:true});}
});
