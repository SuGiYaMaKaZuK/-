'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const model=require('../js/model'),score=require('../js/scoreboard'),lib=require('../js/library');
const batch=require('../js/media-batch'),render=require('../js/render');
const project=()=>model.createProject('score');

test('left movie preset uses the 1080p aperture, four editable lines and one empty slot',()=>{
  const p=project();
  assert.deepEqual(model.validate(p),[]);
  assert.deepEqual([p.width,p.height,p.duration,p.fps,p.backgroundMode,p.backgroundColor],[1920,1080,5,60,'solid','#000000']);
  assert.deepEqual(score.layout(p).video,{x:70,y:209,width:1080,height:605});
  assert.deepEqual([score.layout(p).left,score.layout(p).right,score.layout(p).top],[1174,1892,260]);
  assert.deepEqual(p.score.rows.map(r=>r.label),['総勝利数','勝利数','','']);
  assert.ok(p.score.rows.every(r=>r.value==='221勝'));
  assert.equal(model.activeCards(p).length,1);
  assert.equal(batch.capacity(p),1);assert.deepEqual(batch.labels(p),['左の動画']);
  assert.throws(()=>batch.plan(p,2),/1点/);
  p.score.rows[0].value='2勝';assert.equal(project().score.rows[0].value,'221勝');
  const old=model.createProject('quad');
  assert.ok(!('score' in model.upgrade(old)));
  model.setMode(old,'score');
  assert.deepEqual(model.activeCards(old),[old.cards[0]]);
  assert.deepEqual(old.score,score.defaults());
  assert.equal(model.validate(old).length,0);
});

test('clip boundaries and the text column never intersect at different output sizes',()=>{
  const p=project();
  for(const [x,y,ok] of [[70,209,true],[1149,813,true],[1150,813,false],[69,209,false],[72,208,false],[72,814,false]]){
    assert.equal(score.hit(p,{x,y}),ok);
  }
  Object.assign(p.cards[0],{mediaX:-75,mediaY:39});
  score.resize(p,3840,2160);
  assert.deepEqual(score.layout(p).video,{x:140,y:418,width:2160,height:1210});
  assert.deepEqual([p.cards[0].mediaX,p.cards[0].mediaY],[-150,78]);
  score.resize(p,1920,1080);
  assert.deepEqual([p.cards[0].mediaX,p.cards[0].mediaY],[-75,39]);
  for(const [w,h] of [[3840,2160],[1920,1080],[1280,720],[1080,1080],[1080,1920],[640,360]]){
    score.resize(p,w,h);
    for(const width of score.bounds.width)for(const left of score.bounds.left)for(const shift of score.bounds.shift){
      Object.assign(p.score,{width,left,shift});
      const {video:v,scale,x,left:cut,right}=score.layout(p);
      assert.ok(v.y>=0 && v.y+v.height<=h && v.x>=0 && v.x+v.width<cut*scale+x && cut<right);
    }
  }
});

test('source scaling keeps proportions, supports contain, and uses output pixels for pan',()=>{
  const p=project();
  assert.deepEqual(score.mediaRect(p,1920,1080),{x:0,y:-1,width:1080,height:608});
  assert.deepEqual(score.mediaRect(p,1080,1920),{x:0,y:-657,width:1080,height:1920});
  p.score.fit='contain';
  assert.deepEqual(score.mediaRect(p,1080,1920),{x:370,y:0,width:340,height:605});
  Object.assign(p.cards[0],{mediaScale:200,mediaX:12,mediaY:-9});
  assert.deepEqual(score.mediaRect(p,1080,1920),{x:212,y:-311,width:681,height:1210});
});

test('invalid table, font and geometric settings are rejected before render or restore',()=>{
  const p=project(),bad=[{mode:'wrong'},{align:'up'},{fit:'stretch'},{color:'#bad'},{valueColor:'red'},
    {rows:null},{rows:[]},{rows:[{}]},{rows:Array(3)},{rows:Array(11).fill({label:'a',value:'b'})},
    {rows:[{label:'a\nb',value:'3'}]},{rows:[{label:'abc',value:'a'.repeat(49)}]},
    {font:9},{font:'a\0b'},{message:'あ'.repeat(601)},{message:'\0'},{delimiter:'12345'}];
  for(const [key,[low,high]] of Object.entries(score.bounds)){
    bad.push({[key]:low-1},{[key]:high+1},{[key]:low+.5},{[key]:NaN});
  }
  for(const patch of bad){
    p.score={...score.defaults(),...patch};
    assert.ok(model.validate(p).length,JSON.stringify(patch));
  }
  p.score=null;
  assert.ok(model.validate(p).length);
  assert.throws(()=>render.buildArgs(p,'/tmp/test.mov'),/動画＋テキスト/);
  p.score={...score.defaults(),rows:[{label:'',value:''}],delimiter:'',message:''};
  assert.deepEqual(model.validate(p),[]);
});

