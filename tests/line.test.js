'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs/promises'),os=require('node:os');
const chart=require('../js/line-chart'),model=require('../js/model'),library=require('../js/library');
const renderer=require('../js/render'),output=require('../js/line-export');
const project=()=>library.baseProject('line');
const entries=values=>values.map((value,i)=>({label:String(i+1),value}));

test('the line template works without media and never changes older template settings',()=>{
  const p=project();
  assert.equal(p.mode,'line');assert.equal(p.fps,60);
  assert.deepEqual(model.activeCards(p),[]);assert.deepEqual(model.motionOrder(p),[]);
  assert.deepEqual(model.validate(p),[]);
  assert.ok(renderer.buildArgs(p,path.resolve('グラフ.mov')).includes('pipe:0'));
  p.line.points[0].value=-10;
  assert.equal(project().line.points[0].value,18);
  assert.equal('line' in model.createProject('cards'),false);
  assert.deepEqual(model.upgrade(JSON.parse(JSON.stringify(p))).line,p.line);
  const updated=model.setMode(model.createProject('cards'),'line');
  assert.deepEqual(updated.line,chart.defaults());
  assert.deepEqual(model.validate(updated),[]);
});

test('spreadsheet input preserves order, Japanese, grouped digits, decimals and quoted CSV cells',()=>{
  assert.deepEqual(chart.parse('\ufeff日付\t得点\r\n１日目\t１，２００\r\n２日目\t−４２．７５\r\n'),
    [{label:'１日目',value:1200},{label:'２日目',value:-42.75}]);
  assert.deepEqual(chart.parse('項目名,数値\n"赤、青,緑","12,345.678"\n"A ""B""",+.2\n'),
    [{label:'赤、青,緑',value:12345.678},{label:'A "B"',value:.2}]);
  assert.deepEqual(chart.parse(' 0 \n\n -1 \r\n +500.001\n'),entries([0,-1,500.001]));
  assert.deepEqual(chart.parse('Label,Value\n'+Array.from({length:24},(_,i)=>(i+1)+','+i).join('\n')),entries(Array.from({length:24},(_,i)=>i)));
  assert.equal(chart.format(-4000.8),'-4,000.8');
  assert.equal(chart.format(-.00001),'0');
  assert.equal(chart.format(12.5,3,true),'12.500');
  assert.equal(chart.numberOf('999,999,999'),999999999);
  for(const bad of ['', '1,00','-','1.0001','12 pt','3e3','Infinity', '0x20','1000000000'])assert.equal(chart.numberOf(bad),null);
});

test('malformed tables fail as a whole without truncating or skipping a bad row',()=>{
  for(const bad of ['1', 'a,1\nb', 'a,1\nb,', 'a,1,2\nb,3,4', 'a,1\nb,1"2"3','a,1\nb,"2"3', 'a,1\n"b,2', 'X'.repeat(33)+',12\nb,29',
    '数値\n1','1\n'.repeat(25),'a,3\nb,1.1234','a,12\nb,\\N', ' '.repeat(17000)])assert.throws(()=>chart.parse(bad));
  assert.throws(()=>chart.parse('a,12\nb,?\nc,34'),/2行目/);
});

test('incompatible text, color, payloads and timings cannot reach the encoder',()=>{
  for (const change of [{unit:'a'.repeat(13)},{title:'a\nb'},{font:'a\tb'},{titleFont:'a'.repeat(129)},
    {color:'#fff'},{ink:'red'},{weight:0},{weight:Infinity},{motion:'other'},{scale:2},
    {area:1},{values:null},{counter:'off'},{grid:undefined},{start:-.1},{start:5,seconds:2},{seconds:.09},
    {points:null},{points:entries([1])},{points:entries(Array(25).fill(3))},{points:entries([0,NaN])},
    {points:[null,{}]},{points:entries([.0001,1])},{points:entries([-1000000000,0])}]) {
    const p=project();Object.assign(p.line,change);
    assert.ok(model.validate(p).length,JSON.stringify(change));
    assert.throws(()=>renderer.buildArgs(p,path.resolve('invalid.mov')));
  }
});

