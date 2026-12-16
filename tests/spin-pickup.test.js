'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const spin=require('../js/spin'),pickup=spin.pickup,model=require('../js/model');
const caption=require('../js/spin-caption'),{viewport}=require('../js/spin-export');
const lib=require('../js/library'),groups=require('../js/media-groups');
function make(slot=2) {
  const p=model.createProject('spin');
  pickup.toggle(p,true,slot);
  return p;
}
function near(a,b,epsilon=1e-7) {assert.ok(Math.abs(a-b)<epsilon,a+' != '+b);}
function finish(p) {return pickup.transition(p,p.duration,spin.sequence(p));}
test('enabling appends an ending without changing an existing ring, disabling restores its timing',()=>{
  const old=model.createProject('spin');old.duration=9.35;
  Object.assign(old.spin,{direction:'right',angle:-60,turns:1.35,motion:'pulse'});
  const p=JSON.parse(JSON.stringify(old));
  assert.equal(pickup.enabled(p),false);assert.equal(pickup.transition(p,100),null);
  pickup.toggle(p,true,1);assert.equal(p.duration,13.35);assert.equal(pickup.start(p),9.35);
  for (const t of [0,.16,5.4,9.349,9.35])assert.deepEqual(spin.scene(old,t),spin.scene(p,t));
  p.spin.pickup.description='残したい説明文';
  pickup.toggle(p,false);assert.equal(p.duration,old.duration);
  assert.deepEqual(spin.scene(old,8),spin.scene(p,8));
  pickup.toggle(p,true);assert.equal(p.spin.pickup.description,'残したい説明文');
  assert.equal(p.spin.pickup.slot,1);assert.equal(p.duration,13.35);
  pickup.setTiming(p,4.2,2.65);assert.equal(p.duration,6.85);assert.equal(pickup.start(p),4.2);
  assert.deepEqual(model.validate(p),[]);
});
test('both rotation directions stop on the next physical instance, even with duplicates and custom order',()=>{
  for (let n=1;n<=12;n++) {
    const p=make(0);model.resizeCards(p,n);
    const reversed=Array.from({length:n},(_,i)=>n-1-i);model.applyMotionOrder(p,reversed);
    for (const direction of ['left','right']) for (const density of [0,20]) for(const angle of [-179,0,65.3]) {
      Object.assign(p.spin,{angle,direction,density,turns:1.3,tilt:-22});
      const seq=spin.sequence(p),dir=direction==='left'?-1:1;
      for(let i=0;i<n;i++){
        p.spin.pickup.slot=i;
        const last=finish(p),all=spin.scene(p,p.duration);
        assert.equal(seq.indices[last.index%n],i);
        assert.equal(all.length,1);assert.equal(all[0].slot,i);assert.equal(all[0].opacity,1);
        assert.ok(last.turn*dir>=0 && last.turn*dir<Math.PI*2*n/seq.count+1e-7);
        const theta=angle*Math.PI/180+dir*(2*Math.PI*p.spin.turns-2*Math.PI*last.index/seq.count)+last.turn;
        near(Math.cos(theta),1);
        near(all[0].depth,1);assert.equal(all[0].front,true);
        assert.equal(spin.hitTest(p,p.duration,{x:p.width/2,y:p.height/2}),i);
      }
    }
  }
});
test('empty slots never enter the selection and removing a chosen slot retains the notes',()=>{
  const p=make(3);
  p.cards[1].mediaType='image';p.cards[3].mediaType='video';
  p.spin.pickup.description='雪山';
  assert.equal(finish(p).slot,3);
  p.cards[3].mediaType='';assert.equal(finish(p).slot,1);
  model.resizeCards(p,2);
  assert.equal(pickup.enabled(p),false);assert.equal(p.duration,10);
  assert.equal(p.spin.pickup.description,'雪山');assert.deepEqual(model.validate(p),[]);
});
test('level, lift, fade and caption progress monotonically without a jump or a mirrored frame',()=>{
  for(const dir of ['left','right'])for(const turns of [0,1,3.45]){
    const p=make(1);p.spin.direction=dir;p.spin.turns=turns;p.spin.tilt=43;
    p.spin.pickup.description='写真の説明';
    const items=spin.sequence(p),start=pickup.start(p),end=finish(p);
    const previous={turn:0,level:0,lift:0,fade:0,copy:0};
    for(let k=0;k<=110;k++){
      const time=start+end.seconds*k/100;
      const state=pickup.transition(p,time,items);
      for(const key in previous){
        const value=Math.abs(state[key]);
        assert.ok(value>=previous[key]-1e-8,key);previous[key]=value;
      }
      if(state.lift){
        assert.equal(state.level,1);
        const selected=spin.scene(p,time).at(-1);
        assert.equal(selected.slot,1);assert.equal(selected.opacity,1);
        const [a,b,c]=selected.corners;
        assert.ok(b.x>a.x && c.y>b.y);near((b.x-a.x)/(c.y-b.y),9/16);
        assert.equal(spin.hitTest(p,time,spin.projectPoint(selected,0,0)),1);
      }
      if(state.copy>0)assert.ok(state.lift>0);
    }
    for(const key of ['level','lift','fade','copy'])assert.equal(previous[key],1);
  }
});
test('title or description alone places the selected source beside or above the text, blanks center it',()=>{
  const p=make();
  for(const [width,height] of [[1920,1080],[1080,1920],[960,960],[960,720],[3840,2160],[1080,2160]]){
    Object.assign(p,{width,height});
    for(const [title,description] of [['のみ',''],['','1行目\n2行目'],['　',' \n']]){
      Object.assign(p.spin.pickup,{title,description});
      const f=pickup.layout(p),q=spin.scene(p,p.duration)[0];
      near(f.width/f.height,9/16);
      near(q.corners[0].x,f.x-f.width/2);near(q.corners[2].y,f.y+f.height/2);
      for (const {x,y} of q.corners)assert.ok(x>=0 && y>=0 && x<=width && y<=height);
      if(!title.trim()&&!description.trim()){
        near(f.x,width/2);near(f.y,height/2);assert.equal(f.box,null);
      } else {
        assert.ok(f.box.x+f.box.width<width && f.box.y+f.box.height<height);
        assert.ok(width>height?f.x+f.width/2<f.box.x:f.y+f.height/2<f.box.y);
        assert.equal(spin.hitTest(p,p.duration,{x:f.box.x,y:f.box.y}),-1);
      }
    }
  }
});
test('the selected clip retains the same source crop and gets enough decoded pixels for expansion',()=>{
  const p=make(0),base=spin.layout(p);
  const card=p.cards[0],source={width:2160,height:3840};
  Object.assign(card,{mediaScale:125,mediaX:-25,mediaY:8});
  const f=pickup.layout(p),small=viewport(base,card,source),big=viewport(base,card,source,f.width);
  assert.deepEqual(small.viewport,big.viewport);assert.deepEqual(small.crop,big.crop);
  assert.ok(big.size.width>small.size.width);
  assert.ok(big.size.width*big.crop.width>=f.width);
});
test('a video replay starts at the first settled frame while images are unaffected',()=>{
  const p=make(1);
  p.cards[1].mediaType='video';
  assert.equal(pickup.restartFrame(p,finish(p)),Infinity);
  p.spin.pickup.restart=true;
  for(const fps of [1,10,24,30,60,120]){
    for(const duration of [1.5,1.7,4,5.5]){
      p.fps=fps;
      pickup.setTiming(p,.5,duration);
      const mark=pickup.restartFrame(p,finish(p));
      assert.ok(mark<Math.ceil(p.duration*fps));
      assert.equal(pickup.transition(p,mark/fps,spin.sequence(p)).copy,1);
      const before=pickup.transition(p,(mark-1)/fps,spin.sequence(p));
      assert.ok(!before || before.copy<1);
    }
  }
  p.cards[1].mediaType='image';assert.equal(pickup.restartFrame(p,finish(p)),Infinity);
});
test('the caption preserves manual breaks, combines kana, wraps punctuation and fits long text',()=>{
  const ctx={measureText(s) {return {width:Array.from(s).length*10};}};
  assert.deepEqual(caption.wrap(ctx,'春の空\r\n\r\n次の行',80),['春の空','','次の行']);
  assert.deepEqual(caption.wrap(ctx,'あいうえ。',40),['あいう','え。']);
  assert.deepEqual(caption.wrap(ctx,'🏔️か\u3099た',20),['🏔️','か\u3099','た']);
  const settings={title:'見出し'.repeat(16),description:Array(12).fill('あ'.repeat(19)).join('\n'),
    titleFont:'躍動',descriptionFont:'明朝'};
  const printed=caption.typeset(ctx,settings,338);
  assert.ok(printed.height<338);assert.ok(printed.rows.every(row=>row.y>=0 && row.y<printed.height));
  assert.match(printed.rows[0].font,/躍動/);assert.match(printed.rows.at(-1).font,/明朝/);
  assert.equal(printed.rows.map(r=>r.text).join(''),settings.title+settings.description.replace(/\n/g,''));
});
test('invalid timings, text and font names are caught before export without touching legacy files',()=>{
  for(const [key,value] of Object.entries({enabled:1,slot:4,duration:1.49,title:'1\n2',description:'稿'.repeat(241),
    titleFont:'\0',descriptionFont:'x'.repeat(129),restart:'no'})) {
    const p=make();p.spin.pickup[key]=value;assert.ok(model.validate(p).length,key);
  }
  const p=make();p.duration=4.49;assert.ok(model.validate(p).length);
  pickup.setTiming(p,200,4);assert.equal(p.duration,120);assert.deepEqual(model.validate(p),[]);
  p.spin.pickup.description=Array(13).fill('文').join('\n');assert.ok(model.validate(p).length);
  pickup.toggle(p,false);assert.deepEqual(model.validate(p),[]);
  delete p.spin.pickup;assert.deepEqual(model.validate(model.upgrade(p)),[]);
  assert.equal(p.spin.pickup,undefined);
});
test('preset, JSON and lossless PC sharing preserve the target, timing, fonts and line breaks',async t=>{
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'nolab-pickup-'));
  t.after(()=>fs.rm(temp,{recursive:true,force:true}));
  const video=path.join(temp,'気球.mp4'),file=path.join(temp,'旅.nolab');
  await fs.writeFile(video,'compressed losslessly');
  const project=make(2),state=lib.create(),target=lib.create();
  for(const i of [0,2]) Object.assign(project.cards[i],{mediaPath:video,mediaType:'video',mediaOffset:i*.5});
  pickup.setTiming(project,6,4.7);
  Object.assign(project.spin.pickup,{title:'旅',description:'朝日と\n山々',titleFont:'Yu Gothic',descriptionFont:'Meiryo',restart:true});
  model.applyMotionOrder(project,[2,0,1,3]);
  const preset=lib.savePreset(state,{name:'1本を紹介',groupId:'main',project});
  const copy=model.upgrade(JSON.parse(JSON.stringify(project)));
  assert.deepEqual(copy.spin,project.spin);assert.deepEqual(model.validate(copy),[]);
  const xfer=require('../js/transfer')(lib,model,groups,name=>name.endsWith('.mp4')?'video':'');
  await assert.rejects(xfer.pack(state,'all',file,{legacy:true}),/v0\.42/);
  assert.equal((await xfer.pack(state,'preset:'+preset.id,file)).files,1);
  await xfer.unpack(file,path.join(temp,'受取'),fn=>fn(target));
  const restored=target.presets[0].project;
  assert.deepEqual(restored.spin,project.spin);assert.equal(finish(restored).slot,2);
  assert.equal(restored.duration,10.7);assert.equal(restored.cards[2].mediaOffset,1);
  assert.deepEqual(await fs.readFile(restored.cards[2].mediaPath),await fs.readFile(video));
});
