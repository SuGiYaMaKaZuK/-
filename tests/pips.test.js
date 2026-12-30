'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const scene=require('../js/pips'),model=require('../js/model'),lib=require('../js/library');
const exporter=require('../js/pips-export');
const week=['Day1','Day2','Day3','Day4','Day5','Day6','Day7'];
const lit=(s,t)=>Array.from({length:s.count},(_,i)=>scene.phase(s,t,i).fill).filter(n=>n>.99).length;

test('new trackers show Day1 through Day7, fill one square at a time and hold the finish',()=>{
  const p=lib.baseProject('pips'),s=p.pips;
  assert.deepEqual(model.validate(p),[]);assert.deepEqual(model.activeCards(p),[]);
  assert.equal(s.count,7);assert.equal(s.flagSlot,7);assert.equal(s.loop,false);
  const args=require('../js/render').buildArgs(p,require('node:path').resolve('tracker.mov'));
  assert.ok(args.includes('yuva444p10le') && args.includes('prores_ks'));
  for(const tag of ['-color_primaries','-color_trc','-colorspace'])assert.equal(args[args.indexOf(tag)+1],'bt709');
  assert.ok(args.some(a=>a.includes('out_color_matrix=bt709')));
  assert.deepEqual(s.labels.slice(0,s.count).map(x=>x.text),week);
  for(const [time,count] of [[0,1],[2.39,1],[2.55,2],[3.64,3],[4.73,4],[5.8,5],[6.86,6],
      [7.79,6],[7.93,7],[9.55,7],[p.duration,7],[120,7]])assert.equal(lit(s,time),count);
  assert.ok(scene.phase(s,2.62,1).glow>0);assert.equal(scene.phase(s,4,1).glow,0);
  for(const bad of [{count:1},{count:2.3},{interval:0},{color:'red'},{subtitle:null},
      {loop:'no'},{flagSlot:1.3},{flagSlot:13},{flagSlot:-1},{flagSlot:null},{flagSlot:'7'}])
    assert.ok(model.validate({...p,pips:{...s,...bad}}).length,JSON.stringify(bad));
  assert.deepEqual(model.upgrade(JSON.parse(JSON.stringify(p))).pips,s);
});

test('red flag enters from above as Day7 lights, lands with a short bounce and stays still',()=>{
  const s=scene.defaults(),cue=scene.flagTime(s);
  assert.equal(cue,7.8);
  assert.equal(scene.flagPose(s,cue-1/60),null);assert.equal(scene.phase(s,cue-1/60,6).fill,0);
  const start=scene.flagPose(s,cue),fall=scene.flagPose(s,cue+.09),arrive=scene.flagPose(s,cue+.15);
  assert.ok(start.moving && start.dy<fall.dy && fall.dy<0 && fall.alpha===1);
  assert.ok(scene.phase(s,cue+.09,6).fill>0);
  assert.ok(Math.abs(arrive.dy)<1e-6);
  assert.ok(scene.flagPose(s,cue+.2).dy>0 && scene.flagPose(s,cue+.2).burst>0);
  const finish=scene.flagPose(s,cue+.4);
  assert.deepEqual(finish,{moving:false,alpha:1,dy:0,tilt:0,lift:0,burst:0});
  assert.deepEqual(scene.flagPose(s,120),finish);
  s.loop=true;
  for(const start of [9.55,19.1,28.65,38.2]){
    assert.deepEqual(scene.flagPose(s,start-.01),finish);
    assert.equal(scene.flagPose(s,start),null);
    assert.equal(lit(s,start),1);
    assert.equal(scene.flagPose(s,start+cue-.01),null);
    assert.ok(scene.flagPose(s,start+cue).moving);
  }
});