test('zero and fitted axes include all values, handle flat lines, signs and near-equal extremes',()=>{
  for(const scale of ['fit','zero'])for(const values of [[0,0],[23,23],[-3,-3],[-50,4.1,75.3],
    [-400,-10],[-.001,0],[.001,.002],[999999998.999,999999999],[-123456789.999,-123456789.998],[1,-999999999]]) {
    const a=chart.domain({scale,points:entries(values)});
    assert.ok(a.low<=Math.min(...values) && a.high>=Math.max(...values),JSON.stringify({values,a}));
    assert.ok(a.high>a.low && a.ticks.length>=2 && a.ticks.length<=7);
    assert.ok(a.ticks.every((tick,i)=>Number.isFinite(tick) && (i===0 || tick>a.ticks[i-1])));
    if (scale==='zero')assert.ok(a.low<=0 && a.high>=0);
  }
});

test('the moving head follows the segments exactly and both speed modes settle at the last point',()=>{
  const p=project();
  Object.assign(p.line,{start:1,seconds:3,points:entries([10,40,-20,25]),motion:'linear'});
  for(const [t,value] of [[0,10],[1,10],[1.5,25],[2,40],[2.5,10],[3,-20],[3.5,2.5],[4,25],[6,25]]){
    assert.equal(chart.cursor(p,t).value,value);
  }
  for(const motion of ['ease','linear']){
    p.line.motion=motion;
    let last=0;
    for(let i=0;i<361;i++){
      const c=chart.cursor(p,i/60);
      assert.ok(c.progress>=last && c.progress<=1);
      const y=p.line.points[c.i].value,z=(p.line.points[c.i+1]||p.line.points[c.i]).value;
      assert.ok(c.value>=Math.min(y,z)-1e-8 && c.value<=Math.max(y,z)+1e-8);
      last=c.progress;
    }
    assert.deepEqual(chart.cursor(p,1),chart.cursor(p,0));
    assert.equal(chart.cursor(p,6).finish,1);
  }
});

test('timing edits respect 120 seconds, a short clip still exports its final point',()=>{
  const p=project();
  chart.setTiming(p,'start',2.1);assert.equal(p.duration,6.6);
  chart.setTiming(p,'seconds',119);assert.equal(p.duration,120);
  chart.setTiming(p,'start',120);assert.equal(p.line.start,2.1);
  p.duration=.5;chart.setTiming(p,'duration',p.duration);
  assert.equal(p.line.start,.4);assert.equal(p.line.seconds,.1);
  for(const fps of [24,25,30,50,60]) {
    p.fps=fps;const last=(Math.ceil(p.duration*fps)-1)/fps;
    assert.equal(chart.cursor(p,last).finish,1);
    assert.equal(chart.cursor(p,last).value,92);
    assert.equal(chart.cursor(p,.399).progress,0);
    assert.deepEqual(model.validate(p),[]);
  }
});

test('the MOV plan reuses only static holds without skipping any animated frame',()=>{
  const p=project();p.duration=7.013;p.line.start=.6;
  const plan=output.framePlan(p);
  assert.equal(plan.timeline.length,Math.ceil(p.duration*p.fps));assert.ok(plan.draw.length<plan.timeline.length);
  plan.timeline.forEach((j,i)=>{
    const original=chart.cursor(p,i/p.fps),drawn=chart.cursor(p,plan.draw[j]/p.fps);
    assert.deepEqual(original,drawn);
  });
});

test('saved chart, fonts and data travel in a group without external media',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'graph-share-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const file=path.join(dir,'成績.nolab');
  const original=library.create(),target=library.create(),p=project();
  Object.assign(p.line,{title:'一週間の推移',font:'メイリオ',titleFont:'游ゴシック',unit:'件',points:entries([-50,20.5,2])});
  const group=library.addGroup(original,'日別');
  library.savePreset(original,{groupId:group.id,name:'成績',project:p});
  const transfer=require('../js/transfer')(library,model,require('../js/media-groups'),()=>null);
  await assert.rejects(transfer.pack(original,'all',file,{legacy:true}),/v0\.45/);
  await transfer.pack(original,{groupIds:[group.id]},file);
  const result=await transfer.unpack(file,dir,fn=>fn(target));
  assert.equal(result.files,0);assert.deepEqual(target.presets[0].project,p);
  assert.equal(target.groups.find(g=>g.id===target.presets[0].groupId).name,'日別');
});
