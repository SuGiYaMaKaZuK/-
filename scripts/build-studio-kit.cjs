'use strict';
// Optional installer sample. All images are drawn here at source resolution.
// Usage: node scripts/build-studio-kit.cjs <new .nolab path>
const path=require('node:path'),os=require('node:os'),fs=require('node:fs/promises');
const {createCanvas}=require('@napi-rs/canvas');
const Model=require('../js/model'),Lib=require('../js/library'),Scenes=require('../js/studio-scenes');
const {landscape,rect,circle,poly,line}=require('../js/studio-art');
const share=require('../js/transfer')(Lib,Model,require('../js/media-groups'),()=> 'image');
const mint='#60f4c3',yellow='#ffcf56',blue='#699eff';
function token(){
  const canvas=createCanvas(512,512),c=canvas.getContext('2d');
  // Winged compass, drawn on transparent pixels.
  for(let side=0;side<2;side++){
    c.save();
    if(side){c.translate(512,0);c.scale(-1,1);}
    poly(c,mint,23,152,174,160,239,246,90,233);
    poly(c,'#1896a0',90,247,216,258,245,320,143,305);
    poly(c,'#edfdfc',35,161,169,168,187,184,59,185);
    c.restore();
  }
  poly(c,'#0c162e',256,40,387,219,256,468,125,219);
  poly(c,'#fff6bd',256,61,372,220,256,294,140,220);
  poly(c,yellow,256,61,372,220,256,294);
  poly(c,'#ffb93b',140,220,256,294,256,437);
  poly(c,'#ff7c46',372,220,256,294,256,437);
  poly(c,'#06132c',256,127,318,218,256,266,194,218);
  circle(c,256,208,19,'#fff');
  return canvas;
}
function level(night,badge){
  const canvas=createCanvas(1920,1080),c=canvas.getContext('2d');
  landscape(c,0,0,1920,1080,night);
  rect(c,65,873,388,132,'#07152cdd',25);
  c.drawImage(badge,78,884,105,105);
  c.fillStyle='#f4ffff';c.font='800 32px sans-serif';c.fillText('LV.  12',193,930);
  rect(c,193,950,225,16,'#45506b',7);
  rect(c,193,950,night?106:187,16,mint,7);
  for(const x of [725,848,990]){
    const y=x===848?609:675;
    poly(c,'#ffce3a',x,y-30,x+18,y,x,y+30,x-18,y);
    poly(c,'#fff8bf',x,y-30,x,y+30,x-18,y);
  }
  for(const d of [-1,1])line(c,1181,512,1181+d*23,489,7,'#fef8ad');
  return canvas;
}
const examples=[
  ['プレイヤー名',3.5,{name:'アオイ',role:'探索チーム',tag:'PLAYER 01',size:125},['badge']],
  ['ステージ開始',2.7,{number:'03',title:'湖畔のキャンプ',subtitle:'赤い旗の場所を見つけよう',tag:'STAGE',accent:yellow,shade:65},['night']],
  ['目印を示す',3.5,{title:'ここがゴール',detail:'赤い旗まで進もう',radius:7,accent:yellow}],
  ['攻略ズーム',3.5,{zoom:2.5,tag:'GOAL',radius:20,accent:mint},['day']],
  ['昼と夜を比較',4,{before:'昼のステージ',after:'夜のステージ',travel:'return',direction:'right'},['day','night']],
  ['右上に残り5秒',5,{title:'残り時間',size:57,format:'tenths',anchor:'tr',accent:mint}],
  ['攻略字幕',6,{script:'湖の奥に、赤い旗が見えます。'+'\n'+'コインを集めて、'+'\n'+'ゴールを目指そう！',style:'panel',accent:yellow}],
  ['4人のスコア',4.5,{title:'チームの獲得ポイント',count:4,name0:'アオイ',name1:'ハル',name2:'ユウ',name3:'ナギ',score0:2460,score1:2180,score2:1940,score3:1660,accent:mint,motionOrder:[3,2,1,0]}],
  ['縦のハイライト',4,{headline:'今回のベストシーン',footer:'全コインを回収できる？',height:32,accent:yellow},['day']],
  ['次のステージへ',1.2,{title:'NEXT STAGE',subtitle:'次のステージへ',accent:blue,tilt:-18},['badge']]
];
async function build(file){
  const state=Lib.create(),temp=await fs.mkdtemp(path.join(os.tmpdir(),'nolab-kit-'));
  const badge=token(),images={badge,day:level(false,badge),night:level(true,badge)};
  state.groups[0].name='実況サンプル';
  try {
    for(const [name,image] of Object.entries(images))await fs.writeFile(path.join(temp,name+'.png'),image.toBuffer('image/png'));
    for(const [i,mode] of Model.studio.modes.entries()){
      const [name,duration,settings,media=[]]=examples[i];
      const p=Model.createProject(mode);
      p.duration=duration;Object.assign(p[mode],settings);
      p.cards.forEach((card,j)=>{
        card.id='example-'+mode+'-'+j;
        if(media[j])Object.assign(card,{mediaType:'image',mediaPath:path.join(temp,media[j]+'.png'),name:media[j]+'.png'});
      });
      p.highlight.layers.forEach((layer,j)=>{layer.id='layer-'+j;});
      const thumb=createCanvas(320,180),c=thumb.getContext('2d');
      rect(c,0,0,320,180,'#242d43');
      const k=Math.min(320/p.width,180/p.height);
      c.translate((320-p.width*k)/2,(180-p.height*k)/2);c.scale(k,k);
      Scenes.draw(c,p,Model.studio.sampleTime(p),media.map(key=>images[key]),createCanvas);
      const thumbnail='data:image/jpeg;base64,'+thumb.toBuffer('image/jpeg',87).toString('base64');
      const record=Lib.savePreset(state,{groupId:'main',name:String(i+1).padStart(2,'0')+' '+name,project:p,thumbnail});
      record.id='game-'+mode;
    }
    await share.pack(state,'group:main',file);
    console.log('Generated',path.basename(file),(await fs.stat(file)).size,'bytes');
  }finally{await fs.rm(temp,{recursive:true,force:true});}
}
if(!process.argv[2] || !process.argv[2].endsWith('.nolab'))throw new Error('出力する .nolab のファイル名を指定してください。');
build(path.resolve(process.argv[2])).catch(e=>{console.error(e);process.exitCode=1;});