test('a flag follows the selected square across order, count and interval changes',()=>{
  const p=model.createProject('pips'),s=p.pips;
  model.applyMotionOrder(p,[6,5,4,3,2,1,0]);
  assert.equal(scene.flagTime(s),0);assert.equal(scene.phase(s,0,6).fill,1);
  assert.ok(scene.flagPose(s,0).moving);assert.ok(!scene.flagPose(s,1).moving);
  model.applyMotionOrder(p,[0,3,6,1,4,2,5]);s.interval=.33;
  assert.equal(scene.flagTime(s),1.98);assert.equal(scene.flagPose(s,1.97),null);
  assert.ok(scene.flagPose(s,2.03).moving);assert.ok(scene.phase(s,2.03,6).fill>0);
  s.count=5;assert.equal(scene.flagTime(s),null);assert.equal(scene.flagPose(s,3),null);
  s.count=7;assert.equal(scene.flagTime(s),1.98);
  s.flagSlot=4;assert.equal(scene.flagTime(s),1.65);
  s.flagSlot=0;assert.equal(scene.flagPose(s,10),null);assert.deepEqual(model.validate(p),[]);
});

test('legacy trackers keep six P labels, independent custom text and the old loop until explicitly switched',()=>{
  const old=lib.baseProject('pips');
  delete old.pips.labels;delete old.pips.loop;delete old.pips.flagSlot;
  old.pips.count=6;
  const p=model.upgrade(JSON.parse(JSON.stringify(old)));
  assert.equal(p.pips.labels.length,12);assert.equal(p.pips.labels[11].text,'P12');
  assert.equal(lit(p.pips,8.4),6);assert.equal(lit(p.pips,8.5),1);
  assert.equal(scene.flagPose(p.pips,8.4),null);
  p.pips.labels[0]={text:'',font:'游明朝'};p.pips.labels[1].text='準決勝';
  p.pips.labels[7].text='番外';p.pips.title='七日間の旅';p.pips.color='#225599';p.pips.interval=.63;
  model.applyMotionOrder(p,[3,4,1,2,5,0]);
  const restored=model.upgrade(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(model.validate(restored),[]);
  assert.equal(restored.pips.labels[0].text,'');assert.equal(restored.pips.labels[1].text,'準決勝');
  assert.equal(restored.pips.labels[2].text,'P3');
  const s=restored.pips;scene.setWeek(s);
  assert.deepEqual(s.labels.slice(0,s.count).map(x=>x.text),week);
  assert.deepEqual(model.motionOrder(restored),[0,1,2,3,4,5,6]);
  assert.equal(s.flagSlot,7);assert.equal(s.loop,false);assert.equal(s.labels[0].font,'游明朝');
  assert.equal(s.labels[7].text,'番外');assert.equal(s.title,'七日間の旅');assert.equal(s.color,'#225599');
  assert.equal(s.interval,.63);assert.deepEqual(model.validate(restored),[]);
  s.labels[1].font={};assert.ok(model.validate(restored).length);
});

test('held-frame plans retain every frame of the flag, including reverse order and repeat boundaries',()=>{
  for(const [fps,slot,repeat] of [[60,7,false],[24,7,true],[30,1,true],[29.97,4,true],[60,0,false]]){
    const p=model.createProject('pips'),s=p.pips;
    p.duration=repeat?21:10.96;p.fps=fps;s.flagSlot=slot;s.loop=repeat;
    if(fps===24)model.applyMotionOrder(p,[6,5,4,3,2,1,0]);
    const plan=exporter.framePlan(p);
    assert.equal(plan.timeline.length,Math.ceil(p.duration*p.fps-1e-8));
    assert.ok(plan.draw.length<plan.timeline.length*.8);
    plan.timeline.forEach((ref,f)=>{
      const actual=plan.draw[ref],expected=scene.flagPose(s,f/p.fps);
      assert.deepEqual(scene.flagPose(s,actual/p.fps),expected);
      if(expected?.moving)assert.equal(actual,f);
      if(actual!==f)assert.equal(lit(s,actual/p.fps),lit(s,f/p.fps));
    });
  }
});
