'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const model=require('../js/model'),spin=require('../js/spin'),batch=require('../js/media-batch');
const graphics=require('../js/spin-render'),{viewport}=require('../js/spin-export');
const lib=require('../js/library'),groups=require('../js/media-groups');
const make=()=>model.createProject('spin');
function close(a,b,tolerance=1e-6) {assert.ok(Math.abs(a-b)<=tolerance,a+' != '+b);}
function fill(card,i) {Object.assign(card,{mediaType:'video',mediaPath:path.resolve('test-'+i+'.mp4')});}
function front(p,t) {return spin.scene(p,t).at(-1);}

test('ring defaults, independent settings and pre-existing presets survive migration',()=>{
  const p=make();
  assert.deepEqual(model.validate(p),[]);
  assert.equal(p.fps,60);assert.equal(p.duration,10);
  assert.equal(p.cards.length,4);assert.equal(spin.sequence(p).count,20);
  assert.ok(spin.sequence(p).demo);
  delete p.spin;model.upgrade(p);
  assert.deepEqual(p.spin,spin.defaults());p.spin.turns=2;assert.equal(make().spin.turns,1);
  for (const mode of ['cards','half','quad','trapezoid','highlight','gallery','mystery','showcase','relic','pips']) {
    const old=model.createProject(mode),snapshot=JSON.stringify(old);
    assert.equal(JSON.stringify(model.upgrade(old)),snapshot);
    assert.equal(old.spin,undefined);
  }
});
test('new rings overlay footage while older solid colors and transparent presets survive reopening',()=>{
  const fresh=lib.baseProject('spin');
  assert.equal(fresh.backgroundMode,'transparent');
  assert.deepEqual(graphics.background(fresh),[0,0,0,0]);
  for(const backgroundMode of ['solid','transparent']){
    const preset={...fresh,backgroundMode,backgroundColor:'#123abc'};
    const saved=JSON.stringify(preset);
    const reopened=model.upgrade(JSON.parse(saved));
    assert.equal(JSON.stringify(reopened),saved);
    assert.deepEqual(graphics.background(reopened),backgroundMode==='solid'?[18,58,188,255]:[0,0,0,0]);
    assert.equal(reopened.backgroundColor,'#123abc');
  }
  assert.equal(model.createProject('gallery').backgroundMode,'solid');
  assert.equal(model.createProject('line').backgroundMode,'solid');
});
test('new rings rotate at a constant rate around the middle of the frame with no vertical movement',()=>{
  const p=make();
  assert.equal(p.spin.motion,'fixed');assert.equal(p.spin.tilt,0);
  p.cards.forEach(fill);
  for (const direction of ['left','right']) for (const [width,height] of [[1920,1080],[1080,1920]]) {
    Object.assign(p,{width,height});
    Object.assign(p.spin,{direction,turns:2,angle:27});
    const base=spin.layout(p), delta=(direction==='right'?1:-1)*Math.PI*4/(p.fps*p.duration);
    for(let frame=0;frame<=p.fps*p.duration;frame++) {
      const t=frame/p.fps,pose=spin.pose(p,t,base);
      close(pose.tilt,0);close(pose.scale,1);
      close(pose.phase,27*Math.PI/180+frame*delta);
      for(const panel of spin.scene(p,t,base)) {
        // Perspective changes the apparent height, never the height of the axis.
        close(spin.projectPoint(panel,0,0).y,height/2);
        const [a,b,c,d]=panel.corners;
        close(a.y+d.y,height);close(b.y+c.y,height);
      }
    }
  }
});
test('speed presets multiply only the ring rotation before the same six-second pickup cue',()=>{
  const p=make();
  p.duration=6;p.cards.forEach(fill);
  spin.pickup.toggle(p,true,3);
  const sources=JSON.stringify(p.cards);
  for(const turns of [.5,1,1.5,2,3,4]) {
    p.spin.turns=turns;
    const base=spin.layout(p);
    assert.equal(spin.pickup.start(p),6);
    for(let frame=0;frame<=6*p.fps;frame++) {
      const t=frame/p.fps,pose=spin.pose(p,t,base);
      close(pose.phase,-2*Math.PI*turns*t/6);
      close(pose.tilt,0);close(pose.scale,1);
    }
    assert.equal(p.duration,10);
    assert.equal(spin.scene(p,10)[0].slot,3);
    assert.equal(JSON.stringify(p.cards),sources);
  }
});
test('level rings stay centered through the pickup and old animated camera presets remain editable',()=>{
  const p=make();spin.pickup.toggle(p,true,3);
  p.spin.pickup.description='気球の旅';
  for(let frame=0;frame<=p.duration*p.fps;frame++) {
    for(const panel of spin.scene(p,frame/p.fps))close(spin.projectPoint(panel,0,0).y,p.height/2);
  }
  assert.equal(spin.scene(p,p.duration)[0].slot,3);
  Object.assign(p.spin,{motion:'wave',tilt:19});
  const original=JSON.stringify(p);
  const upgraded=model.upgrade(JSON.parse(original));
  assert.equal(JSON.stringify(upgraded),original);
  const base=spin.layout(upgraded);
  close(spin.pose(upgraded,0,base).tilt,19*Math.PI/180);
  close(spin.pose(upgraded,spin.pickup.start(upgraded)/2,base).tilt,-19*Math.PI/180);
});
test('one source fills a complete ring and empty slots never contribute demo images',()=>{
  const p=make();fill(p.cards[2],2);
  assert.deepEqual(spin.sequence(p),{indices:[2],count:20,demo:false});
  assert.ok(spin.scene(p,4).every(q=>q.slot===2));
  fill(p.cards[0],0);fill(p.cards[3],3);model.applyMotionOrder(p,[2,1,3,0]);
  assert.deepEqual(spin.sequence(p),{indices:[2,3,0],count:21,demo:false});
  p.spin.density=0;
  assert.equal(spin.sequence(p).count,3);
  for(const direction of ['left','right']){
    p.spin.direction=direction;
    for(const [i,slot] of [2,3,0].entries()) assert.equal(front(p,p.duration*i/3).slot,slot);
  }
});
test('arc direction, angle and camera tilt are smooth and integer turns loop cleanly',()=>{
  const p=make();p.spin.tilt=19;
  const base=spin.layout(p);
  for(const motion of ['fixed','wave','pulse']) {
    p.spin.motion=motion;p.spin.angle=3;p.spin.turns=2;
    for(const direction of ['left','right']) {
      p.spin.direction=direction;
      const start=front(p,0), next=front(p,.01), last=front(p,p.duration);
      const dx=spin.projectPoint(next,0,0).x-spin.projectPoint(start,0,0).x;
      assert.equal(dx>0,direction==='right');
      start.matrix.forEach((v,i)=>close(v,last.matrix[i]));
      const half=spin.pose(p,p.duration/2,base), quarter=spin.pose(p,p.duration/4,base);
      close(half.tilt,motion==='fixed'?base.tilt:-base.tilt);
      close(quarter.scale,motion==='pulse'?.38:1);
    }
  }
  p.spin.turns=0;p.spin.motion='fixed';assert.deepEqual(spin.scene(p,.1),spin.scene(p,9.9));
});
test('projective mapping preserves 9:16, depth and readable fronts, backs and click locations',()=>{
  const p=make();p.spin.tilt=0;
  const panels=spin.scene(p,0), near=panels.at(-1),far=panels[0];
  function size(q) {
    const [a,b,c]=q.corners;return [b.x-a.x,c.y-b.y];
  }
  for (const q of [near,far]) {
    const [w,h]=size(q);assert.ok(w>0 && h>0);close(w/h,9/16);
  }
  assert.ok(size(near)[0]>2*size(far)[0]);
  p.spin.tilt=26;p.spin.angle=-7;
  for (const q of spin.scene(p,1.3)) {
    for (const [u,v] of [[-.72,-.82],[0,0],[.44,.64]]) {
      const xy=spin.projectPoint(q,u,v), local=spin.localPoint(q,xy.x,xy.y);
      close(u,local.u);close(v,local.v);
    }
    if(q.front)assert.equal(spin.hitTest(p,1.3,spin.projectPoint(q,0,0)),q.slot);
  }
  assert.equal(spin.hitTest(p,0,{x:0,y:0}),-1);
});
test('all supported ring counts stay in frame without focal-length changes',()=>{
  const p=make();
  for(let n=1;n<=12;n++) {
    model.resizeCards(p,n);p.cards.forEach(fill);
    for(const density of [0,12,16,20,24])for (const tilt of [-45,0,19,37]) {
      p.spin.density=density;p.spin.tilt=tilt;
      p.width=n%2?1920:1080;p.height=n%2?1080:1920;
      const base=spin.layout(p);assert.ok(base.items.count>=3);assert.equal(base.items.count%n,0);
      for (const t of [0,1.031,2.5,4.87,7.711]) for (const panel of spin.scene(p,t,base)) {
        for (const {x,y} of panel.corners) assert.ok(x>0 && x<p.width && y>0 && y<p.height);
      }
    }
  }
});
test('cover crop, zoom and X/Y map to the same pixels in preview and the bounded FFmpeg viewport',()=>{
  const p=make(),card=p.cards[0],base=spin.layout(p);
  const native=spin.crop(base,card,1080,1920);
  close(native.x,0);close(native.y,0);close(native.width,1);close(native.height,1);
  for (const source of [{width:4096,height:2160},{width:1080,height:1920},{width:89,height:197}]) {
    for(const [mediaX,mediaY,mediaScale] of [[0,0,100],[12,25,170],[-75,-130,400],[1,-19,45]]) {
      Object.assign(card,{mediaX,mediaY,mediaScale});
      const original=spin.crop(base,card,source.width,source.height),box=viewport(base,card,source);
      const v=box.viewport || {...source,x:0,y:0};
      for(const u of [0,.1,.8,1]) {
        close((original.x+u*original.width)*source.width,v.x+(box.crop.x+u*box.crop.width)*v.width);
        close((original.y+u*original.height)*source.height,v.y+(box.crop.y+u*box.crop.height)*v.height);
      }
      assert.ok(box.size.width<=v.width && box.size.height<=v.height);
      assert.ok(box.size.width<=base.width*1.25+13);
    }
  }
  card.mediaX=3000;
  assert.equal(viewport(base,card,{width:1080,height:1920}),null);
});
test('UHD ring presets preserve the face crop, timing, alpha and saved placement in either orientation',()=>{
  const p=make(),slot=p.cards[0];
  fill(slot,0);
  Object.assign(slot,{mediaX:-16,mediaY:27,mediaScale:156,mediaOffset:3.1});
  spin.pickup.toggle(p,true,0);p.spin.pickup.description='そのまま拡大';
  const original=spin.crop(spin.layout(p),slot,2160,3840);
  const timing=JSON.stringify([p.fps,p.duration,p.spin]);
  for (const [width,height] of [[3840,2160],[1080,1920],[2160,3840],[1920,1080]]) {
    spin.resize(p,width,height);
    assert.deepEqual(model.validate(p),[]);
    const crop=spin.crop(spin.layout(p),slot,2160,3840);
    for(const key in crop)close(crop[key],original[key]);
    assert.equal(p.backgroundMode,'transparent');
    assert.equal(JSON.stringify([p.fps,p.duration,p.spin]),timing);
    assert.equal(slot.mediaOffset,3.1);
    const placement=lib.placementFrom(p,slot.id);
    assert.deepEqual([placement.referenceWidth,placement.referenceHeight],[width,height]);
    const saved=lib.savePreset(lib.create(),{groupId:'main',name:'4K',project:p}).project;
    assert.deepEqual([saved.width,saved.height],[width,height]);
    assert.equal(saved.cards[0].mediaScale,156);
  }
  close(slot.mediaX,-16);close(slot.mediaY,27);
  for(const [width,height] of [[2162,3840],[3840,2162],[2160,3842],[2160,3839]]) {
    assert.ok(model.validate({...p,width,height}).length);
  }
  assert.ok(model.validate({...model.createProject('line'),width:2160,height:3840}).length);
});
test('angling a plane averages fine vertical stripes but keeps horizontal detail',()=>{
  const p=make();p.cards.forEach(fill);
  Object.assign(p,{width:480,height:270});
  const width=120,height=213,pixels=Buffer.alloc(width*height*4);
  for(let y=0,k=0;y<height;y++)for(let x=0;x<width;x++,k+=4){
    pixels[k]=x%2?234:22;pixels[k+1]=128+105*Math.sin((y+.5)*Math.PI/4);pixels[k+3]=255;
  }
  const tex={width,height,pixels,crop:{x:0,y:0,width:1,height:1}};
  const renderer=graphics.create(null,{software:true});
  const input=p.cards.map(()=>tex);
  for (const tilt of [0,14]) {
    p.spin.tilt=tilt;
    let alias=0,detail=0,count=0;
    for(const angle of [-2,-1,0,1,2]) {
      p.spin.angle=angle;
      const data=renderer.frame(p,0,input),side=spin.scene(p,0).find(b=>b.front && b.matrix[2]/b.matrix[8]>p.width/2 &&
        Math.abs(b.depth-Math.cos((54+angle)*Math.PI/180)*Math.cos(tilt*Math.PI/180))<1e-6);
      const q=spin.projectPoint(side,0,0);
      for(let y=Math.floor(q.y)-10;y<q.y+10;y++)for(let x=Math.floor(q.x)-6;x<q.x+6;x++){
        const {u,v}=spin.localPoint(side,x+.5,y+.5);
        if(Math.abs(u)>.76 || Math.abs(v)>.65)continue;
        const i=4*(y*p.width+x);
        alias+=(data[i]/side.shade-128)**2;
        detail+=(data[i+1]/side.shade-128)**2;
        count++;
      }
    }
    assert.ok(count>200);
    assert.ok(Math.sqrt(alias/count)<24,'aliasing at tilt '+tilt+': '+Math.sqrt(alias/count));
    assert.ok(Math.sqrt(detail/count)>48,'detail at tilt '+tilt+': '+Math.sqrt(detail/count));
  }
  renderer.dispose();
});
test('zero-alpha RGB cannot tint a translucent edge, including while enlarging a pickup',()=>{
  const p=make();p.cards.forEach(fill);Object.assign(p,{width:320,height:180});
  spin.pickup.toggle(p,true,0);
  const renderer=graphics.create(null,{software:true});
  const sample=value=>p.cards.map(()=>({width:2,height:1,crop:{x:0,y:0,width:1,height:1},
    pixels:new Uint8Array([235,10,5,255,0,value,value,0])}));
  for(const time of [0,.13,p.duration]) {
    assert.deepEqual(renderer.frame(p,time,sample(255)),renderer.frame(p,time,sample(0)));
  }
  renderer.dispose();
});
test('batch expansion and custom order preserve short durations, source in-points and slot crop',()=>{
  const p=make();p.duration=.5;model.applyMotionOrder(p,[2,0,3,1]);
  p.cards[0].mediaOffset=7;p.cards[1].mediaScale=114;
  const plan=batch.plan(p,12,0),slots=batch.targets(plan,'motion');
  assert.deepEqual(slots,[2,0,3,1,4,5,6,7,8,9,10,11]);
  const result=batch.stage(plan,slots.map(i=>({type:'video',path:'C:/動画/'+i+'.mp4'})),slots).project;
  assert.equal(result.duration,.5);assert.equal(result.cards[0].mediaOffset,7);
  assert.equal(result.cards[1].mediaScale,114);assert.deepEqual(model.validate(result),[]);
  assert.equal(p.cards.length,4);assert.throws(()=>batch.plan(p,13,0));
  model.resizeCards(result,3);assert.deepEqual(model.motionOrder(result),[2,0,1]);
});
test('malformed ring settings fail before starting a render',()=>{
  for(const [key,value] of Object.entries({direction:'back',tilt:46,angle:null,motion:'other',gap:-1,turns:Infinity,density:11,size:'55'})) {
    const p=make();p.spin[key]=value;assert.ok(model.validate(p).length,key);
  }
  const p=make();p.spin=null;assert.ok(model.validate(p).length);
});
test('software rendering resolves near panels over far ones, includes alpha and respects source orientation',()=>{
  const p=make();Object.assign(p,{width:480,height:270,backgroundMode:'transparent'});
  p.cards.forEach(fill);p.spin.tilt=0;
  const inputs=p.cards.map((_,i)=>({width:2,height:2,crop:{x:0,y:0,width:1,height:1},
    pixels:i?Buffer.alloc(16,255):Buffer.from([255,0,0,255,0,255,0,255,0,0,255,255,200,0,200,255])}));
  const renderer=graphics.create(null,{software:true}),data=renderer.frame(p,0,inputs);
  function rgba(u,v) {
    const {x,y}=spin.projectPoint(front(p,0),u,v),i=(Math.floor(y)*p.width+Math.floor(x))*4;
    return Array.from(data.slice(i,i+4));
  }
  assert.equal(data[3],0);assert.deepEqual(rgba(-.7,-.7),[255,0,0,255]);
  assert.deepEqual(rgba(.7,-.7),[0,255,0,255]);assert.deepEqual(rgba(-.7,.7),[0,0,255,255]);
  p.backgroundMode='solid';assert.deepEqual(Array.from(renderer.frame(p,0,inputs).slice(0,4)),[172,95,52,255]);
  renderer.dispose();
});
test('preset sharing stores a repeated video once, restores ring settings and prevents incompatible legacy bundles',async t=>{
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'nolab-spin-'));
  t.after(()=>fs.rm(temp,{recursive:true,force:true}));
  const video=path.join(temp,'垂直.mp4'),file=path.join(temp,'共有.nolab');
  await fs.writeFile(video,'media content preserved');
  const project=make(),state=lib.create(),target=lib.create();
  for(const i of [0,1])Object.assign(project.cards[i],{mediaPath:video,mediaType:'video',mediaOffset:i*1.5});
  Object.assign(project.spin,{angle:-74,motion:'pulse',tilt:-15,turns:.5});
  model.applyMotionOrder(project,[1,0,2,3]);
  const preset=lib.savePreset(state,{name:'リング',groupId:'main',project});
  const placement=lib.placementFrom(project,project.cards[0].id);
  close(placement.frameWidth/placement.frameHeight,9/16);
  const xfer=require('../js/transfer')(lib,model,groups,name=>name.endsWith('.mp4')?'video':'');
  await assert.rejects(xfer.pack(state,'all',file,{legacy:true}),/v0\.41/);
  const packed=await xfer.pack(state,'preset:'+preset.id,file);
  assert.equal(packed.files,1);
  await xfer.unpack(file,path.join(temp,'受取'),fn=>fn(target));
  const restored=target.presets[0].project;assert.deepEqual(restored.spin,project.spin);
  assert.equal(restored.backgroundMode,'transparent');
  assert.equal(restored.backgroundColor,project.backgroundColor);
  assert.equal(restored.cards[1].mediaOffset,1.5);
  assert.equal(restored.cards[0].mediaPath,restored.cards[1].mediaPath);
  assert.deepEqual(await fs.readFile(restored.cards[0].mediaPath),await fs.readFile(video));
  spin.resize(preset.project,2160,3840);
  const vertical=path.join(temp,'縦4K.nolab'),destination=lib.create();
  await assert.rejects(xfer.pack(state,'all',vertical,{legacy:true}),/v0\.46/);
  await xfer.pack(state,'preset:'+preset.id,vertical);
  await xfer.unpack(vertical,path.join(temp,'受取4K'),fn=>fn(destination));
  const ring=destination.presets[0].project;
  assert.deepEqual([ring.width,ring.height],[2160,3840]);
  assert.deepEqual(ring.spin,project.spin);
  const assetsOnly=lib.create();
  const asset=lib.placementFrom(preset.project,preset.project.cards[0].id);
  lib.savePlacement(assetsOnly,{...asset,name:'縦4Kの配置'});
  await assert.rejects(xfer.pack(assetsOnly,'all',path.join(temp,'旧版.nolab'),{legacy:true}),/v0\.46/);
});
