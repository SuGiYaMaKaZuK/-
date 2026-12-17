'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const model=require('../js/model'),spin=require('../js/spin'),frames=require('../js/spin-export');
const masks=require('../js/split-masks');

function ring() {
  const p=model.createProject('spin');
  Object.assign(p,{width:1280,height:720,fps:60,duration:4});
  p.cards.forEach((c,i)=>Object.assign(c,{mediaPath:'still'+i+'.png',mediaType:'image'}));
  return p;
}
const images=p=>p.cards.map(()=>({singleImage:true}));
test('only complete frame-aligned orbits repeat, with all unique media positions and the same output length',()=>{
  const p=ring();
  Object.assign(p.spin,{angle:27,turns:2,tilt:13});
  for(const direction of ['left','right']){
    p.spin.direction=direction;
    const plan=frames.framePlan(p,images(p));
    assert.equal(plan.draw.length,24);
    assert.equal(plan.timeline.length,240);
    const base=spin.layout(p);
    for(const [n,i] of plan.timeline.entries()){
      const t=plan.draw[i];
      assert.equal(t,n%24);
      const expected=spin.scene(p,n/p.fps,base),actual=spin.scene(p,t/p.fps,base);
      for(const board of expected){
        const match=actual.find(b=>b.slot===board.slot && Math.abs(b.matrix[2]-board.matrix[2])<1e-7 &&
          Math.abs(b.matrix[5]-board.matrix[5])<1e-7);
        assert.ok(match && match.front===board.front && match.matrix.every((v,j)=>Math.abs(v-board.matrix[j])<1e-7));
      }
    }
  }
  p.spin.turns=1.5;assert.equal(frames.framePlan(p,images(p)).draw.length,32);
  p.spin.turns=1.49999999;assert.equal(frames.framePlan(p,images(p)),null);
  p.spin.turns=0;assert.equal(new Set(frames.framePlan(p,images(p)).draw).size,1);
  p.spin.turns=2;p.spin.motion='wave';assert.equal(frames.framePlan(p,images(p)),null);
  p.spin.tilt=0;p.spin.motion='pulse';assert.equal(frames.framePlan(p,images(p)),null);
  p.spin.motion='fixed';p.duration=4.001;assert.equal(frames.framePlan(p,images(p)),null);
});

test('a video or animated image advances normally, and only a settled still pickup can be held',()=>{
  const p=ring(),sources=images(p);
  sources[0].singleImage=false;
  assert.equal(frames.framePlan(p,sources),null,'animated source');
  p.cards[0].mediaType='video';sources[0].singleImage=true;
  assert.equal(frames.framePlan(p,sources),null,'video');
  spin.pickup.toggle(p,true,0);p.spin.pickup.restart=true;
  assert.equal(frames.framePlan(p,sources),null,'selected clip must be free to replay');
  p.spin.pickup.slot=1;
  Object.assign(p.spin.pickup,{title:'タイトル',description:'紹介\nそのまま'});
  const plan=frames.framePlan(p,sources);
  const pick=spin.pickup.transition(p,p.duration,spin.sequence(p));
  const settled=Math.ceil((spin.pickup.start(p)+pick.seconds)*p.fps-1e-8);
  assert.equal(plan.timeline.length,p.duration*p.fps);
  plan.timeline.forEach((i,n)=>assert.equal(plan.draw[i],Math.min(n,settled)));
  p.cards[0].mediaType='image';p.duration=7.975;
  const fractional=frames.framePlan(p,sources);
  assert.equal(fractional.timeline.length,479);
  assert.ok(fractional.timeline.every(i=>i>=0 && i<fractional.draw.length));
});

