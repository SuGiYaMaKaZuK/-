(function(root, factory) {
  var api=factory(root.CardFonts || require('./fonts'), root.CardMotionOrder || require('./motion-order'));
  if (typeof module==='object' && module.exports) module.exports=api;
  root.CardImpact=api;
}(typeof window!=='undefined'?window:this, function(fonts,order) {
  'use strict';

  // Cues use a 60 Hz design clock. Frame intervals are half-open, including at 30/120 fps.
  const scenes=[
    {id:'title', name:'爆発タイトル', start:0,    peek:100},
    {id:'ask',   name:'問いかけ',     start:196,  peek:320},
    {id:'board', name:'4分割の図解',  start:413,  peek:660},
    {id:'aside', name:'下のひと言',   start:788,  peek:830},
    {id:'columns',name:'縦書き',      start:887,  peek:963},
    {id:'end',   name:'締め',         start:1034, peek:1100}
  ];
  const end=1149;
  scenes.forEach((s,i)=>{s.end=i+1<scenes.length?scenes[i+1].start:end;});
  const fields={
    title:['upper','lower'], ask:['lead','question'], board:['heading','nw','ne','sw','se','summary'],
    aside:['note'],columns:['columns'],end:['accent','closing','tag','tail']
  };
  // Blank names in older saved openers also mean the built-in title face.
  const titleFont='851チカラヅヨク-かなA';
  const fontAlias='NOLAB-851Chikara-A';
  function builtIn(name) {
    const key=(name || '').normalize('NFKC').toUpperCase().replace(/[\s-]/g,'');
    return !key || key==='851チカラヅヨクかなA' || key==='851チカラヅヨク' || key==='851CHIKARADZUYOKUKANAA';
  }
  function needsFont(p) {
    if(!p || p.mode!=='impact')return false;
    const s=p.impact;
    return (s.part==='all' || s.part==='title') && builtIn(s.titleFont) && !!(s.upper.trim() || s.lower.trim());
  }
  function titleFace(name,size) {
    const local=builtIn(name);
    return (local?'400 ':'700 ')+size+'px '+fonts.family(local?fontAlias:name,'"Yu Gothic","Meiryo","Noto Sans CJK JP",sans-serif');
  }
  const labels=['タイトル背景','左上','右上','左下','右下'];
  const slide=[503,549,608,640];
  const parts=part=>part==='all'?scenes:scenes.filter(s=>s.id===part);
  function defaults() {
    return {
      part:'all', lengths:scenes.map(s=>s.end-s.start),tailHold:0,
      upper:'人の編集を',lower:'丸パクリしたい!!',
      lead:'突然ですが皆さん',question:'自分の編集にオリジナリティ、持たせられていますか？',
      heading:'編集',nw:'カット',ne:'エフェクト',sw:'テロップ',se:'etc.',summary:'様々な工夫',
      note:'そこで私思いついたんですけど', columns:'それぞれの分野を\n有名な実況者様の\nマネして作ったら',
      accent:'最強',closing:'の動画が完成するのでは？',tag:'情報過多',tail:'でとんでもないことになりそう',
      titleFont,askFont:'',boardFont:'',asideFont:'',columnsFont:'',endFont:'',
      titleColor:'#ffffff',askColor:'#6254f6',boardColor:'#ee752c',asideColor:'#c52035',
      columnsColor:'#ef4964',endColor:'#c0000a',tagColor:'#f1a05a',
      shake:100, depth:100, rgb:100, burst:true, checks:true, grid:true, glitch:true, icons:true
    };
  }
  function validate(s,p) {
    const errors=[];
    if (!s || typeof s!=='object' || !parts(s.part).length ||
        !Array.isArray(s.lengths) || s.lengths.length!==scenes.length ||
        !Array.from(s.lengths).every(n=>Number.isInteger(n) && n>=30 && n<=7200) ||
        !Number.isInteger(s.tailHold) || s.tailHold<0 || s.tailHold>s.lengths[5]-30 ||
        s.lengths.reduce((a,b)=>a+b,0)>7200.000001)
      return ['オープニングの場面と時間を確認してください。'];
    if (!Array.isArray(p.cards) || p.cards.length<5) errors.push('タイトルと図解に5つの素材枠が必要です。');
    for (const scene of scenes) {
      const k=scene.id;
      if (!fields[k].every(f=>typeof s[f]==='string' && s[f].length<=(f==='columns'?180:100) &&
          (f==='columns'?s[f].split(/\r?\n/).length<=6:!/[\r\n]/.test(s[f]))) ||
          !fonts.valid(s[k+'Font'])) errors.push(scene.name+'の文字とフォントを確認してください。縦書きは6列までです。');
    }
    if (!scenes.map(sc=>sc.id+'Color').concat('tagColor').every(k=>typeof s[k]==='string' && /^#[\da-f]{6}$/i.test(s[k])))
      errors.push('オープニングの色を選び直してください。');
    if (!['shake','depth','rgb'].every(k=>Number.isFinite(s[k]) && s[k]>=0 && s[k]<=150) ||
        !['burst','checks','grid','glitch','icons'].every(k=>typeof s[k]==='boolean'))
      errors.push('オープニングの動きと表示設定を確認してください。');
    if (s.motionOrder!==undefined && (!Array.isArray(s.motionOrder) || s.motionOrder.length!==4 ||
        !order.indices(s,4).every((v,i)=>s.motionOrder[i]===v))) errors.push('図解の4枠の順番を選び直してください。');
    return errors;
  }

  function timing(p) {
    const cuts=parts(p.impact.part);
    let t=0;
    const total=cuts.reduce((n,s)=>n+p.impact.lengths[scenes.indexOf(s)],0);
    return cuts.map((s,i)=>{
      const a=t;
      const ticks=p.impact.lengths[scenes.indexOf(s)];
      t+=p.duration*ticks/total;
      const to=i===cuts.length-1?p.duration:t;
      const held=s.id==='end' ? p.impact.tailHold : 0;
      return {scene:s, from:a, to, motion:(to-a)*(ticks-held)/ticks};
    });
  }
  function at(p,time) {
    const curve=timing(p);
    const span=curve.find(x=>time<x.to-1e-9) || curve[curve.length-1];
    const s=span.scene, unit=Math.max(0,(time-span.from)/span.motion);
    const frame=Math.min(s.end-1e-5,s.start+unit*(s.end-s.start)+1e-7);
    return {id:s.id,frame,index:Math.floor(frame)};
  }
  function time(p,frame) {
    const x=timing(p).find(v=>frame>=v.scene.start && frame<v.scene.end);
    return x?x.from+(frame-x.scene.start)*x.motion/(x.scene.end-x.scene.start):null;
  }
  function peek(p,id) {
    const cuts=parts(p.impact.part), s=cuts.find(v=>v.id===id)||cuts[0];
    return time(p,s.peek);
  }
  function fitDuration(p) {
    const ticks=parts(p.impact.part).reduce((sum,s)=>sum+p.impact.lengths[scenes.indexOf(s)],0);
    p.duration=Math.min(120,Math.max(.5,ticks/60));
  }
  function choose(p,part) {
    if (!parts(part).length) return;
    p.impact.part=part;
    fitDuration(p);
  }
  function limit(p,id) {
    const i=scenes.findIndex(v=>v.id===id);
    if(i<0)return 120;
    return (7200-p.impact.lengths.reduce((sum,v,n)=>n===i?sum:sum+v,0))/60;
  }
  // Quantize to the design clock. A round-trip through the four-place seconds
  // fields never appends a stray frame to a 196/60 or 217/60 second section.
  function duration(p,seconds,id) {
    if (!Number.isFinite(seconds))return;
    const s=p.impact, lengths=s.lengths, previousEnd=lengths[5];
    const value=Math.min(7200,Math.max(30,Math.round(seconds*60)));
    if (id || s.part!=='all') {
      const i=scenes.findIndex(v=>v.id===(id || s.part));
      if (i<0) return;
      lengths[i]=Math.min(Math.round(60*limit(p,scenes[i].id)),value);
    } else {
      // Allocate the shortest sections first, keeping every one independently
      // exportable and distributing rounding error over the remaining sections.
      let free=Math.max(value,30*lengths.length),weight=lengths.reduce((a,b)=>a+b,0);
      const sorted=lengths.map((v,i)=>i).sort((a,b)=>lengths[a]-lengths[b]);
      for (const i of sorted) {
        const old=lengths[i];
        lengths[i]=Math.max(30,Math.round(old*free/weight));
        weight-=old; free-=lengths[i];
      }
    }
    s.tailHold=Math.min(lengths[5]-30,Math.round(s.tailHold*lengths[5]/previousEnd));
    fitDuration(p);
  }
  // Append only the final picture. Retain every earlier cue, even on a solo export.
  function hold(p,seconds) {
    if (!Number.isFinite(seconds))return;
    const s=p.impact, regular=s.lengths[5]-s.tailHold;
    s.tailHold=Math.min(Math.round(limit(p,'end')*60)-regular,Math.max(0,Math.round(seconds*60)));
    s.lengths[5]=regular+s.tailHold;
    fitDuration(p);
  }
  function slots(p) {
    switch (p.impact.part) {
      case 'all': return [0,1,2,3,4];
      case 'title': return [0];
      case 'board': return [1,2,3,4];
      default: return [];
    }
  }
  function entry(p,slot) { return slot===0?0:slide[order.rank(p.impact,slot-1,4)]; }
  function mediaWindow(p,slot) {
    const cut=timing(p).find(v=>v.scene.id===(slot?'board':'title'));
    if (!cut) return null;
    const from=time(p,entry(p,slot));
    // The first readable frame is the first sample on the selected output clock.
    return {from:Math.ceil(from*p.fps-1e-7)/p.fps,to:cut.to};
  }
  function resize(p,width,height) {
    const ratio=Math.min(width/1280,height/720)/Math.min(p.width/1280,p.height/720);
    p.width=width;p.height=height;
    for (const c of p.cards) {
      c.mediaX=Math.max(-2*width,Math.min(2*width,(c.mediaX||0)*ratio));
      c.mediaY=Math.max(-2*height,Math.min(2*height,(c.mediaY||0)*ratio));
    }
  }
  function box(p,slot) {
    if (!slot) return {x:0,y:0,width:1280,height:720};
    const text=p.impact[['nw','ne','sw','se'][slot-1]];
    const x=slot%2?199:647, y=slot<3?133:386;
    return {x:x+6,y:y+(text?82:6),width:422,height:(slot<3?239:246)-(text?88:12)};
  }
  function artSize(p,slot) {
    const b=box(p,slot), unit=Math.min(p.width/1280,p.height/720);
    return {width:b.width*unit,height:b.height*unit};
  }
  // Relative to the slot's top left, in output pixels. The title uses cover,
  // the four illustrations use contain. Share this exact placement on all paths.
  function mediaRect(p,slot,width,height) {
    const area=artSize(p,slot), card=p.cards[slot];
    const zoom=(slot?Math.min:Math.max)(area.width/width,area.height/height)*(card.mediaScale || 100)/100;
    return {x:(area.width-width*zoom)/2+(card.mediaX||0),y:(area.height-height*zoom)/2+(card.mediaY||0),
      width:width*zoom,height:height*zoom,zoom};
  }
  function hit(p,t,pt,canPlace) {
    const clock=at(p,t);
    if (clock.id==='title') return pt.x>=0 && pt.x<=p.width && pt.y>=0 && pt.y<=p.height?0:-1;
    if (clock.id!=='board') return -1;
    const scale=Math.min(p.width/1280,p.height/720);
    const x=(pt.x-p.width/2)/scale+640,y=(pt.y-p.height/2)/scale+360;
    if (x<189 || x>1091 || y<122 || y>644) return -1;
    const slot=(x<640?1:2)+(y<380?0:2);
    return canPlace || entry(p,slot)<=clock.frame?slot:-1;
  }
  // Only return a shared state for truly still intervals. A video may animate in one
  // panel while other parts of the composition (including the title) remain still.
  function stillState(p,t,moving) {
    const k=at(p,t), f=k.index;
    if (k.id==='title' || k.id==='columns') return -1;
    if (k.id==='ask') return f>=208 && f<277?208:-1;
    if (k.id==='board') {
      if (moving && moving.some(slot=>slot>0 && entry(p,slot)<=f)) return -1;
      if (f<425) return 413;
      if (f>=671) return f<675?671:f===675?675:676;
      const cue=[425].concat(slide).filter(i=>f>=i).pop();
      return f>=cue+8?cue:-1;
    }
    if (k.id==='aside') return 788;
    return f>=1142?1142:f>=1048?1048:-1;
  }
  return {titleFont,fontAlias,builtIn,needsFont,titleFace,defaults,validate,scenes,labels,fields,parts,timing,at,time,peek,choose,limit,duration,hold,slots,entry,mediaWindow,
    resize,box,artSize,mediaRect,hit,stillState,seconds:end/60};
}));
