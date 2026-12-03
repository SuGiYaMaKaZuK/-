'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const scene=require('../js/pips'),model=require('../js/model'),lib=require('../js/library');
test('pips fill in order and restart after the final hold',()=>{
  const p=lib.baseProject('pips'),s=p.pips;
  assert.deepEqual(model.validate(p),[]);assert.deepEqual(model.activeCards(p),[]);
  const lit=t=>Array.from({length:s.count},(_,i)=>scene.phase(s,t,i).fill).filter(n=>n>.99).length;
  for(const [time,count] of [[0,1],[2.39,1],[2.55,2],[3.64,3],[4.73,4],[5.8,5],[6.86,6],[8.4,6],[8.5,1]])assert.equal(lit(time),count);
  assert.ok(scene.phase(s,2.62,1).glow>0);assert.equal(scene.phase(s,4,1).glow,0);
  for(const bad of [{count:1},{count:2.3},{interval:0},{color:'red'},{subtitle:null}])
    assert.ok(model.validate({...p,pips:{...s,...bad}}).length);
});

test('legacy trackers get independent editable labels and retain intentionally blank text',()=>{
  const old=lib.baseProject('pips');
  delete old.pips.labels;
  const p=model.upgrade(JSON.parse(JSON.stringify(old)));
  assert.equal(p.pips.labels.length,12);
  assert.equal(p.pips.labels[11].text,'P12');
  p.pips.labels[0]={text:'',font:'游明朝'};
  p.pips.labels[1].text='準決勝';
  const restored=model.upgrade(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(model.validate(restored),[]);
  assert.equal(restored.pips.labels[0].text,'');
  assert.equal(restored.pips.labels[1].text,'準決勝');
  assert.equal(restored.pips.labels[2].text,'P3');
  restored.pips.labels[1].font={};
  assert.ok(model.validate(restored).length);
});
