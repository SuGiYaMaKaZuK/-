(function(root,factory){
  const api=factory(root.CardImpact || require('./impact'),root.CardImpactTitle || require('./impact-title'),root.CardFonts || require('./fonts'));
  if(typeof module==='object' && module.exports)module.exports=api;
  root.CardImpactArt=api;
}(typeof window!=='undefined'?window:this,function(scene,title,fonts){
  'use strict';
  const clamp=t=>Math.max(0,Math.min(1,t));
  const sans='"Yu Gothic","Meiryo","Noto Sans CJK JP",sans-serif';
  const white='#fffefe',black='#110f15';
  function ink(c,color,k,blur,stroke) {
    c.shadowColor=color;c.shadowBlur=blur*k;c.lineJoin='round';
    c.strokeStyle=color;c.lineWidth=stroke;
  }
  // Fit the ink bounds rather than the font's line box so that kana, punctuation
  // and a change of Japanese font never move the center of a caption.
  function metrics(c,text,font) {
    c.font='700 100px '+fonts.family(font,sans);
    c.textAlign='left';c.textBaseline='alphabetic';
    const m=c.measureText(text);
    const l=m.actualBoundingBoxLeft||0,a=m.actualBoundingBoxAscent||83;
    // Some Canvas implementations report only the final fallback run in
    // actualBoundingBoxRight. Use the complete advance in that case.
    const bounds=l+(m.actualBoundingBoxRight || m.width), valid=bounds>m.width*.78;
    return {w:Math.max(1,valid?bounds:m.width),h:Math.max(1,a+(m.actualBoundingBoxDescent || 0)),l:valid?l:0,a};
  }
  function caption(c,k,text,font,x,y,width,height,style) {
    if (!text || !text.trim()) return;
    c.save();text=text.trim().normalize('NFC');
    const m=metrics(c,text,font), opt=style || {};
    const scale=Math.min(height/m.h,width/(m.w*(opt.squash || .76)),height/54);
    const sx=opt.fit?width/m.w:Math.min(scale*(opt.aspect || 1),width/m.w),sy=opt.fit?height/m.h:scale;
    c.translate(x,y);c.scale(sx,sy);
    const u=m.l-m.w/2,v=m.a-m.h/2;
    const edge=opt.edge || black, color=opt.color || white;
    ink(c,edge,k,opt.blur===undefined?7:opt.blur,(opt.stroke===undefined?3:opt.stroke)/Math.max(.01,sy));
    if(opt.outline){
      c.strokeText(text,u,v);c.shadowBlur=0;
      c.strokeStyle=color;c.lineWidth=opt.outline/sy;c.strokeText(text,u,v);
    }else{
      if(opt.stroke!==0)c.strokeText(text,u,v);
      c.fillStyle=color;c.fillText(text,u,v);
      c.shadowBlur=0;
      if(opt.weight!==0){c.strokeStyle=color;c.lineWidth=opt.weight || 1.75;c.strokeText(text,u,v);}
    }
    c.restore();
  }
  function grid(c,f,left,top,w,h) {
    if (f<200)return;
    const a=clamp((f-202)/5);
    c.save();c.strokeStyle='rgba(33,32,49,'+(.49*a)+')';c.lineWidth=1.55;c.beginPath();
    const spacing=40.65+30*(1-a)**3;
    const ox=640-(f<549?36.3:f<675?24.8:8.5),oy=360;
    for(let x=ox+Math.ceil((left-ox)/spacing)*spacing;x<left+w;x+=spacing){c.moveTo(x,top);c.lineTo(x,top+h);}
    for(let y=oy+Math.ceil((top-oy)/spacing)*spacing;y<top+h;y+=spacing){c.moveTo(left,y);c.lineTo(left+w,y);}
    c.stroke();c.restore();
  }
  function media(c,source,p,slot,scale) {
    if(source.empty)return;
    const img=source.layer || source,b=scene.box(p,slot);
    const w=img.videoWidth || img.naturalWidth || img.width,h=img.videoHeight || img.naturalHeight || img.height;
    if(!w || !h)return;
    const rect=source.rect || scene.mediaRect(p,slot,w,h);
    c.save();c.beginPath();c.rect(b.x,b.y,b.width,b.height);c.clip();
    c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
    c.drawImage(img,b.x+rect.x/scale,b.y+rect.y/scale,rect.width/scale,rect.height/scale);
    c.restore();
  }
  function film(c,k,fill) {
    c.save();c.lineJoin='round';
    ink(c,black,k,3,3.5);c.fillStyle=black;
    c.beginPath();c.moveTo(262,255);c.bezierCurveTo(361,222,512,240,590,303);
    c.bezierCurveTo(490,264,350,307,272,348);c.quadraticCurveTo(262,313,262,255);c.fill();c.stroke();
    c.shadowBlur=0;c.fillStyle=fill;
    function curve(t,b) {
      // Cubic edges give the film its shallow perspective curl.
      const v=1-t,a=v*v*v,d=t*t*t,x=3*t*v*v,y=3*t*t*v;
      return b?[272*a+350*x+490*y+590*d,348*a+307*x+264*y+303*d]:
        [262*a+361*x+512*y+590*d,255*a+222*x+240*y+303*d];
    }
    function point(t,h) {
      const a=curve(t,false),b=curve(t,true);
      return [a[0]+(b[0]-a[0])*h,a[1]+(b[1]-a[1])*h];
    }
    function rect(t,width,a,b){
      const r=Math.min(.98,t+width);
      c.beginPath();c.moveTo(...point(t,a));c.lineTo(...point(r,a));c.lineTo(...point(r,b));
      c.lineTo(...point(t,b));c.closePath();c.fill();
    }
    for(let t=.006;t<.91;t+=.166)rect(t,.15,.15,.85);
    for(let t=.006;t<.875;t+=.021){rect(t,.009,.037,.108);rect(t,.009,.89,.96);}
    c.lineWidth=2.5;c.strokeStyle='#302e37';c.shadowBlur=3*k;
    c.beginPath();c.moveTo(412,295);c.lineTo(531,277);
    c.bezierCurveTo(545,275,541,232,578,254);c.bezierCurveTo(592,263,589,280,575,283);
    c.lineTo(428,303);c.quadraticCurveTo(417,304,412,295);c.closePath();
    c.moveTo(548,277);c.bezierCurveTo(545,253,566,249,578,264);
    c.quadraticCurveTo(583,276,571,276);c.lineTo(548,277);c.closePath();
    c.stroke();c.fill('evenodd');
    c.beginPath();c.moveTo(442,225);c.quadraticCurveTo(452,221,461,231);c.lineTo(549,337);
    c.bezierCurveTo(574,367,507,385,511,340);c.quadraticCurveTo(521,319,513,313);c.closePath();
    c.moveTo(526,325);c.lineTo(549,348);c.bezierCurveTo(550,374,503,352,526,325);c.closePath();
    c.stroke();c.fill('evenodd');c.restore();
  }
  function glint(c,k,fill,dim) {
    c.save();
    for(const [x,y,r] of [[859,296,55],[900,226,20],[919,350,22],[830,334,15],[804,268,11],[879,271,9],[832,279,7]]) {
      const light=c.createRadialGradient(x,y,0,x,y,r*.82);
      light.addColorStop(0,fill);light.addColorStop(.44,dim?'#85848944':'#ffffff50');
      light.addColorStop(1,dim?'#85848900':'#ffffff00');
      c.fillStyle=light;c.fillRect(x-r,y-r,2*r,2*r);
      c.save();c.translate(x,y);c.scale(1,r>40?1.24:1.33);
      c.beginPath();c.moveTo(0,-r);
      for(let quarter=0;quarter<4;quarter++){
        c.bezierCurveTo(r*.075,-r*.09,r*.09,-r*.075,r,0);
        c.rotate(Math.PI/2);
      }
      c.closePath();
      ink(c,'#322c3a',k,4,dim?2.2:1.3);c.stroke();
      c.shadowColor=fill;c.shadowBlur=dim?3*k:7*k;c.fillStyle=fill;c.fill();c.restore();
    }
    c.restore();
  }
  function rise(c,age) {
    if(age<8){
      const i=Math.max(0,Math.floor(age));
      c.globalAlpha*=[.026,.047,.104,.175,.39,.79,.89,.94][i];
      c.translate(0,[405,361,294,225,161,68,31,12][i]);
    }
  }
  function diagram(c,k,p,f,images,scale) {
    const s=p.impact;
    if(f<425)return;
    const dim=f>=671 && !!s.summary.trim(), fill=dim?'#858489':white;
    c.save();rise(c,f-425);
    caption(c,k,s.heading,s.boardFont,640,70,680,62,{color:fill});
    c.save();ink(c,black,k,6,13);
    function lines(width,color){
      c.lineWidth=width;c.strokeStyle=color;c.beginPath();c.rect(192.5,126.5,895,513.5);
      c.moveTo(640,130);c.lineTo(640,637);c.moveTo(196,379.5);c.lineTo(1084,379.5);c.stroke();
    }
    lines(12,'#211e29');c.shadowBlur=0;lines(8,fill);c.restore();c.restore();
    for(let n=1;n<=4;n++){
      const age=f-scene.entry(p,n);
      if(age<0)continue;
      c.save();rise(c,age);
      const left=n%2, up=n<3, x=left?414:859;
      const text=s[['nw','ne','sw','se'][n-1]],hasMedia=!!images[n];
      const showArt=hasMedia || (up && s.icons);
      const y=showArt?(up?(left?185:178):432):up?252:510;
      if(hasMedia) {
        if(dim)c.globalAlpha*=.43;
        media(c,images[n],p,n,scale);
        if(dim)c.globalAlpha/=.43;
      }else if(showArt) {
        if(!text)c.translate(0,-42);
        if(left)film(c,k,fill);else glint(c,k,fill,dim);
      }
      if(n===3){
        if(text.trim() && !s.boardFont){
          const width=Math.min(372,Array.from(text).length*61);
          c.save();c.strokeStyle=dim?'#5013224a':'#b91b3f60';c.lineWidth=.9;
          c.beginPath();
          for(let dx=-width/2;dx<=width/2;dx+=15){c.moveTo(x+dx,y-34);c.lineTo(x+dx,y+34);}
          for(let dy=-30;dy<=30;dy+=10){c.moveTo(x-width/2-4,y+dy);c.lineTo(x+width/2+4,y+dy);}c.stroke();c.restore();
        }
        caption(c,k,text,s.boardFont,x-3,y+2,384,52,{color:dim?'#790016':'#cd0020',outline:3,edge:fill,blur:7,stroke:5});
      }else {
        caption(c,k,text,s.boardFont,x,y,393,up?54:46,{aspect:left?.83:1,color:fill,weight:up?2.2:1.6});
      }
      c.restore();
    }
  }
  // Two separate patterns, held 4+1 frames. Keep the bands and copy fully
  // deterministic across seeking, rendering, repeated frames and resolution.
  function banner(c,k,s,f,surface) {
    if(!s.summary.trim())return;
    function draw(ctx){caption(ctx,k,s.summary,s.boardFont,640,385,1060,88,{edge:s.boardColor,blur:19,stroke:5.5});}
    if(f>=676 || !s.glitch){draw(c);return;}
    const alt=f>=675, stripe=alt?[[0,369,135,4],[0,598,63,8],[0,661,282,6],[0,694,127,10],
      [1054,0,226,14],[1152,40,128,9],[1230,135,50,14],[1046,197,234,15],[1035,279,245,12],[1040,419,240,4]]:
      [[0,7,130,5],[0,78,129,1],[0,171,278,12],[0,193,188,10],[0,350,29,2],
        [0,418,121,3],[0,458,136,12],[0,504,157,15],[0,530,126,15],
        [1190,51,90,2],[1090,121,190,6],[1125,474,155,5],[1147,558,133,12],[1179,625,101,4]];
    c.fillStyle='#ffffffeb';
    for(const [x,y,w,h] of stripe)c.fillRect(x,y,w,h);
    const canvas=surface('bands',1280,178), ctx=canvas.getContext('2d');
    ctx.save();ctx.scale(k,k);ctx.translate(0,-296);draw(ctx);ctx.restore();
    const jumps=alt?[0,-3,14,22,0,-12,3,-1,-8,13]:[4,18,-10,-3,-27,14,-4,21,-14,9,-29,-5,11,5];
    for(let y=0,n=0;y<178;n++){
      const h=Math.min(178-y,4+(n*7)%9),dx=jumps[n%jumps.length];
      const sy=Math.round(y*k),sh=Math.round((y+h)*k)-sy;
      if(sh)c.drawImage(canvas,0,sy,canvas.width,sh,dx,296+sy/k,1280,sh/k);
      y+=h;
    }
  }
  function columns(c,k,s,f) {
    const lines=s.columns.replace(/\r\n?/g,'\n').split('\n').map(t=>Array.from(t.normalize('NFC')));
    const count=Math.max(8,...lines.map(line=>line.length)), step=66.8*8/count;
    const spacing=Math.min(101,1.52*step);
    const t=clamp((f-887)/146), zoom=1+.068*t;
    c.save();c.translate(1170,96-6*t);c.scale(zoom,zoom);
    for(let i=0;i<lines.length;i++){
      const x=-32-i*spacing;
      c.save();c.font='700 '+step+'px '+fonts.family(s.columnsFont,sans);
      c.lineJoin='round';c.textAlign='center';c.textBaseline='alphabetic';
      for(let j=0;j<lines[i].length;j++){
        const ch=lines[i][j],y=j*step;
        const m=c.measureText(ch),center=step/2+((m.actualBoundingBoxAscent || 0)-(m.actualBoundingBoxDescent || 0))/2;
        c.save();c.translate(x,y+step/2);
        if('ー〜…（）「」【】－―'.includes(ch))c.rotate(Math.PI/2);
        if('、。'.includes(ch))c.translate(step*.58,-step*.31);
        ink(c,white,k,8,step*.065);c.strokeText(ch,0,center-step/2,step);
        c.shadowBlur=0;c.fillStyle=s.columnsColor;c.fillText(ch,0,center-step/2,step);
        c.strokeStyle=s.columnsColor;c.lineWidth=step*.013;c.strokeText(ch,0,center-step/2,step);
        c.restore();
      }
      c.restore();
    }
    c.restore();
  }
  function pair(c,k,head,tail,font,color,y,bottom) {
    const h=bottom?64:99,b=bottom?56:70;
    const natural=(value,height)=>{
      if(!value.trim())return 0;
      const m=metrics(c,value,font);return m.w*height/Math.max(54,m.h);
    };
    const gap=head && tail?(bottom?28:41):0;
    let l=natural(head,h),r=natural(tail,b);
    const available=bottom?1050:1012;
    const fit=Math.min(1,(available-gap)/Math.max(1,l+r));
    const dy=Math.min(1,fit*1.25);
    l*=fit;r*=fit;
    const x=(!bottom && l && r?671:640)-(l+gap+r)/2;
    if(l)caption(c,k,head,font,x+l/2,y,l,h*dy,{color,edge:white,blur:11,stroke:5,fit:true});
    if(r)caption(c,k,tail,font,x+l+gap+r/2,y,r,b*dy,{fit:true,blur:9});
  }
  function finish(c,k,s,f,surface) {
    const draw=ctx=>pair(ctx,k,s.accent,s.closing,s.endFont,s.endColor,380,false);
    if(f<1048) {
      const canvas=surface('end',1280,196),ctx=canvas.getContext('2d');
      ctx.save();ctx.scale(k,k);ctx.translate(0,-282);draw(ctx);ctx.restore();
      const a=1-clamp((f-1037)/11), dist=clamp((1048-f)/14), blur=a*46;
      const taps=32;
      const target=surface('shutter',1280,330),mix=target.getContext('2d');
      mix.save();mix.globalCompositeOperation='lighter';mix.globalAlpha=1/taps;
      for(let n=0;n<taps;n++){
        const pos=66+(n/(taps-1)-.5)*2*blur;
        mix.drawImage(canvas,0,pos*k);
      }
      mix.restore();c.drawImage(target,0,216-31*dist,1280,330);
    }else draw(c);
    if(f>=1142)pair(c,k,s.tag,s.tail,s.endFont,s.tagColor,611,true);
  }
  function create(make) {
    const headline=title.create(make), layers={};
    let k=1;
    function surface(id,w,h) {
      const width=Math.ceil(w*k),height=Math.ceil(h*k);
      let layer=layers[id];
      if(!layer || layer.width!==width || layer.height!==height) {
        if(layer)layer.width=1;
        layer=layers[id]=make(width,height);
      } else layer.getContext('2d').clearRect(0,0,width,height);
      return layer;
    }
    function clear(){
      for(const key of Object.keys(layers)){layers[key].width=1;delete layers[key];}
      headline.clear();
    }
    function draw(c,p,t,images) {
      images=images || [];
      const clock=scene.at(p,t),f=clock.index,s=p.impact;
      const u=Math.min(p.width/1280,p.height/720);
      const w=p.width/u,h=p.height/u,x=640-w/2,y=360-h/2;
      const solid=p.backgroundMode==='solid';
      k=Math.max(.05,Math.min(3,c.canvas.width/p.width*u));
      c.save();c.translate(p.width/2,p.height/2);c.scale(u,u);c.translate(-640,-360);
      if(solid) {
        c.fillStyle=p.backgroundColor;c.fillRect(x,y,w,h);
        if(f>=196 && f<208) {
          const val=[223,185,168,159,153,147,145,142,138,137,135,132][f-196];
          c.fillStyle='rgba(255,255,255,'+((val-132)/123)+')';c.fillRect(x,y,w,h);
        }
        if(f>=196 && s.grid)grid(c,f,x,y,w,h);
      }
      switch(clock.id) {
        case 'title':
          headline.draw(c,p,clock.frame,k,images[0]?ctx=>media(ctx,images[0],p,0,u):null);
          break;
        case 'ask':
          if (f>=208 && f<277)caption(c,k,s.lead,s.askFont,640,376,1100,60,{aspect:.9});
          if (f>=277) {
            const zoom=1+.026*clamp((clock.frame-277)/135);
            const inLight=1-clamp((clock.frame-277)/11);
            c.save();c.translate(640,377);c.scale(zoom,zoom);
            caption(c,k,s.question,s.askFont,0,0,1225,57,{edge:s.askColor,weight:1.8,stroke:1.4,blur:9+inLight*21,squash:.68});
            c.restore();
          }
          break;
        case 'board':
          diagram(c,k,p,f,images,u);
          if(f>=671)banner(c,k,s,f,surface);
          break;
        case 'aside':
          caption(c,k,s.note,s.asideFont,640,662,1152,43,{aspect:.85,edge:s.asideColor,blur:1,stroke:10,weight:1.8});
          break;
        case 'columns':columns(c,k,s,clock.frame);break;
        case 'end':finish(c,k,s,f,surface);break;
      }
      c.restore();
    }
    return {draw,clear};
  }
  return {create};
}));