test('manual line breaks, composed kana, empty lines and optional font loading',()=>{
  const p=project(),c={measureText:t=>({width:Array.from(t).length*100})};
  assert.deepEqual(score.wrap(c,'テスト。\r\n\nか\u3099くせい',300),['テスト。','','がくせ','い']);
  assert.deepEqual(score.wrap(c,'A🎬B',200),['A🎬','B']);
  assert.ok(score.needsFont(p));assert.ok(score.face(p.score,72).includes(score.fontAlias));
  p.score.font='游明朝';assert.ok(!score.needsFont(p));
  assert.match(score.face(p.score,72),/游明朝/);
  p.score.font=score.fontName;assert.ok(score.needsFont(p));
  p.score.mode='text';p.score.message=' ';assert.ok(!score.needsFont(p));
  p.score.mode='table';p.score.rows=[{label:'',value:' '}];assert.ok(!score.needsFont(p));
  assert.ok(!score.needsFont(model.createProject('time')));
});

test('a replacement resets the playhead without moving the clip or modifying the saved score',()=>{
  const p=project(),library=lib.create();
  const video=path.resolve('元の試合.mp4'),next=path.resolve('新規.mp4');
  Object.assign(p.cards[0],{mediaPath:video,mediaType:'video',mediaX:39,mediaY:-51,mediaScale:135,mediaOffset:14.825});
  Object.assign(p.score,{width:900,mode:'text',message:'試合\nハイライト'});
  const plan=batch.plan(p,1);
  const apply=file=>batch.stage(plan,[{path:file,type:'video'}],[0]).project;
  assert.equal(apply(video).cards[0].mediaOffset,14.825);
  const replacement=apply(next);
  assert.equal(replacement.cards[0].mediaOffset,0);
  assert.equal(replacement.cards[0].mediaScale,135);
  assert.equal(p.cards[0].mediaOffset,14.825);
  assert.deepEqual(p.score,replacement.score);
  const asset=lib.placementFrom(p,p.cards[0].id);
  assert.deepEqual([asset.frameWidth,asset.frameHeight],[900,504]);
  const entry=lib.savePreset(library,{name:'試合',project:p,groupId:'main'});
  p.score.rows[0].label='上書き';p.score.message='';
  assert.equal(entry.project.score.rows[0].label,'総勝利数');
  assert.equal(entry.project.score.message,'試合\nハイライト');
  assert.deepEqual(model.validate(entry.project),[]);
});

test('the encoder receives a finite text plate and a direct video path, never the user copy',t=>{
  const fs=require('node:fs'),os=require('node:os');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nolab-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const p=project(),file=path.join(dir,'a b (sample).mp4');
  fs.writeFileSync(file,'test');
  p.score.mode='text';p.score.message='[0:v]evil%:書き出し';
  Object.assign(p.cards[0],{mediaPath:file,mediaType:'video',mediaOffset:3.412});
  const args=render.buildArgs(p,path.resolve('out.mov'),[{width:1920,height:1080,frameRate:30}]);
  assert.equal(args[args.indexOf('-ss')+1],'3.412');
  assert.ok(args.includes('-noaccurate_seek'));assert.ok(args.includes('-an'));
  assert.equal(args.filter(arg=>arg===file).length,1);
  assert.equal(args.filter(arg=>arg==='pipe:0').length,1);
  const graph=args[args.indexOf('-filter_complex')+1];
  assert.ok(!args.join(' ').includes('evil'));
  assert.match(graph,/size=1:start=0/);assert.match(graph,/trim=end_frame=300/);
  assert.match(graph,/overlay=x=70:y=209/);assert.match(graph,/lanczos/);
  assert.doesNotMatch(graph,/drawtext|guide/);
});

test('select the exact label or figure in the preview at HD, UHD and shifted scales',()=>{
  const p=project();
  assert.deepEqual(score.cellAt(p,{x:1250,y:296}),{index:0,column:'label'});
  assert.deepEqual(score.cellAt(p,{x:1820,y:556}),{index:3,column:'value'});
  score.resize(p,3840,2160);p.score.textY=-70;
  assert.deepEqual(score.cellAt(p,{x:3470,y:(469-70)*2}),{index:2,column:'value'});
  p.score.mode='text';assert.equal(score.cellAt(p,{x:3470,y:780}),null);
});