test('scanline mattes and borders match inclusive distance and exclusive right edges for 2 to 5 panels',()=>{
  for(const [mode,layout,count] of [
    ['half','columns',2],['half','rows',2],['trapezoid',null,3],['quad','columns',4],
    ['quad','grid',4],['quad','columns',5],['quad','grid',5]
  ])for(const angle of [-20,0,8,20])for(const thickness of [0,1,4,7.5,64]){
    const project=model.createProject(mode);
    Object.assign(project,{width:190,height:106});
    if(mode==='quad')model.setQuadCount(project,count);
    const settings=model.splitSettings(project);
    if (layout)settings.layout=layout;
    if (mode!=='half')settings.angle=angle;
    settings.borderWidth=thickness;
    for(const points of model.splitPolygons(project)){
      const {x,y,width:w,height:h}=model.splitBounds(points);
      const {mask,border}=masks.rasterize(project,points);
      const l=(points[3].x-points[0].x)/h,r=(points[2].x-points[1].x)/h;
      const half=thickness/2;
      for(let row=0;row<h;row++){
        const left=points[0].x-x+l*row,right=points[1].x-x+r*row;
        for(let col=0;col<w;col++){
          const inside=col>=left && col<right;
          const edge=!!thickness && inside && ((points[0].x>0 && Math.abs(col-left)/Math.sqrt(1+l*l)<=half) ||
            (points[1].x<project.width && Math.abs(col-right)/Math.sqrt(1+r*r)<=half) ||
            (y>0 && row<=half) || (y+h<project.height && h-row<=half));
          const i=row*w+col;
          assert.equal(mask?mask[i]:255,inside?255:0);
          assert.equal(border?border[i]:0,edge?255:0);
        }
      }
    }
  }
});

test('only verified stills skip input looping and high-rate videos select the same times before scaling',()=>{
  const {buildArgs}=require('../js/render');
  const path=require('node:path');
  const project=model.createProject('trapezoid');
  Object.assign(project,{width:640,height:360,fps:30});
  for (const [i,card] of project.cards.entries()) {
    Object.assign(card,{mediaPath:__filename,mediaType:i===2?'video':'image'});
  }
  const sources=project.cards.map((_,i)=>({width:1280,height:720,singleImage:i===0,frameRate:60}));
  const args=buildArgs(project,path.resolve('check.mov'),sources);
  const graph=args[args.indexOf('-filter_complex')+1];
  assert.equal(args.filter(arg=>arg==='-loop').length,1,'only the multi-frame image loops at input');
  assert.match(graph,/setpts=PTS-STARTPTS,fps=30,format=rgba,crop=/);
  sources[2].frameRate=24;
  const slow=buildArgs(project,path.resolve('check.mov'),sources);
  assert.doesNotMatch(slow[slow.indexOf('-filter_complex')+1],/setpts=PTS-STARTPTS,fps=30,format=rgba,crop=/);
});

test('a video poster waits for both data and presentation and ignores discarded media',()=>{
  const fs=require('node:fs'),vm=require('node:vm');
  const window={};
  let timer,animation;
  const context={window,setTimeout:cb=>{timer=cb;return 1;},clearTimeout:()=>{timer=null;},
    requestAnimationFrame:cb=>{animation=cb;return 2;},cancelAnimationFrame:()=>{animation=null;}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../js/media-thumbs'),'utf8'),context);
  const ready=window.CardMediaThumbs.firstVideoFrame;
  let calls=0;
  function video() {
    return {requestVideoFrameCallback(cb){this.present=cb;return 7;},cancelVideoFrameCallback(id){assert.equal(id,7);}};
  }
  const early=video();
  ready(early,()=>calls++);
  early.onloadeddata();assert.equal(calls,0);
  early.present();assert.equal(calls,1);assert.equal(timer,null);
  const late=video();
  ready(late,()=>calls++);
  late.present();assert.equal(calls,1);late.onloadeddata();assert.equal(calls,2);
  const replaced=video(),cancel=ready(replaced,()=>calls++);
  replaced.onloadeddata();cancel();replaced.present();assert.equal(calls,2);assert.equal(timer,null);
  const old={};
  ready(old,()=>calls++);old.onloadeddata();animation();assert.equal(calls,3);assert.equal(timer,null);
  const hidden=video();
  ready(hidden,()=>calls++);hidden.onloadeddata();timer();hidden.present();assert.equal(calls,4);
});
