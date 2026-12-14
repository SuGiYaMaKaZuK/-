(function(root,factory) {
  const api=factory(root.CardStudio || require('./studio'),root.CardStudioArt || require('./studio-art'));
  if (typeof module==='object' && module.exports) module.exports=api;
  root.CardStudioScenes=api;
}(typeof window!=='undefined'?window:this,function(studio,art) {
  'use strict';
  const {tau,clamp,ease,smooth,mix,arc,circle,path,rect,poly,line,gradient,contrast,label,lines,block,image,landscape}=art;
  const dark='#101524';
  const unit=p=>Math.min(p.width,p.height)/1080;
  function reveal(p,t,delay=0) {
    const s=p[p.mode], speed=Math.min(1,p.duration/1.65);
    const enter=s.motion==='none'?1:ease((t/speed-delay)/.53);
    const exit=s.motion==='both'?smooth((p.duration-t)/speed/.38):1;
    return Math.min(enter,exit);
  }
  function nameplate({c,p,s,t,w,h,u,images}) {
    const a=reveal(p,t), b=reveal(p,t,.12), d=reveal(p,t,.21);
    if(!a)return;
    const right=s.anchor.endsWith('r'),top=s.anchor.startsWith('t'),middle=s.anchor==='bc';
    const k=Math.min(s.size/100,w*.91/830);
    const x=middle?(w-830*k)*.5:right?w-58-830*k:58,y=top?75:h-68-232*k;
    c.translate(x+(1-a)*(right?112:-112),y);c.scale(k,k);c.globalAlpha=a;
    c.save();path(c,0,0,830*a,242);c.clip();
    poly(c,s.accent,28,57,830,57,795,232,28,232);
    poly(c,'#0c1224f5',28,46,818,46,785,220,28,220);
    // A thin angled finishing line follows the colour strip as it unfolds.
    line(c,791,68,766,198,3,s.accent);
    c.globalAlpha*=b;
    if (s.tag) {
      poly(c,s.accent,181,8,459,8,446,65,181,65);
      label(c,s,s.tag,322,37,28,215,contrast(s.accent),'center',800);
    }
    c.translate(0,14*(1-d));
    label(c,s,s.name,242,s.role?119:139,77,498,s.ink,'left',800);
    c.globalAlpha*=d;
    label(c,s,s.role,245,183,33,485,'#c7d0e0','left',500);
    c.restore();
    c.translate(114,126);c.scale(.78+.22*a,.78+.22*a);
    circle(c,0,0,108,s.accent);circle(c,0,0,101,dark);
    circle(c,0,0,92,gradient(c,-95,-75,70,85,[s.accent,'#293551']));
    if(images[0]) {
      c.beginPath();arc(c,0,0,92);c.clip();
      image(c,images[0],p.cards[0],u*k,-92,-92,184,184);
    } else {
      const initial=Array.from(s.name.trim())[0] || 'N';
      label(c,s,initial,0,3,99,144,s.ink,'center',800);
    }
  }
  function chapter({c,p,s,t,w,h,u,images}) {
    const a=reveal(p,t),b=reveal(p,t,.13),d=reveal(p,t,.23);
    if (!a) return;
    const portrait=w<h*1.13,margin=82;
    c.globalAlpha=a;
    if(images[0]){
      image(c,images[0],p.cards[0],u,0,0,w,h);
      c.save();c.globalAlpha*=s.shade/100;rect(c,0,0,w,h,'#071020');c.restore();
    } else if (p.backgroundMode==='solid') {
      const r=Math.max(w,h);
      const g=c.createRadialGradient(w*.88,h*.28,0,w*.88,h*.28,r*.73);
      g.addColorStop(0,s.accent+'51');g.addColorStop(.56,'#48347617');g.addColorStop(1,'#02060f5a');
      rect(c,0,0,w,h,g);
    }
    const centerX=portrait?w*.5:w*.78,centerY=portrait?h*.29:h*.5;
    const radius=Math.min(338,w*.195)*(portrait?1.28:1);
    c.save();c.translate(centerX,centerY);
    c.rotate((1-a)*-.5);
    for(let i=0;i<4;i++){
      c.beginPath();c.arc(0,0,radius*(.88+i*.09),-1.04,-1.04+tau*a);
      c.strokeStyle=i===1?s.accent+'c9':s.ink+'38';c.lineWidth=i===1?3:1.8;c.stroke();
    }
    for(let i=0;i<64;i++){
      c.rotate(tau/64);
      rect(c,-1.2,-radius*1.08,2.4,i%8?9:22,i%8?s.ink+'75':s.accent);
    }
    c.rotate(-.65*a);circle(c,0,-radius*.97,13,s.accent);
    c.restore();
    c.globalAlpha=b;
    label(c,s,s.number,centerX,centerY+10+(1-b)*78,radius*1.17,radius*1.48,s.accent,'center',800);
    const x=portrait?w/2:margin, y=portrait?h*.68:h*.5, avail=portrait?w-2*margin:w*.545, align=portrait?'center':'left';
    const start=portrait?x-avail*.5:x;
    rect(c,start,y-204,avail*b,3,s.ink+'60');
    rect(c,start,y-208,116*b,11,s.accent);
    label(c,s,s.tag,x,y-135,42,avail,s.accent,align);
    c.save();path(c,start-5,y-92,avail+10,208);c.clip();
    block(c,s,s.title,x,y+10+(1-b)*186,146,avail,202,s.ink,align);
    c.restore();
    c.globalAlpha=d;
    label(c,s,s.subtitle,x,y+186+(1-d)*38,47,avail,s.ink,align,500);
  }
  function shade(c,x,y,r,w,h,alpha) {
    if(!alpha)return;
    c.save();c.globalAlpha*=alpha;c.fillStyle='#030617';
    c.beginPath();c.rect(0,0,w,h);c.moveTo(x+r,y);arc(c,x,y,r);c.fill('evenodd');c.restore();
  }
  function pointer({c,p,s,t,w,h}) {
    const a=reveal(p,t), b=reveal(p,t,.14),d=reveal(p,t,.26);
    if(!a)return;
    const x=s.x*w/100,y=s.y*h/100,r=s.radius*10.8;
    const right=(s.side==='auto'?x<w*.5:s.side==='right');
    const boxW=Math.min(562,w*.43), boxH=s.detail?155:103;
    const left=clamp(right?x+r+190:x-r-190-boxW,32,w-32-boxW);
    const anchor=right?left:left+boxW;
    const ay=clamp(y+(y<h*.45?1:-1)*(r+171),boxH/2+40,h-boxH/2-40);
    const turnX=anchor+(right?-1:1)*58;
    shade(c,x,y,r*a,w,h,a*s.shade/100);
    c.globalAlpha=a;
    circle(c,x,y,r*a+3,null,10,'#060a1977');circle(c,x,y,r*a,null,6,s.accent);
    circle(c,x,y,9*a,s.accent,4,'#101623');
    const offset=Math.min(1,r*a/Math.max(1,Math.hypot(turnX-x,ay-y)));
    const startX=x+(turnX-x)*offset,startY=y+(ay-y)*offset;
    for(const [stroke,weight] of [['#0407189e',10],[s.accent,4]]){
      c.beginPath();c.moveTo(startX,startY);
      c.lineTo(mix(startX,turnX,b),mix(startY,ay,b));
      if(b===1)c.lineTo(mix(turnX,anchor,d),ay);
      c.strokeStyle=stroke;c.lineWidth=weight;c.lineJoin='round';c.stroke();
    }
    c.globalAlpha=d;
    if(!d)return;
    const y0=ay-boxH/2;
    c.translate((1-d)*(right?-32:32),0);
    rect(c,left,y0,boxW,boxH,'#101523f7',14);
    rect(c,right?left:left+boxW-9,y0+12,9,boxH-24,s.accent,3);
    label(c,s,s.title,left+36,ay-(s.detail?25:0),53,boxW-72,s.ink);
    if (s.detail) label(c,s,s.detail,left+38,ay+33,34,boxW-76,'#ced8ea','left',500);
  }
  function loupe({c,p,s,t,w,h,u,images}) {
    const x=w*s.x/100,y=h*s.y/100,a=reveal(p,t),b=reveal(p,t,.08),r=s.radius*10.8;
    const source=()=>image(c,images[0],p.cards[0],u,0,0,w,h,'cover',false);
    if (s.base==='show') source();
    if (!a) return;
    const radius=a*r;
    if(s.base==='show')shade(c,x,y,radius,w,h,s.shade*a/100);
    c.save();
    c.beginPath();arc(c,x,y,radius);c.clip();
    c.translate(x,y);const zoom=1+b*(s.zoom-1);c.scale(zoom,zoom);c.translate(-x,-y);
    source();c.restore();
    c.globalAlpha=a;
    circle(c,x,y,radius+5,null,14,'#0c1424a6');
    circle(c,x,y,radius,null,8,s.accent);
    circle(c,x,y,Math.max(1,radius-12),null,2,'#ffffff99');
    const caption=s.tag || '× '+Number(s.zoom.toFixed(1));
    const tw=clamp(142+Math.max(0,caption.length-5)*23,134,340);
    const tx=clamp(x,tw/2+12,w-tw/2-12),ty=clamp(y+radius,40,h-44);
    rect(c,tx-tw/2,ty-34,tw,68,s.accent,34);
    rect(c,tx-tw/2+5,ty-29,tw-10,58,dark,29);
    label(c,s,caption,tx,ty,37,tw-32,s.ink,'center',800);
  }
  function compare({c,p,s,t,w,h,u,images}) {
    const horizontal=['left','right'].includes(s.direction);
    const reverse=['up','left'].includes(s.direction);
    const progress=studio.compareFraction(p,t);
    const length=horizontal?w:h,position=(reverse?1-progress:progress)*length;
    const split=(i,x,y,width,height,first)=>{
      if(width<.01 || height<.01)return;
      c.save();path(c,x,y,width,height);c.clip();
      image(c,images[i],p.cards[i],u,0,0,w,h,'cover',i===1);
      const text=i?s.after:s.before;
      if(text && width>170 && height>105){
        const tw=Math.min(430,Math.max(164,63+Array.from(text).length*31),width-68);
        const tx=(horizontal && !first?x+width-36-tw/2:36+tw/2),ty=horizontal || first?77:h-77;
        c.globalAlpha=clamp((width-170)/90)*clamp((height-105)/72);
        rect(c,tx-tw/2,ty-35,tw,70,i?s.accent:'#101524ed',11);
        label(c,s,text,tx,ty,36,tw-38,i?contrast(s.accent):s.ink,'center',800);
      }
      c.restore();
    };
    split(reverse?0:1,0,0,horizontal?position:w,horizontal?h:position,true);
    split(reverse?1:0,horizontal?position:0,horizontal?0:position,horizontal?w-position:w,horizontal?h:h-position,false);
    c.globalAlpha=clamp(Math.min(progress,1-progress)*16);
    c.translate(horizontal?position:w/2,horizontal?h/2:position);
    if(!horizontal)c.rotate(Math.PI/2);
    const span=horizontal?h:w;
    rect(c,-7,-span/2,14,span,'#141b2861');rect(c,-3,-span/2,6,span,s.accent);
    circle(c,0,0,52,'#101524',6,s.accent);
    for(let i=0;i<2;i++){
      c.rotate(Math.PI);line(c,10,-16,26,0,5,s.accent);line(c,26,0,10,16,5,s.accent);
    }
  }
  function timer({c,p,s,t,w,h}) {
    const {label:value,fraction,alert}=studio.clockFrame(p,t);
    const accent=alert?s.alert:s.accent;
    const full=s.anchor==='center', k=s.size/100*(full?1:.6);
    const edge=335*k+42;
    c.translate(full?w/2:s.anchor[1]==='r'?w-edge:edge,full?h/2:s.anchor[0]==='t'?edge:h-edge);
    c.scale(k,k);
    circle(c,0,0,326,'#0d1324ee',2,'#ffffff46');
    circle(c,0,0,295,null,20,'#455065');
    if(fraction>0){
      c.lineCap='round';
      c.beginPath();c.arc(0,0,295,-tau/4,tau*(fraction-.25));c.strokeStyle=accent;c.lineWidth=20;c.stroke();
      circle(c,295*Math.sin(fraction*tau),-295*Math.cos(fraction*tau),13,'#ffffff');
    }
    c.save();
    for(let i=0;i<60;i++){
      rect(c,-2,-263,4,i%5?8:23,i/60<=fraction?accent:'#66738f');
      c.rotate(tau/60);
    }
    c.restore();
    const withTitle=!!s.title;
    const digits=s.format==='seconds'?252:164;
    label(c,s,value,0,withTitle?17:4,digits,452,s.ink,'center',800);
    if(withTitle)label(c,s,s.title,0,-145,41,324,accent,'center',700);
    rect(c,-40,166,80,8,accent,4);
  }
  const layoutCache=new WeakMap();
  function captions({c,p,s,t,w,h}) {
    let items;
    try {items=studio.cues(p);} catch (_) {return;}
    const i=studio.cueAt(items,t);
    if(i<0)return;
    const cue=items[i],time=Math.min(.17,(cue.to-cue.from)*.27);
    const a=s.motion==='cut'?1:smooth(Math.min(t-cue.from,cue.to-t)/time);
    // Always show a one-frame subtitle even when it starts on the first sampled frame.
    c.globalAlpha=cue.to-cue.from<=3/p.fps?1:Math.max(a,Math.min(1,.45/(time*p.fps)));
    const size=(w<h?63:76)*s.size/100;
    const width=w*.87, y=s.position==='bottom'?h*.86:s.position==='top'?h*.14:h*.5;
    const key=[cue.text,w,h,size,s.font].join('\u0000');
    let cached=layoutCache.get(c);
    if(!cached || cached.key!==key) {
      const run=lines(c,s,cue.text,size,width,h*.46);
      c.font='700 '+run.size+'px '+art.family(s,cue.text);
      const bw=Math.min(width,Math.max(...run.rows.map(row=>c.measureText(row).width)));
      cached={key,run,bw};layoutCache.set(c,cached);
    }
    const {run,bw}=cached,boxH=run.gap*run.rows.length+30,boxW=bw+72;
    const mid=clamp(y,boxH/2+42,h-boxH/2-42);
    c.translate(w/2,mid+(s.motion==='slide'?(1-a)*33:0));
    if (s.style==='panel') {
      rect(c,-boxW/2,-boxH/2,boxW,boxH,'#090d18e8',14);
      rect(c,-boxW/2,-boxH/2+9,9,boxH-18,s.accent,4);
    }
    run.rows.forEach((value,j)=>{
      const cy=(j-(run.rows.length-1)/2)*run.gap;
      if(s.style==='marker')rect(c,-bw/2-15,cy+run.size*.1,bw+30,run.size*.46,s.accent);
      if(s.style==='stroke') {
        c.shadowColor='#00000099';c.shadowOffsetY=4;c.shadowBlur=5;
      }
      label(c,s,value,0,cy,run.size,width,s.ink,'center',700,s.style==='panel'?0:run.size*(s.style==='stroke'?.13:.077));
    });
  }
  function ranking({c,p,s,t,w,h,u,images}) {
    const rows=studio.rankList(s), k=Math.min(1,(w-100)/1430,(h-80)/(180+s.count*159));
    const speed=Math.min(1,p.duration/3.5);
    c.translate(w/2-715*k,h/2-(146+rows.length*159)*k/2);c.scale(k,k);
    const heading=ease(t/speed/.53);
    const max=Math.max(1,...rows.map(row=>row.score));
    c.save();c.globalAlpha=heading;
    c.translate(0,35*(1-heading));
    rect(c,0,0,1430,119,'#101526ee',19);
    rect(c,29,29,10,61,s.accent,4);
    label(c,s,s.title,69,60,62,1195,s.ink);
    for(let i=0;i<3;i++)rect(c,1298+i*31,76-i*18,22,16+i*18,s.accent,3);
    c.restore();
    for (const [rank,row] of rows.entries()) {
      const elapsed=(t-studio.start(p,row.i))/speed;
      const a=ease(elapsed/.57),fill=ease((elapsed-.12)/.83);
      if(!a)continue;
      const color=rank===0?s.accent:'#536586',top=rank===0;
      c.save();c.globalAlpha=a;c.translate(148*(1-a),139+rank*159);
      rect(c,0,0,1430,142,top?'#1c253af7':'#101626ee',17);
      if(top){path(c,0,0,1430,142,17);c.lineWidth=3;c.strokeStyle=s.accent;c.stroke();}
      rect(c,18,18,103,106,top?color:'#293247',13);
      label(c,s,String(rank+1).padStart(2,'0'),69,72,55,89,top?contrast(color):s.ink,'center',800);
      const hasArt=!!images[row.i];
      if(hasArt){
        c.save();circle(c,205,71,54,'#0c101f');c.clip();
        image(c,images[row.i],p.cards[row.i],u*k,151,17,108,108);c.restore();
      }
      const x=hasArt?290:157;
      label(c,s,row.name,x,69,50,560-x-25,s.ink);
      rect(c,568,57,503,29,'#3a4559',14);
      rect(c,568,57,503*fill*row.score/max,29,top?color:gradient(c,568,0,1071,0,['#728ec1',s.accent]),14);
      const score=Math.round(row.score*fill).toLocaleString('en-US');
      label(c,s,score,s.unit?1299:1385,72,52,s.unit?194:273,top?s.accent:s.ink,'right',800);
      if(s.unit)label(c,s,s.unit,1314,77,31,85,'#cfd6ea');
      c.restore();
    }
  }

  // Blur only the duplicate backdrop on a small reusable surface. The central
  // image always uses the original decode at its full visible resolution.
  const backdrops=new WeakMap();
  function backdrop(g) {
    const {c,w,h,images,makeCanvas}=g;
    const smallW=Math.ceil(w/6),smallH=Math.ceil(h/6);
    let layer=backdrops.get(c);
    if(!layer || layer.width!==smallW || layer.height!==smallH){
      if (makeCanvas) layer=makeCanvas(smallW,smallH);
      else if (typeof document!=='undefined') {
        layer=document.createElement('canvas');layer.width=smallW;layer.height=smallH;
      } else layer=new c.canvas.constructor(smallW,smallH);
      backdrops.set(c,layer);
    }
    const b=layer.getContext('2d');
    b.save();b.clearRect(0,0,smallW,smallH);
    b.scale(smallW/w,smallH/h);
    b.filter='blur(6px)';
    if(images[0]) {
      const img=images[0],iw=img.videoWidth||img.naturalWidth||img.width,ih=img.videoHeight||img.naturalHeight||img.height;
      if(iw && ih){
        const scale=Math.max((w+260)/iw,(h+260)/ih);
        b.drawImage(img,(w-iw*scale)/2,(h-ih*scale)/2,iw*scale,ih*scale);
      }
    } else {
      // Draw the entire still before blurring, not each individual mountain.
      b.filter='none';landscape(b,0,0,w,h,false);
      b.filter='blur(6px)';b.drawImage(layer,-120,-120,w+240,h+240);
    }
    b.restore();
    c.drawImage(layer,0,0,w,h);
  }
  function shorts(g) {
    const {c,p,s,t,w,h,u,images}=g;
    const area=h*s.height/100, gap=(h-area)/2;
    if (s.backdrop==='blur') {
      rect(c,0,0,w,h,'#101526');backdrop(g);
      c.save();c.globalAlpha*=s.shade/100;rect(c,0,0,w,h,'#040b1a');c.restore();
    }
    image(c,images[0],p.cards[0],u,0,gap,w,area,s.fit,false);
    const speed=Math.min(.55,p.duration/3), show=ease(t/speed);
    const band=Math.max(34,Math.min(gap*.70,h*.162));
    const fontSize=(w<h?90:74)*s.size/100;
    c.save();c.globalAlpha=show;
    c.translate(0,(1-show)*38);
    const top=Math.max(80,gap*.59),bottom=h-Math.max(80,gap*.60);
    c.shadowColor='#0008';c.shadowBlur=6;
    block(c,s,s.headline,w/2,top,fontSize,w*.87,band,s.ink);
    block(c,s,s.footer,w/2,bottom,fontSize*.70,w*.87,band*.8,s.ink);
    c.restore();
    if(s.headline && gap>145) rect(c,w/2-w*.085*show,gap*.89,w*.17*show,8,s.accent,4);
  }
  function stinger({c,p,s,t,w,h,u,images}) {
    const vertical=['down','up'].includes(s.direction),flip=['left','up'].includes(s.direction);
    const total=Math.ceil(p.duration*p.fps-1e-8), last=Math.max(2,total-1),cut=studio.cutFrame(p);
    const frame=clamp(t*p.fps,0,last),progress=frame<cut?.5*frame/cut:.5+.5*(frame-cut)/(last-cut);
    const travel=.5-s.hold/200, angle=Math.tan(s.tilt*Math.PI/180);
    const span=vertical?h:w,cross=vertical?w:h,pad=Math.abs(angle)*cross*.5+4;
    const enter=smooth(progress/travel),exit=smooth((progress-1+travel)/travel);
    const start=mix(-pad,span+pad,exit),end=mix(-pad,span+pad,enter);
    if(progress<=0 || progress>=1)return;
    c.save();
    if(vertical)c.transform(0,1,1,0,0,0);
    if(flip){c.translate(span,0);c.scale(-1,1);}
    c.translate(-angle*cross*.5,0);c.transform(1,0,angle,1,0,0);
    const stripe=Math.min(span*.125,180);
    rect(c,start,0,end-start,cross,gradient(c,0,0,span,cross,[s.accent,'#171e34']));
    rect(c,end-stripe,0,stripe,cross,s.accent);
    rect(c,end-1.35*stripe,0,stripe*.14,cross,s.ink);
    rect(c,start,0,Math.min(stripe*.44,end-start),cross,s.accent);
    rect(c,start+stripe*.6,0,Math.min(stripe*.1,Math.max(0,end-start-stripe*.6)),cross,s.ink);
    c.save();path(c,start,0,end-start,cross);c.clip();
    for(let i=0;i<15;i++){
      const x=i*span/12-100;
      line(c,x,0,x,cross,2,s.ink+'17');
    }
    c.restore();c.restore();
    const a=smooth((Math.min(progress,1-progress)-travel*.48)/(travel*.52));
    if(!a)return;
    const k=Math.min(s.size/100,(w-60)/1180,(h-60)/(images[0]?850:440));
    c.translate(w/2,h/2);c.scale(k*(.78+.22*a),k*(.78+.22*a));c.globalAlpha=a;
    const withLogo=!!images[0], hasText=!!s.title || !!s.subtitle;
    if (withLogo) image(c,images[0],p.cards[0],u*k,-335,hasText?-364:-240,670,480,'contain');
    const ty=withLogo?225:s.subtitle?-45:0;
    if (s.title) label(c,s,s.title,0,ty,withLogo?143:238,1100,s.ink,'center',900);
    if (s.subtitle) label(c,s,s.subtitle,0,ty+(s.title?(withLogo?136:194):0),57,960,s.ink,'center',600);
  }
  const drawScene={nameplate,chapter,pointer,loupe,compare,timer,captions,ranking,shorts,stinger};
  function draw(c,p,t,images=[],makeCanvas) {
    const u=unit(p),w=p.width/u,h=p.height/u;
    c.save();
    try {
      c.scale(u,u);c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
      if(p.backgroundMode==='solid')rect(c,0,0,w,h,p.backgroundColor);
      drawScene[p.mode]({c,p,s:p[p.mode],t,w,h,u,images,makeCanvas});
    } finally {c.restore();}
  }
  // Safe only for stationary media. A negative state means draw every frame.
  function stillState(p,t) {
    const s=p[p.mode];
    switch(p.mode) {
      case 'timer':return -1;
      case 'captions':{
        const items=studio.cues(p),i=studio.cueAt(items,t);
        if(i===-1)return 0;
        const cue=items[i],edge=Math.min(.17,(cue.to-cue.from)*.27);
        return s.motion==='cut' || (t>=cue.from+edge && t<=cue.to-edge)?i+1:-1;
      }
      case 'compare':{
        if(s.travel==='fixed')return 0;
        const f=studio.compareFraction(p,t);
        return f===0 || f===1?f:-1;
      }
      case 'ranking':return t>=(.22+.27*(s.count-1)+.95)*Math.min(1,p.duration/3.5)?0:-1;
      case 'shorts':return t>=Math.min(.55,p.duration/3)?0:-1;
      case 'stinger':return -1;
      default:return reveal(p,t,.26)===1?0:-1;
    }
  }
  function thumbnail(canvas,p,t=studio.sampleTime(p)) {
    const c=canvas.getContext('2d'), w=canvas.width,h=canvas.height;
    c.save();c.clearRect(0,0,w,h);
    rect(c,0,0,w,h,gradient(c,0,0,w,h,['#2d354d','#0d101b']));
    if(p.mode==='nameplate'||p.mode==='pointer'||p.mode==='captions'){
      landscape(c,0,0,w,h,p.mode==='nameplate');
      rect(c,0,0,w,h,'#080d1d55');
    }
    const scale=Math.min(w/p.width,h/p.height);
    c.translate((w-p.width*scale)/2,(h-p.height*scale)/2);c.scale(scale,scale);
    path(c,0,0,p.width,p.height);c.clip();draw(c,p,t);
    c.restore();
  }
  return {draw,thumbnail,stillState};
}));
