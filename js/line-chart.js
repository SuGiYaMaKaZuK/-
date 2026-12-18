(function (root, factory) {
  'use strict';
  const api=factory(root.CardFonts || require('./fonts'));
  if (typeof module==='object' && module.exports) module.exports=api;
  root.CardLineChart=api;
}(typeof window==='undefined'?this:window, function (fonts) {
  'use strict';
  const maximum=24, limit=999999999, settle=.18;
  const clamp=(v,min=0,max=1)=>Math.max(min,Math.min(max,v));
  const ease=t=>t*t*(3-2*t);
  const rounded=n=>Number(n.toFixed(6));
  function defaults() {
    return {title:'獲得ポイント',unit:'pt',titleFont:'',font:'',color:'#46e1ba',ink:'#f1f6ff',
      start:0,seconds:4,motion:'ease',weight:7,scale:'zero',area:true,values:true,grid:true,counter:true,
      points:[18,42,31,59,48,74,92].map((value,i)=>({label:(i+1)+'戦目',value}))};
  }
  const line=(s,n)=>typeof s==='string' && s.length<=n && !/[\x00-\x1f\x7f]/.test(s);
  const valueOK=n=>Number.isFinite(n) && Math.abs(n)<=limit && Number(n.toFixed(3))===n;
  function validate(s,p) {
    if (!s || typeof s!=='object' || !Array.isArray(s.points) || s.points.length<2 || s.points.length>maximum ||
        !Array.from(s.points).every(row=>row && line(row.label,32) && valueOK(row.value)))
      return ['折れ線グラフには項目名と数値を2〜24組入れてください。数値は±999999999以内、小数は3桁までです。'];
    const errors=[];
    if (!line(s.title,80) || !line(s.unit,12) || !fonts.valid(s.font) || !fonts.valid(s.titleFont))
      errors.push('グラフの見出しは80文字、単位は12文字、フォント名は128文字までです。');
    if (![s.color,s.ink].every(c=>typeof c==='string' && /^#[0-9a-fA-F]{6}$/.test(c)) ||
        !Number.isFinite(s.weight) || s.weight<1 || s.weight>24 ||
        !['zero','fit'].includes(s.scale) || !['linear','ease'].includes(s.motion) ||
        !['area','values','grid','counter'].every(k=>typeof s[k]==='boolean'))
      errors.push('折れ線グラフの線・色・表示設定を確認してください。');
    if (!Number.isFinite(s.start) || s.start<0 || !Number.isFinite(s.seconds) || s.seconds<.1 ||
        s.start+s.seconds>p.duration+1e-7) errors.push('グラフを描く時間が全体の長さに収まるように設定してください。');
    return errors;
  }
  // The final MOV sample is before the duration. Leave a fully settled
  // sample even for an edited project whose drawing ends at its very end.
  function timing(p) {
    const s=p.line, last=Math.max(0,(Math.ceil(p.duration*p.fps-1e-8)-1)/p.fps);
    const end=Math.min(s.start+s.seconds,last);
    const start=Math.min(s.start,Math.max(0,end-1/p.fps));
    return {start,end,done:Math.min(last,end+settle)};
  }
  function setTiming(p,key,n) {
    const s=p.line;
    if (key==='duration') {
      s.start=rounded(Math.min(s.start,p.duration-.1));
      s.seconds=rounded(Math.min(s.seconds,p.duration-s.start));
      return;
    }
    if(key==='start')s.start=rounded(clamp(n,0,120-s.seconds));
    else s.seconds=rounded(clamp(n,.1,120-s.start));
    const end=rounded(s.start+s.seconds);
    if (end>p.duration) p.duration=rounded(Math.min(120,end+.5));
  }
  // A short acceleration ramp at either end keeps the middle of a time
  // series at a steady speed. Each segment remains a straight line.
  function cursor(p,t) {
    const {start,end,done}=timing(p),s=p.line;
    const linear=end===start ? 1 : clamp((t-start)/(end-start));
    let q=linear;
    if (s.motion==='ease') {
      const r=.12, d=Math.min(q,1-q);
      const v=(d<r ? d*d/(2*r) : d-r/2)/(1-r);
      q=q>.5 ? 1-v : v;
    }
    const pos=q*(s.points.length-1), i=Math.min(Math.floor(pos+1e-10),s.points.length-1);
    const a=s.points[i].value,b=(s.points[i+1]||s.points[i]).value;
    const f=clamp(pos-i);
    const finish=done===end ? Number(t>=end) : ease(clamp((t-end)/(done-end)));
    return {pos,i,f,value:a+(b-a)*f,finish,progress:q};
  }
  function staticState(p,t) {
    const b=timing(p);
    return t>=b.done?1:t<=b.start?0:-1;
  }
  function numberOf(text) {
    const cleaned=String(text).normalize('NFKC').trim().replace(/^−/,'-');
    if (!/^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{0,3})?|\.\d{1,3})$/.test(cleaned)) return null;
    const n=Number(cleaned.replace(/,/g,''));
    return valueOK(n)?(n || 0):null;
  }
  function columns(text) {
    const separator=text.includes('\t')?'\t':',';
    const cells=[];
    let cell='',quoted=false,closed=false;
    for (let i=0;i<text.length;i++) {
      const c=text[i];
      if (quoted) {
        if (c!=='"') cell+=c;
        else if (text[i+1]==='"') {cell+='"';i++;}
        else {quoted=false;closed=true;}
      } else if (c===separator) {
        cells.push(cell.trim());cell='';closed=false;
      } else if (closed) {
        if (c.trim())throw Error('引用符の後はカンマかタブで区切ってください。');
      } else if (c==='"' && !cell.trim()) {cell='';quoted=true;}
      else cell+=c;
    }
    if (quoted) throw Error('閉じていない引用符があります。');
    cells.push(cell.trim());
    return cells;
  }
  // Parse the entire paste before replacing any points. No partial writes.
  function parse(text) {
    if (typeof text!=='string' || text.length>16384) throw Error('2〜24行のデータを貼り付けてください。');
    const rows=text.replace(/^\ufeff/,'').split(/\r\n?|\n/).filter(r=>r.trim());
    if (rows.length<2 || rows.length>maximum+1) throw Error('2〜24行のデータを貼り付けてください。');
    const points=[];
    for (let i=0;i<rows.length;i++) {
      const cells=columns(rows[i]);
      if (cells.length>2) throw Error((i+1)+'行目は「項目名、数値」の2列にしてください。');
      const value=numberOf(cells[cells.length-1]);
      if (!i && value===null && /^(数値|値|value|score|スコア|ポイント|得点|件数|回数|売上|人数)$/i.test(cells[cells.length-1])) continue;
      const label=cells.length===2?cells[0]:String(points.length+1);
      if (value===null) throw Error((i+1)+'行目の数値を確認してください。単位は「単位」欄に入力します。');
      if (!line(label,32)) throw Error((i+1)+'行目の項目名を32文字以内にしてください。');
      points.push({label,value});
    }
    if (points.length<2 || points.length>maximum) throw Error('データは2〜24行で入力してください。');
    return points;
  }
  function format(n,decimals=3,fixed=false) {
    const rounded=Number(n.toFixed(decimals));
    const parts=(fixed?rounded.toFixed(decimals):String(rounded)).split('.');
    parts[0]=parts[0].replace(/\B(?=(\d{3})+(?!\d))/g,',');
    return parts.join('.');
  }
  function domain(s) {
    const values=s.points.map(r=>r.value);
    let low=Math.min(...values), high=Math.max(...values);
    if (s.scale==='zero') {low=Math.min(0,low);high=Math.max(0,high);}
    if (high===low) {
      const margin=Math.abs(low)*.1 || 1;
      low-=margin;high+=margin;
    }
    const raw=(high-low)/4,base=Math.pow(10,Math.floor(Math.log10(raw)));
    const step=([1,1.5,2,2.5,3,4,5,6,8,10].find(x=>x*base>=raw-raw*1e-10)||10)*base;
    const min=Math.floor(low/step+1e-9), max=Math.ceil(high/step-1e-9);
    const ticks=[];
    for(let i=min;i<=max;i++)ticks.push(rounded(i*step));
    return {low:ticks[0],high:ticks[ticks.length-1],ticks};
  }
  function draw(ctx,p,t) {
    const s=p.line,rows=s.points,n=rows.length,w=p.width,h=p.height,short=Math.min(w,h);
    const u=short/1080,portrait=w/h<1.12;
    const edge=.061*w, axis=domain(s), head=cursor(p,t);
    const accent=s.color,ink=s.ink,bg=p.backgroundColor || '#101827';
    const step=rows.reduce((d,row)=>Math.max(d,(String(row.value).split('.')[1]||'').length),0);
    const fallback='"Segoe UI","Arial","Noto Sans CJK JP","DejaVu Sans",sans-serif';
    const family=(txt,title)=>fonts.textFamily(title?s.titleFont:s.font,txt,fallback);
    const measured=(txt,size,weight)=>{
      ctx.font=weight+' '+size+'px '+family(txt);
      return ctx.measureText(txt).width;
    };
    const label=(txt,x,y,size,width,align,weight,color,opacity=1,title=false)=>{
      if (!txt || width<=0) return;
      ctx.save();ctx.globalAlpha*=opacity;ctx.textAlign=align;ctx.textBaseline='middle';
      fonts.fit(ctx,txt,weight,size,family(txt,title),width);
      ctx.fillStyle=color;ctx.fillText(txt,x,y);ctx.restore();
    };
    function dot(x,y,r,color,alpha=1) {
      ctx.save();ctx.globalAlpha*=alpha;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);
      ctx.fillStyle=color;ctx.fill();ctx.restore();
    }
    function stroke(x,y,x1,y1,weight,color,alpha) {
      ctx.save();ctx.globalAlpha*=alpha;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x1,y1);
      ctx.lineWidth=weight;ctx.strokeStyle=color;ctx.stroke();ctx.restore();
    }
    ctx.save();
    ctx.lineCap='round';ctx.lineJoin='round';
    if (p.backgroundMode==='solid') {ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);}
    const titleY=(portrait ? .091 : .119)*h, hasTitle=!!s.title.trim();
    if (hasTitle) {
      stroke(edge+4*u,titleY-27*u,edge+4*u,titleY+27*u,9*u,accent,1);
      label(s.title,edge+32*u,titleY,portrait?58*u:53*u,
        (portrait || !s.counter?w-2*edge:w*.54)-35*u,'left',700,ink,1,true);
    }
    if (s.counter) {
      const stacked=portrait && hasTitle;
      const side=stacked || !hasTitle?'left':'right',cy=stacked?h*.169:titleY;
      const slot=portrait || !hasTitle?w-2*edge:w*.345,sz=portrait?94*u:82*u;
      const txt=format(head.value,step,true);
      const suffix=s.unit.trim();
      ctx.font='600 '+(sz*.44)+'px '+family(suffix);
      const unitW=suffix?Math.min(slot*.36,ctx.measureText(suffix).width)+14*u:0;
      const available=slot-unitW;
      const longest=rows.map(row=>format(row.value,step,true));
      ctx.font='700 '+sz+'px '+family(txt);
      const largest=Math.max(...longest.map(v=>ctx.measureText(v).width),1);
      const numberSize=sz*Math.min(1,available/largest);
      ctx.font='700 '+numberSize+'px '+family(txt);
      const right=side==='left'?edge+Math.min(available,ctx.measureText(txt).width):w-edge-unitW;
      label(txt,right,cy,numberSize,available,'right',700,ink);
      if(suffix)label(suffix,right+14*u,cy+.13*numberSize,sz*.44,unitW-14*u,'left',600,ink,.78);
    }
    const pad=(s.values?58:26)*u;
    const top=h*(hasTitle || s.counter?(portrait && hasTitle && s.counter ? .24 : .218):.079)+pad;
    const bottom=h-(portrait ? .11 : .124)*h-pad;
    const axisSize=(portrait?29:30)*u;
    const tickStrings=axis.ticks.map(x=>format(x,6));
    ctx.font='500 '+axisSize+'px '+family('0');
    const ticksWidth=s.grid?Math.min(w*.19,Math.max(...tickStrings.map(x=>ctx.measureText(x).width))):0;
    // Reserve room for long endpoint labels before fixing the plot width.
    // Interior labels remain in their own column even for 24 data points.
    const startX=edge+ticksWidth+(s.grid?32:10)*u, endX=w-edge-15*u;
    const maxHalf=Math.min((endX-startX)/(n-1)*.42,w*.126);
    const firstHalf=s.values?Math.min(maxHalf,measured(format(rows[0].value),37*u,700)/2):0;
    const lastHalf=s.values?Math.min(maxHalf,measured(format(rows[n-1].value),37*u,700)/2):0;
    const left=Math.max(startX,(s.grid?startX-14*u:w*.025)+firstHalf);
    const right=Math.min(endX,w*.972-lastHalf);
    const gap=(right-left)/(n-1);
    const x=i=>left+gap*i, y=v=>bottom-(v-axis.low)/(axis.high-axis.low)*(bottom-top);
    if (s.grid) {
      axis.ticks.forEach((v,i)=>{
        const yy=y(v);
        ctx.setLineDash(v===0?[]:[5*u,10*u]);
        stroke(left,yy,right,yy,(v===0?2:1.6)*u,ink,v===0 ? .35 : .19);
        label(tickStrings[i],startX-28*u,yy,axisSize,ticksWidth,'right',500,ink,.65);
      });
      ctx.setLineDash([]);
    }
    const mark=clamp(11*u,Math.min(3*u,gap*.1),gap*.23),thick=s.weight*u;
    const hx=x(head.pos),hy=y(head.value);
    const axisY=bottom+pad+42*u;
    const axisFont=Math.min(33*u,Math.max(18*u,gap*.35));
    for(let i=0;i<n;i++) {
      const txt=rows[i].label, reach=i<=head.i, current=i===head.i;
      const L=Math.max(x(i)-gap*.45,w*.025),R=Math.min(x(i)+gap*.45,w*.975);
      const width=Math.min(w*.31,R-L);
      const half=Math.min(width,measured(txt,axisFont,700))/2;
      const cx=clamp(x(i),L+half,R-half);
      label(txt,cx,axisY,axisFont,width,'center',current?700:500,current?accent:ink,current?1:reach ? .85 : .48);
    }
    function segment() {
      ctx.beginPath();ctx.moveTo(x(0),y(rows[0].value));
      for(let i=1;i<=head.i;i++)ctx.lineTo(x(i),y(rows[i].value));
      if(head.f>0)ctx.lineTo(hx,hy);
    }
    if (s.area && head.pos>0) {
      const baseY=y(clamp(0,axis.low,axis.high));
      const gradient=ctx.createLinearGradient(0,top,0,bottom);
      const origin=clamp((baseY-top)/(bottom-top));
      gradient.addColorStop(0,accent+(origin<.01?'0a':'55'));
      if (origin>.01 && origin<.99) gradient.addColorStop(origin,accent+'08');
      gradient.addColorStop(1,accent+(origin>.99?'08':'44'));
      segment();ctx.lineTo(hx,baseY);ctx.lineTo(left,baseY);ctx.closePath();
      ctx.fillStyle=gradient;ctx.fill();
    }
    if(head.pos>0 && head.finish<1){
      ctx.setLineDash([5*u,9*u]);
      stroke(hx,hy,hx,bottom,2*u,accent,.48*(1-head.finish));ctx.setLineDash([]);
    }
    segment();ctx.lineWidth=thick;ctx.strokeStyle=accent;ctx.stroke();
    for(let i=0;i<=head.i;i++) {
      const px=x(i),py=y(rows[i].value), radius=Math.max(mark,thick*.84);
      dot(px,py,radius,accent);
      dot(px,py,radius*.51,p.backgroundMode==='solid'?bg:ink);
      if(!s.values)continue;
      const distance=Math.min(1,(head.pos-i)/.11);
      const visible=i===0?1:i===n-1?head.finish:ease(clamp(distance));
      const valueText=format(rows[i].value,step);
      const maxLabel=Math.min(gap*.86,w*.252);
      const half=Math.min(maxLabel,measured(valueText,37*u,700))/2;
      // Check both neighboring segments, including the one still to come.
      // This keeps the label fixed when the moving line passes a steep slope.
      let best;
      const limit=Math.min(half+12*u,gap*.46-half);
      const clear=half+thick*.6+4*u;
      for (const direction of [-1,1]) {
        for(const shift of [0,-limit,limit]) {
          const center=clamp(px+shift,(s.grid?startX-16*u:w*.02)+half,w*.98-half);
          let dy=Math.max(43*u,radius+28*u);
          for(const side of [-1,1]) {
            const next=rows[i+side];
            if(!next)continue;
            const along=clamp((clear+side*(center-px))/gap);
            const height=direction*(y(next.value)-py)*along;
            dy=Math.max(dy,height+24*u+thick*.5);
          }
          const cy=py+direction*dy;
          const outside=Math.max(0,top-pad-16*u-cy,cy-bottom-pad+4*u);
          const cost=dy+.8*Math.abs(center-px)+4*outside;
          if(!best || cost<best.cost)best={cost,center,cy,direction};
        }
      }
      const cy=clamp(best.cy,top-pad-16*u,bottom+pad-4*u);
      label(valueText,best.center,cy+best.direction*8*u*(1-visible),37*u,maxLabel,'center',700,ink,visible);
    }
    const tip=Math.max(15*u,thick*.94);
    dot(hx,hy,tip*2.15,accent,.17);dot(hx,hy,tip,accent);dot(hx,hy,tip*.53,'#ffffff');
    ctx.restore();
  }
  return {defaults,maximum,numberOf,parse,validate,timing,setTiming,cursor,staticState,domain,format,draw};
}));
