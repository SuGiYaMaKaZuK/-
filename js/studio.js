(function (root, factory) {
  'use strict';
  const api = factory(root.CardFonts || require('./fonts'), root.CardMotionOrder || require('./motion-order'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.CardStudio = api;
}(typeof window !== 'undefined' ? window : this, function (fonts, order) {
  'use strict';

  const text = (key, label, value, max = 60) => ({key,label,value,max,type:'text'});
  const num = (key, label, value, min, max, step = 1) => ({key,label,value,min,max,step,type:'number'});
  const select = (key, label, value, choices) => ({key,label,value,choices,type:'select'});
  const color = (key, label, value) => ({key,label,value,type:'color'});
  const font = {key:'font',label:'フォント',value:'',max:128,type:'font'};
  const xy = (x, y) => [num('x','横位置（%）',x,0,100,.1),num('y','縦位置（%）',y,0,100,.1)];
  const direction = {right:'左から右',left:'右から左',down:'上から下',up:'下から上'};
  const line = (key,label,value,max=120) => ({key,label,value,max,type:'textarea'});
  const entry = (key,label,value) => select(key,label,value,{in:'登場のみ',both:'登場と退場',none:'動きなし'});
  const tools = {
    nameplate:{
      name:'名前テロップ',group:'文字',duration:4,accent:'#55e1c2',media:['アイコン'],sample:.44,
      help:'名前・肩書きと丸いアイコンを映像の上に表示',tags:'ネーム 肩書き 紹介 ネームプレート lower third 人物',
      fields:[text('name','名前','春野 アオイ'),text('role','肩書き','動画クリエイター'),text('tag','ラベル','GUEST',24),
        select('anchor','表示位置','bl',{bl:'左下',br:'右下',tl:'左上',tr:'右上',bc:'下中央'}),
        num('size','大きさ（%）',100,40,180),entry('motion','動き','both')]
    },
    chapter:{
      name:'チャプター扉',group:'文字',duration:3,accent:'#ffae69',media:['背景'],sample:.46,
      help:'章番号と見出しを順に見せる区切り画面',tags:'見出し タイトル 章 扉 オープニング title chapter',
      fields:[text('number','章番号','01',6),text('tag','ラベル','CHAPTER',30),line('title','見出し','旅のはじまり'),
        text('subtitle','サブタイトル','最初の目的地へ'),num('shade','背景の暗さ（%）',48,0,95),entry('motion','動き','both')]
    },
    pointer:{
      name:'注目ポイント',group:'解説',duration:4,accent:'#fcda59',media:[],sample:.4,
      help:'プレビューで指した位置に線と注釈を表示',tags:'矢印 注釈 解説 強調 囲み point callout',
      fields:[text('title','注釈','ここに注目'),text('detail','補足','このマークが目印'),
        select('side','線を伸ばす方向','auto',{auto:'自動',left:'左へ',right:'右へ'}),num('radius','円の半径（%）',5,1,28,.5),
        ...xy(60.6,62.4),num('shade','周囲の暗さ（%）',23,0,90),entry('motion','動き','both')]
    },
    loupe:{
      name:'拡大ルーペ',group:'解説',duration:4,accent:'#70eaff',media:['拡大する素材'],sample:.42,
      help:'画像や動画の一部分を丸く拡大。ドラッグで移動',tags:'拡大鏡 注目 ズーム 虫眼鏡 zoom magnify',
      fields:[num('zoom','拡大倍率',2.2,1.1,6,.1),num('radius','半径（%）',22,5,48,.5),...xy(60.6,62.4),
        select('base','周囲','show',{show:'元の素材',hide:'ルーペだけ'}),num('shade','周囲の暗さ（%）',40,0,95),
        text('tag','ラベル','',28),entry('motion','動き','both')]
    },
    compare:{
      name:'比較ワイプ',group:'比較',duration:4,accent:'#ffca63',media:['変更前','変更後'],sample:.5,
      help:'同じ構図の2素材を動く境界線で比較',tags:'比較 スライダー 前後 ビフォー アフター before after wipe',
      fields:[text('before','変更前のラベル','BEFORE',34),text('after','変更後のラベル','AFTER',34),
        select('direction','方向','left',direction),select('travel','動き','once',{once:'片道',return:'往復',fixed:'位置を固定'}),
        num('split','固定位置（%）',50,0,100,.1),num('pause','両端で停止（%）',15,0,40)]
    },
    timer:{
      name:'タイマー',group:'解説',duration:5,accent:'#ffa458',media:[],sample:.36,
      help:'長さに連動して秒数と円形ゲージを表示',tags:'カウントダウン 時計 秒数 時間 メーター timer countdown',
      fields:[text('title','ラベル','READY',24),select('direction','進み方','down',{down:'カウントダウン',up:'カウントアップ'}),
        select('format','表示形式','seconds',{seconds:'秒',clock:'分・秒',tenths:'小数1桁'}),
        select('anchor','表示位置','center',{center:'中央',tr:'右上',tl:'左上',br:'右下',bl:'左下'}),
        num('size','大きさ（%）',100,30,135),color('alert','残り20%の色','#ff566f')]
    },
    captions:{
      name:'連続字幕',group:'文字',duration:7,accent:'#caff6f',media:[],sample:.16,
      help:'原稿を1行ずつ自動配分。SRTの時刻にも対応',tags:'字幕 テロップ 原稿 テキスト 文字起こし SRT txt caption',
      fields:[line('script','原稿（1行ごとに切り替え）','今日はこの場所から\n旅の準備をしていきます\nそれでは、出発！',16000),
        select('timing','時間配分','weighted',{weighted:'文字数に合わせる',equal:'均等に分ける',srt:'SRTの時刻'}),
        select('position','表示位置','bottom',{bottom:'下',center:'中央',top:'上'}),num('size','文字サイズ（%）',100,50,160),
        select('style','文字の見せ方','panel',{panel:'背景あり',stroke:'縁取り',marker:'マーカー'}),
        select('motion','切り替え','slide',{slide:'スライド',cut:'カット',fade:'フェード'})]
    },
    ranking:{
      name:'ランキング',group:'比較',duration:6,accent:'#d7ff61',media:['1人目','2人目','3人目','4人目','5人目'],sample:.68,
      help:'名前と得点を入力して自動で順位表示。画像も設定可',tags:'順位 棒グラフ スコア 比較 リザルト 得点 ゲージ graph ranking',
      fields:[text('title','見出し','最終スコア'),text('unit','単位','pt',12),num('count','人数',3,2,5),
        select('sort','順位','desc',{desc:'高い順',asc:'低い順',input:'入力順'}),
        ...['ハル','ナギ','ソラ','ユウ','リン'].flatMap((name,i)=>[
          text('name'+i,(i+1)+'人目の名前',name,34),num('score'+i,'得点 '+(i+1),[1280,960,750,690,580][i],0,9999999)
        ])]
    },
    shorts:{
      name:'縦動画フィット',group:'画面',duration:8,accent:'#fae574',media:['メイン映像'],sample:.43,
      help:'横画面の映像を縦長に。余白と上下の見出しを自動配置',tags:'縦動画 ショート Shorts 切り抜き リール 9:16 ぼかし リサイズ',
      fields:[line('headline','上の見出し','今日のハイライト'),line('footer','下のテキスト','最後の瞬間に注目'),
        select('backdrop','余白','blur',{blur:'背景をぼかす',plain:'背景設定を使う'}),
        num('shade','背景の暗さ（%）',48,0,95),num('height','映像の高さ（%）',42,20,95),
        select('fit','映像の配置','contain',{contain:'全体を表示',cover:'枠いっぱい'}),num('size','文字サイズ（%）',100,45,145)]
    },
    stinger:{
      name:'場面転換',group:'画面',duration:1.2,accent:'#5b58e6',media:['ロゴ'],sample:.5,fps:60,
      help:'カット点を覆う透過トランジション。中央にロゴや文字を配置',tags:'トランジション ワイプ 切り替え スティンガー transition wipe',
      fields:[text('title','中央の文字','NEXT',34),text('subtitle','下の文字','',40),select('direction','方向','right',direction),
        num('tilt','斜めの角度（°）',15,-35,35),num('hold','全面表示（%）',18,8,56),
        num('size','中央の大きさ（%）',100,30,160)]
    }
  };
  const modes = Object.keys(tools);
  const has = mode => typeof mode === 'string' && Object.prototype.hasOwnProperty.call(tools,mode);
  for (const spec of Object.values(tools)) {
    spec.fields.push(color('accent','アクセント',spec.accent),color('ink','文字色','#ffffff'),font);
  }
  function defaults(mode) {
    if (!has(mode)) throw new Error('演出が見つかりません。');
    return Object.fromEntries(tools[mode].fields.map(f=>[f.key,f.value]));
  }
  function count(p) {
    return p.mode==='ranking' ? p.ranking.count : tools[p.mode].media.length;
  }
  function labels(p) {
    if (p.mode==='ranking') return Array.from({length:p.ranking.count},(_,i)=>p.ranking['name'+i] || (i+1)+'人目');
    return tools[p.mode].media.slice();
  }
  function rankList(s) {
    const rows = Array.from({length:s.count},(_,i)=>({i,name:s['name'+i],score:s['score'+i]}));
    if (s.sort!=='input') rows.sort((a,b)=>(s.sort==='asc'?1:-1)*(a.score-b.score) || a.i-b.i);
    return rows;
  }
  // Ranking order affects when a row arrives, never the association between a score and its image.
  function start(p,i) {
    if (p.mode!=='ranking') return 0;
    const s=p.ranking;
    return (.22+.27*order.rank(s,i,s.count))*Math.min(1,p.duration/3.5);
  }
  function cutFrame(p) { return Math.floor(Math.ceil(p.duration*p.fps-1e-8)/2); }
  function clockFrame(p,t) {
    const total=Math.max(1,Math.ceil(p.duration*p.fps-1e-8)-1);
    const frame=Math.min(total,Math.max(0,Math.floor(t*p.fps+1e-6)));
    const up=p.timer.direction==='up', unit=p.timer.format==='tenths'?10:1;
    // Tick on real time boundaries. Reserve the last visible frame for the endpoint.
    const elapsed=frame===total?p.duration:Math.min(p.duration,frame/p.fps);
    const seconds=(up ? Math.floor(elapsed*unit+1e-7) :
      Math.ceil((p.duration-elapsed)*unit-1e-7))/unit;
    let label=String(seconds);
    if (p.timer.format==='clock') label=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
    if (p.timer.format==='tenths') label=seconds.toFixed(1);
    return {label,fraction:up?elapsed/p.duration:1-elapsed/p.duration,alert:!up && elapsed>=p.duration*.8};
  }
  function compareFraction(p,t) {
    const s=p.compare;
    if (s.travel==='fixed') return s.split/100;
    let u=Math.max(0,Math.min(1,t/p.duration));
    if (s.travel==='return') u=1-Math.abs(u*2-1);
    const edge=s.pause/100;
    u=Math.max(0,Math.min(1,(u-edge)/(1-edge*2)));
    return u*u*u*(10-15*u+6*u*u);
  }
  function parseTime(value) {
    const m=/^(\d{1,3}):([0-5]\d):([0-5]\d)[,.](\d{1,3})$/.exec(value.trim());
    if (!m) throw new Error('SRTの時刻は 00:00:01,250 の形式にしてください。');
    return Number(m[1])*3600+Number(m[2])*60+Number(m[3])+Number(m[4].padEnd(3,'0'))/1000;
  }
  function readSrt(script) {
    const blocks=script.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim().split(/\n[ \t]*\n+/);
    if (blocks.length>120) throw new Error('字幕は一度に120件までです。');
    const cues=[];
    for (const block of blocks) {
      const lines=block.trim().split('\n');
      if (/^\s*\d+\s*$/.test(lines[0])) lines.shift();
      const [begin,end,...extra]=(lines.shift() || '').split('-->');
      if (!begin || !end || extra.length) throw new Error('字幕 '+(cues.length+1)+' のSRT時刻を確認してください。');
      let from,to;
      try {from=parseTime(begin);to=parseTime(end);}
      catch(e){throw new Error('字幕 '+(cues.length+1)+' · '+e.message);}
      const value=lines.join('\n').replace(/<\/?(?:b|i|u|font)(?:\s+[^>]*)?>/gi,'').trim();
      if (!value || value.length>240) throw new Error('字幕 '+(cues.length+1)+' の本文は1〜240文字にしてください。');
      if (to<=from || (cues.length && from<cues[cues.length-1].to)) throw new Error('字幕 '+(cues.length+1)+' の重なりや終了時刻を確認してください。');
      cues.push({from,to,text:value});
    }
    if (cues[cues.length-1].to>120) throw new Error('字幕は開始から120秒以内に収めてください。');
    return cues;
  }
  function buildCues(s,duration) {
    if (s.timing==='srt') return readSrt(s.script);
    const lines=s.script.split(/\r\n?|\n/).map(x=>x.trim()).filter(Boolean);
    if (!lines.length || lines.length>120 || lines.some(x=>x.length>240)) throw new Error('原稿は1〜120行、各行240文字までです。');
    const weights=lines.map(x=>s.timing==='equal'?1:Math.max(4,Array.from(x.replace(/\s/g,'')).length));
    const sum=weights.reduce((a,b)=>a+b,0);
    let used=0;
    return lines.map((text,i)=>{
      const from=duration*used/sum;
      used+=weights[i];
      return {from,to:i===lines.length-1?duration:duration*used/sum,text};
    });
  }
  const cueCache=new WeakMap();
  function cues(p) {
    const s=p.captions,last=cueCache.get(s);
    if (last && last.script===s.script && last.timing===s.timing && last.duration===p.duration) return last.items;
    const items=buildCues(s,p.duration);
    cueCache.set(s,{script:s.script,timing:s.timing,duration:p.duration,items});
    return items;
  }
  function cueAt(items,time) {
    let lo=0,hi=items.length-1;
    while(lo<=hi) {
      const i=(lo+hi)>>1;
      if(time<items[i].from) hi=i-1;
      else if(time>=items[i].to) lo=i+1;
      else return i;
    }
    return -1;
  }
  function timestamp(seconds) {
    const ms=Math.round(seconds*1000);
    const two=n=>String(n).padStart(2,'0');
    return [two(Math.floor(ms/3600000)),two(Math.floor(ms/60000)%60),two(Math.floor(ms/1000)%60)].join(':')+','+String(ms%1000).padStart(3,'0');
  }
  function srt(p) {
    return cues(p).map((cue,i)=>[i+1,timestamp(cue.from)+' --> '+timestamp(cue.to),cue.text.replace(/\r?\n/g,'\r\n')].join('\r\n')).join('\r\n\r\n')+'\r\n';
  }
  function sampleTime(p) {
    if (p.mode==='captions') {
      try {const first=cues(p)[0];return (first.from+first.to)/2;} catch (_) {return 0;}
    }
    if (p.mode==='stinger') return cutFrame(p)/p.fps;
    if (p.mode==='compare' && p.compare.travel==='return') return p.duration*.25;
    return tools[p.mode].sample*p.duration;
  }
  // Pixel bounds at full output resolution. Decode no smaller than the
  // largest visible sample, including the inside of the magnifier.
  function frameBounds(p) {
    const u=Math.min(p.width,p.height)/1080, s=p[p.mode], w=p.width/u,h=p.height/u;
    let width=p.width,height=p.height,contain=false;
    if (p.mode==='nameplate') width=height=184*u*Math.min(s.size/100,w*.91/830);
    if (p.mode==='ranking') width=height=108*u*Math.min(1,(w-100)/1430,(h-80)/(180+s.count*159));
    if (p.mode==='stinger') {
      const scale=u*Math.min(s.size/100,(w-60)/1180,(h-60)/850);
      width=670*scale;height=480*scale;contain=true;
    }
    if (p.mode==='shorts') {height*=s.height/100;contain=s.fit==='contain';}
    return {width:Math.max(16,width),height:Math.max(16,height),contain};
  }
  function sourceScale(p,source,i) {
    const frame=frameBounds(p);
    const fit=frame.contain?Math.min:Math.max;
    let factor=fit(frame.width/source.width,frame.height/source.height)*(p.cards[i].mediaScale || 100)/100;
    if (p.mode==='loupe') factor*=p.loupe.zoom;
    if (p.mode==='shorts' && p.shorts.backdrop==='blur') {
      factor=Math.max(factor,Math.max(p.width/source.width,p.height/source.height)/5);
    }
    return Math.min(1,factor);
  }
  function validate(p) {
    const s=p[p.mode], spec=tools[p.mode], errors=[];
    if (!s || typeof s!=='object' || Array.isArray(s)) return ['演出の設定がありません。'];
    for(const f of spec.fields) {
      const v=s[f.key];
      if(f.type==='number') {
        if (!Number.isFinite(v) || v<f.min || v>f.max || f.step===1 && !Number.isInteger(v)) errors.push(f.label+'は'+f.min+'〜'+f.max+'で指定してください。');
      } else if (typeof v!=='string' || (f.max && v.length>f.max) || (f.choices && !Object.keys(f.choices).includes(v)) ||
        (f.type==='font' && !fonts.valid(v)) || (f.type==='color' && !/^#[a-f0-9]{6}$/i.test(v)) ||
        /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)) errors.push(f.label+'の設定を確認してください。');
    }
    if (!Array.isArray(p.cards) || p.cards.length<spec.media.length) errors.push('素材枠が不足しています。');
    if (!errors.length && p.mode==='captions') {
      try {
        const items=cues(p);
        if (items[items.length-1].to>p.duration+1e-7) errors.push('字幕の終了時刻まで動画の長さを延ばしてください。');
        const missing=items.findIndex(c=>Math.ceil(c.from*p.fps-1e-7)>=Math.ceil(c.to*p.fps-1e-7));
        if(missing!==-1)errors.push('字幕 '+(missing+1)+' が1フレーム未満です。長さかフレームレートを増やしてください。');
      } catch(e) {errors.push(e.message);}
    }
    if (s.motionOrder!==undefined && (!Array.isArray(s.motionOrder) || s.motionOrder.length>5 ||
      new Set(s.motionOrder).size!==s.motionOrder.length || s.motionOrder.some(i=>!Number.isInteger(i) || i<0 || i>4))) {
      errors.push('動く順番を指定し直してください。');
    }
    if (p.mode==='stinger' && p.duration*p.fps<3) errors.push('場面転換には3フレーム以上必要です。');
    return errors;
  }
  return {tools,modes,has,defaults,count,labels,rankList,start,cutFrame,clockFrame,compareFraction,
    readSrt,cues,cueAt,timestamp,srt,sampleTime,frameBounds,sourceScale,validate};
}));
