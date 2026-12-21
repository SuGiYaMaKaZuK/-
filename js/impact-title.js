(function(root,factory){
  const api=factory(root.CardFonts || require('./fonts'));
  if (typeof module==='object' && module.exports) module.exports=api;
  root.CardImpactTitle=api;
}(typeof window!=='undefined'?window:this,function(fonts){
  'use strict';
  const tau=Math.PI*2, clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
  // Pen paths for the two-line lettering. Ordinary text and selected fonts use
  // measured type, with the same perspective, extrusion and channel separation.
  const ink={
    '人':'M5 86 L43 2 L60 7 L49 35 L104 84 L94 94 L43 49 L18 96 L8 95 Z',
    'の':'M61 90 C97 50 82 3 38 24 C22 32 14 55 20 69 C29 83 52 43 56 29 L66 43 C59 67 38 101 14 87 C-17 67 4 17 36 10 C81 -3 112 23 91 71 Q83 85 67 96 Z',
    '編':'M5 36 L23 2 L35 7 L20 30 L30 33 L38 23 L45 31 L30 52 L40 51 L39 44 L46 44 L50 62 L41 64 L40 59 L35 60 L32 95 L21 93 L23 62 L6 66 L5 56 L16 53 L23 43 Z M9 70 L18 67 L13 92 L6 92 Z M36 67 L43 66 L43 90 L35 87 Z M48 17 L91 13 L96 22 L46 27 Z M51 33 L95 29 L92 53 L60 56 L53 92 L43 86 Z M61 39 L60 47 L81 45 L83 37 Z M59 61 L99 57 L96 97 L89 94 L89 79 L86 79 L85 93 L80 94 L80 80 L77 80 L75 95 L70 94 L70 81 L67 81 L65 97 L55 94 Z M67 68 L67 75 L71 74 L71 67 Z M77 67 L77 74 L81 74 L81 66 Z M87 66 L86 73 L90 72 L91 66 Z',
    '集':'M1 38 L33 3 L42 7 L33 19 L51 18 L59 3 L71 5 L67 17 L94 18 L95 23 L63 25 L62 30 L83 30 L81 36 L61 37 L60 42 L83 41 L81 47 L60 48 L59 54 L90 53 L91 60 L54 61 L52 65 L88 66 L91 73 L61 74 L84 87 L79 93 L51 81 L48 98 L37 96 L38 80 L15 91 L10 87 L32 74 L9 76 L7 70 L41 66 L42 61 L16 63 L17 35 L1 45 Z M29 26 L28 31 L49 31 L50 25 Z M28 38 L27 43 L48 42 L48 37 Z M27 49 L26 55 L47 54 L47 48 Z',
    'を':'M7 25 L32 19 L57 5 L70 5 L59 17 L80 19 L86 27 L44 31 L27 51 Q43 38 58 48 Q80 34 104 39 Q80 43 62 61 L57 75 L41 75 L42 68 Q21 90 92 79 L90 89 Q2 110 26 74 L41 58 Q32 50 11 63 L3 58 L22 34 L7 36 Z',
    '丸':'M0 34 L20 31 L26 6 L39 12 L33 29 L72 24 L66 85 L93 85 L91 97 Q47 98 49 87 L56 36 L29 41 L26 52 L41 57 L37 67 L23 63 L17 95 L6 91 L12 59 L1 56 L1 50 L13 47 L15 42 L0 46 Z M55 22 L59 18 L65 23 L61 27 Z',
    'パ':'M8 85 L25 23 L40 27 L21 92 L11 93 Z M66 40 L78 33 L98 85 L86 96 Z M70 22 L84 6 L102 21 L88 38 Z M78 22 L87 30 L94 21 L85 14 Z',
    'ク':'M1 49 L21 2 L36 5 L23 28 L79 20 L61 96 L46 93 L61 34 L20 41 L15 55 Z',
    'リ':'M10 7 L33 12 L32 61 L12 58 Z M63 0 L85 2 L67 92 L53 94 L54 42 Z',
    'し':'M26 7 L44 12 C17 93 43 91 87 77 L95 86 C21 123 -7 78 26 7 Z',
    'た':'M6 34 L24 28 L40 6 L53 12 L42 26 L64 26 L63 34 L34 40 Q22 66 19 93 L3 86 Q6 62 16 43 L3 44 Z M61 46 L95 54 L92 66 L58 50 Z M61 76 L97 88 L93 100 Q62 90 56 84 Z',
    'い':'M13 19 L31 20 Q26 51 37 79 L19 81 Q6 61 13 19 Z M71 26 L85 30 L95 71 L80 74 Q69 52 71 26 Z',
    '!':'M11 65 L47 3 L69 7 L24 70 Z M1 81 L20 76 L40 97 L23 99 Z'
  };
  const top=[['人',219,212,146,152],['の',401,223,163,137],['編',562,190,195,186],
    ['集',778,188,181,189],['を',968,193,119,179]];
  const bottom=[['丸',34,362,163,161],['パ',215,357,161,175],['ク',401,363,140,171],
    ['リ',529,368,136,163],['し',652,379,114,145],['た',777,373,145,150],
    ['い',928,387,141,149],['!',1087,352,103,170],['!',1180,352,103,170]];
  const commands={M:'moveTo',L:'lineTo',Q:'quadraticCurveTo',C:'bezierCurveTo',Z:'closePath'};
  const pens={};
  for(const ch of Object.keys(ink)){
    // Uneven bristle edges in design coordinates keep their scale at 4K.
    const path=pens[ch]=[];
    let x=0,y=0,seed=ch.codePointAt(0);
    for(const token of ink[ch].match(/[A-Z][^A-Z]*/g)){
      const nums=token.slice(1).trim();
      const [type]=token, args=nums?nums.split(/\s+/).map(Number):[];
      if(type==='L'){
        const dx=args[0]-x,dy=args[1]-y,length=Math.hypot(dx,dy), count=Math.ceil(length/2.2);
        for(let n=1;n<count;n++){
          seed=seed*16807%2147483647;
          const off=(seed/2147483647-.5)*1.56/length;
          path.push(['lineTo',[x+dx*n/count-dy*off,y+dy*n/count+dx*off]]);
        }
      }
      path.push([commands[type],args]);
      if(args.length){x=args[args.length-2];y=args[args.length-1];}
    }
  }
  function row(ctx,s,upper,both) {
    const letters=upper?top:bottom;
    const txt=(upper?s.upper:s.lower).trim().normalize('NFC');
    if (!txt) return [];
    if (!s.titleFont && txt===letters.map(item=>item[0]).join('')) {
      return letters.map(([ch,x,y,w,h])=>({x:x+w/2,y:y+h/2+(both?0:upper?89:-87),w,h,path:pens[ch]}));
    }
    const face='bold 170px '+fonts.family(s.titleFont,'"Yu Gothic","Meiryo","Noto Sans CJK JP",sans-serif');
    ctx.font=face;
    const chars=Array.from(txt), widths=chars.map(ch=>Math.max(5,ctx.measureText(ch).width));
    const total=widths.reduce((a,b)=>a+b,0);
    const scale=Math.min(1.12,1150/(total+32)), height=Math.min(both?1:1.37,scale*1.22);
    let x=640-total*scale/2;
    return chars.map((ch,i)=>{
      const mid=x+widths[i]*scale/2;
      x+=widths[i]*scale;
      const m=ctx.measureText(ch);
      return {x:mid,y:(both?(upper?282:447):360)-.023*(mid-640),face,ch,
        center:((m.actualBoundingBoxAscent || 136)-(m.actualBoundingBoxDescent || 16))/2,
        sx:scale,sy:height};
    });
  }
  function paint(c,g,dx,dy,color,outline) {
    c.save();c.translate(g.x+dx,g.y+dy);
    c.fillStyle=color;c.strokeStyle=color;
    if(g.path) {
      const a=g.w/100,b=g.h/100;c.scale(a,b);c.translate(-50,-50);
      c.beginPath();
      for(const [op,args] of g.path)c[op](...args);
      if(outline){c.lineWidth=outline/Math.min(a,b);c.stroke();}
      c.fill('evenodd');
    } else {
      c.transform(g.sx,0,-.101*g.sy,g.sy,0,0);c.font=g.face;c.textAlign='center';c.textBaseline='alphabetic';
      c.lineWidth=(outline || 1)/g.sy;
      c.strokeText(g.ch,0,g.center);c.fillText(g.ch,0,g.center);
    }
    c.restore();
  }
  function lettering(make,k,s) {
    const pad=108,w=1280+pad*2,h=446,y=138;
    const front=make(Math.ceil(w*k),Math.ceil(h*k));
    const c=front.getContext('2d');
    c.scale(k,k);c.translate(pad,-y);c.lineJoin='round';c.lineCap='round';
    const both=s.upper.trim() && s.lower.trim();
    const glyphs=row(c,s,true,both).concat(row(c,s,false,both));
    const dim=glyphs.length<13?1:Math.min(1,14/glyphs.length);
    for(const g of glyphs){
      const dx=(g.x-640)*.031*s.rgb/100*dim*(g.path?1:.43),dy=(g.y-360)*.020*s.rgb/100*dim;
      paint(c,g,0,0,'#050205',16*dim);
      if(s.rgb) {
        paint(c,g,dx,dy,'#050205',15*dim);
        paint(c,g,-dx,-dy,'#050205',15*dim);
        paint(c,g,dx,dy,'#ff0c06',2*dim);
        paint(c,g,-dx,-dy,'#1216ec',2*dim);
        paint(c,g,dx*.60,dy*.6,'#fff42a',2*dim);
        paint(c,g,-dx*.60,-dy*.6,'#00ddff',2*dim);
      }
      paint(c,g,0,0,s.titleColor,g.path?1.5*dim:.5);
    }
    // Pin the silhouette to a common vanishing point. Extrude the cached mask
    // instead of stroking per-character paths for every depth sample and frame.
    if(!s.depth || !glyphs.length) return {canvas:front,x:-pad,y,w,h};
    const back=make(front.width,front.height), b=back.getContext('2d');
    b.drawImage(front,0,0);b.globalCompositeOperation='source-in';
    b.fillStyle='#050205';b.fillRect(0,0,back.width,back.height);
    const result=make(front.width,front.height), r=result.getContext('2d');
    r.scale(k,k);r.translate(w/2,469-y);
    const d=.336*s.depth/100, steps=Math.ceil(d*78);
    for(let n=steps;n>0;n--){
      const f=1-d*n/steps;
      r.drawImage(back,-w*f/2,(y-469)*f,w*f,h*f);
    }
    r.drawImage(front,-w/2,y-469,w,h);
    front.width=back.width=1;
    return {canvas:result,x:-pad,y,w,h};
  }

  // Deterministic fire, smoke and cinders. Cache separately from type so changing
  // a headline never rebuilds the texture. All layers have real alpha edges.
  function fireball(make,k,mini) {
    const size=Math.ceil(1100*k), tex=make(size,size), c=tex.getContext('2d');
    let seed=443;
    function rnd(){seed=seed*16807%2147483647;return seed/2147483647;}
    const noise=new Float32Array(65536);
    for(let n=0;n<noise.length;n++) noise[n]=rnd()-.5;
    function value(x,y) {
      const ix=Math.floor(x),iy=Math.floor(y),a=x-ix,b=y-iy, p=(ix+iy*256)&65535;
      return (noise[p]*(1-a)+noise[(p+1)&65535]*a)*(1-b)+
        (noise[(p+256)&65535]*(1-a)+noise[(p+257)&65535]*a)*b;
    }
    const map=c.createImageData(size,size), pixels=map.data;
    const colors=[[255,255,255],[255,255,255],[255,254,253],[255,247,235],[255,224,185],
      [255,194,121],[255,157,80],[255,128,67],[255,94,46],[243,47,44],[204,2,39],[140,0,30]];
    for(let i=0;i<size;i++) {
      const y=(i/size-.5)*2.87;
      for(let j=0;j<size;j++) {
        const x=(j/size-.50)*2.83, r=Math.sqrt(x*x+y*y);
        if(r>1.24)continue;
        const twist=.83*r, u=x-y*twist, v=y+x*twist;
        const cloud=value(5*u,6*v)*.22+value(11*x,12*y)*.10+value(26*u,27*v)*.055;
        const edge=r+cloud;
        if(edge>1.2)continue;
        // Use polar folds for the long swirls of hot gas. Smaller noise breaks
        // their edges without turning the plume into concentric rings.
        const warp=x*y*.18+value(4*x,4*y)*.047+cloud*.06;
        const swirl=r+warp;
        const streak=value(swirl*34,u*7+v*8)*.20+value(swirl*70,v*17)*.11+value(120*x,140*y)*.042;
        const grit=value(246*x,240*y), hot=Math.max(0,x-y-.44);
        const flame=Math.max(0,.37*value(7*u,6*v)+value(13*x,9*y)*.09-.012);
        let p=(r+.81*cloud+streak*(.65+hot*1.72)+grit*.055-.47*flame)*8.55;
        let alpha=clamp((1.11-edge+.32*streak+grit*.06)*4.6,0,1);
        if(edge>.83)alpha*=clamp((1.18-edge+grit*.118)*4.3,0,1);
        p=clamp(p,0,10.999);
        const idx=p|0, f=p-idx, a=colors[idx],b=colors[idx+1], q=(i*size+j)*4;
        for(let m=0;m<3;m++)pixels[q+m]=a[m]+(b[m]-a[m])*f;
        pixels[q+3]=alpha*255;
      }
    }
    c.putImageData(map,0,0);
    c.scale(size/1100,size/1100);c.translate(550,550);
    // Curved arcs at the rim, then ballistic particles and hot streaks.
    const wisps=mini?36:155;
    c.lineCap='round';
    for(let n=0;n<wisps;n++){
      let a=-1.3+rnd()*.86+(n%4===0?rnd()*tau:0), r=292+rnd()*110;
      c.strokeStyle=r>350?'rgba(222,0,32,.19)':rnd()<.44?'rgba(255,243,169,.27)':'rgba(255,105,49,.23)';
      c.lineWidth=1+rnd()*4;
      c.beginPath();c.moveTo(r*Math.cos(a),r*Math.sin(a));
      const length=rnd()*.21;
      c.quadraticCurveTo((r+8)*Math.cos(a+.55*length),(r+8)*Math.sin(a+.55*length),
        (r-24)*Math.cos(a+length),(r-24)*Math.sin(a+length));c.stroke();
    }
    const count=mini?420:1820;
    for(let n=0;n<count;n++){
      const a=rnd()*tau,r=193+155*rnd(),x=r*Math.cos(a),y=r*Math.sin(a);
      const len=rnd()**8*34+1;
      c.strokeStyle=rnd()<.46?'#fffbd0':rnd()<.5?'#ffffff':'#ffb02d';
      c.globalAlpha=.1+rnd()*.54;c.lineWidth=.65+rnd()*3.4;
      c.beginPath();c.moveTo(x,y);
      c.lineTo(x+len*(Math.cos(a)-.44*Math.sin(a)),y+len*(Math.sin(a)+.44*Math.cos(a)));c.stroke();
    }
    for(const a of [-2.99,-2.55,-1.98,-.45,.61,1.23,2.54]) {
      for(let n=0;n<(mini?56:370);n++){
        const angle=a+(rnd()+rnd()+rnd()-1.5)*.19,r=399+(rnd()+rnd()+rnd()-1.25)*56;
        const x=r*Math.cos(angle)*1.035,y=r*Math.sin(angle)*.94;
        c.fillStyle=rnd()<.52?'#d01025':rnd()<.7?'#ff4418':'#bf0037';
        c.globalAlpha=.2+rnd()*.65;c.beginPath();c.ellipse(x,y,.9+rnd()**2*4,.72+rnd()**2*2.8,angle,0,tau);c.fill();
      }
    }
    return tex;
  }

  // Measured offsets in design pixels. The shake has a hard reset on the
  // impact at frame 25. The explosion and type then settle at different rates.
  const attack=[
    33,2, 32,0, 25,-2, 14,-5, 2,-8, -11,-10, -21,-13, -27,-14, -27,-13, -21,-12,
    -9,-10, 5,-8, 19,-6, 31,-6, 40,-6, 44,-7, 43,-10, 36,-14, 27,-20, 18,-29,
    8,-39, -1,-50, -9,-60, -16,-68
  ];
  const settle=[
    1,-22, -1,-17, -5,-6, -10,4, -14,8, -18,9, -20,7, -20,0, -19,-10, -18,-15,
    -18,-10, -18,-1, -17,7, -13,9, -8,10, -6,10, -11,9, -19,8, -21,5, -11,2,
    5,-3, 13,-7, 7,-12, -7,-18, -17,-21, -19,-21, -17,-18, -13,-14, -8,-6, -1,4,
    3,10, 0,6, -6,-2, -10,-7, -5,-5, 2,0, 6,3, 3,2, -3,-2, -7,-5,
    -6,-7, -1,-10, 2,-11, 0,-9, -4,-5, -6,-4, -4,-8, -1,-15, 0,-19, -6,-18,
    -14,-15, -18,-12, -14,-13, -7,-13, -1,-12, -1,-6, -3,2, -6,7, -10,7, -15,3,
    -16,-1, -11,-5, -3,-9, 1,-11, -3,-8, -11,-2, -15,2, -11,2, -4,-1, 1,-2,
    0,0, -2,2, -5,3, -5,0, -4,-5, -4,-9, -6,-8, -8,-5, -11,-3, -14,-3,
    -17,-3, -19,-5, -21,-11, -20,-17, -18,-20, -15,-17
  ];
  const drift=[
    2,-3, 4,-1, 3,-1, -2,-5, -3,-1, -1,3, 2,5, 5,-1, 5,-2, 3,2,
    2,-4, 1,-4, 2,1, 0,1, 1,1, 3,1, 3,0, 1,-1, -3,-2, 1,0,
    4,0, 4,-4, 3,-6, 3,-3, 1,3, -3,3, -1,3, 6,3, 4,-4, 1,-4,
    -2,3, 1,-1, 2,-1, -1,1, -3,-3, -2,-4, 2,-1, 0,-2, -1,-1, 1,2,
    1,0
  ];
  const exit=[
    -17,-3, -18,-4, -19,-5, -20,-8, -21,-11, -21,-14, -20,-17, -19,-19, -18,-20, -16,-20,
    -15,-17
  ];
  function point(seq,t) {
    const max=seq.length/2-1, u=clamp(t,0,max), i=Math.floor(u), k=u-i;
    const p=Math.max(0,i-1)*2, a=i*2,b=Math.min(max,i+1)*2,q=Math.min(max,i+2)*2;
    function axis(n){
      const x=seq[a+n],y=seq[b+n], m=(y-seq[p+n])/2,d=(seq[q+n]-x)/2;
      return x+k*(m+k*(3*(y-x)-2*m-d+k*(2*(x-y)+m+d)));
    }
    return [axis(0),axis(1)];
  }
  function create(make) {
    let layer,stage,blast,letters,stamp,ratio,checks;
    function clear() {
      for(const canvas of [layer,stage,blast,checks,letters && letters.canvas])if(canvas)canvas.width=1;
      stage=layer=blast=letters=stamp=checks=null;
    }
    function draw(c,p,frame,k,media) {
      const s=p.impact, solid=p.backgroundMode==='solid', flash=frame<25;
      if(frame<1) {
        if(solid){c.fillStyle='#000000';c.fillRect(-1280,-720,3840,2160);}
        return;
      }
      if(ratio!==k){clear();ratio=k;}
      const key=JSON.stringify([s.upper,s.lower,s.titleFont,s.titleColor,s.depth,s.rgb]);
      if(!letters || stamp!==key){
        if(letters)letters.canvas.width=1;
        letters=lettering(make,k,s);stamp=key;
      }
      const pos=flash?point(attack,frame-1):frame<185?point(settle,(frame-25)/2):point(exit,frame-185);
      const bg=flash?pos:point(drift,(frame-25)/4);
      const shake=s.shake/100, blur=flash?.60*(1-frame/25)**1.62:Math.max(0,(frame-184)/12)**1.82*1.43;
      const w=Math.max(1,Math.ceil(1280*k)),h=Math.max(1,Math.ceil(720*k));
      function compose(ctx) {
        ctx.save();
        if (solid && s.checks && !media) {
          if(!checks){
            const cell=14.2;
            checks=make(w,h);
            const pattern=checks.getContext('2d');
            pattern.scale(w/1280,h/720);
            pattern.fillStyle='#fcfcfc';pattern.fillRect(0,0,1280,720);
            pattern.fillStyle='#e3e1e1';pattern.beginPath();
            for(let y=0;y*cell<720;y++)for(let x=y%2;x*cell<1280;x+=2)pattern.rect(x*cell,y*cell,cell+.25,cell+.25);
            pattern.fill();
          }
          ctx.drawImage(checks,0,0,1280,720);
        }
        if(media)media(ctx);
        if(s.burst){
          if(!blast)blast=fireball(make,k,k<.4);
          const bx=638+bg[0]*shake,by=363+bg[1]*shake;
          ctx.drawImage(blast,bx-550,by-550,1100,1100);
          const glare=flash?clamp(1-frame/17,0,1):clamp((frame-185)/10,0,1);
          if(glare){
            const light=ctx.createRadialGradient(bx,by,115,bx,by,439);
            light.addColorStop(0,'#ffffed'); light.addColorStop(.48,'#fff681');light.addColorStop(1,'#fff39600');
            ctx.save();ctx.globalCompositeOperation='screen';ctx.globalAlpha=.92*glare;
            ctx.fillStyle=light;ctx.fillRect(bx-440,by-440,880,880);ctx.restore();
          }
        }
        ctx.drawImage(letters.canvas,letters.x+pos[0]*shake,letters.y+pos[1]*shake,letters.w,letters.h);
        ctx.restore();
      }
      if (blur<.002)compose(c);
      else {
        if(!stage){stage=make(w,h);layer=make(w,h);}
        const a=stage.getContext('2d'), b=layer.getContext('2d');
        a.clearRect(0,0,w,h);a.save();a.scale(w/1280,h/720);
        if(solid){a.fillStyle=p.backgroundColor;a.fillRect(0,0,1280,720);}
        compose(a);a.restore();
        b.clearRect(0,0,w,h);b.save();
        // Integrate the shutter in premultiplied color. A sharp first sample
        // anchors the glyphs while streaks radiate out from the center.
        const taps=Math.min(k<.75?18:40,Math.max(5,Math.ceil(blur*85)));
        b.globalCompositeOperation='lighter';
        for(let i=0;i<taps;i++) {
          const zoom=blur*.61*i/(taps-1);
          b.globalAlpha=(1.25-.5*i/(taps-1))/taps;
          b.drawImage(stage,-w*zoom/2,-h*zoom/2,w*(1+zoom),h*(1+zoom));
        }
        b.restore();
        c.drawImage(layer,0,0,1280,720);
      }
      if(flash && frame<12){
        const alpha=frame<2?.95:Math.max(0,.44*(1/Math.pow(frame-1,.75)-.16));
        // On alpha exports the flash brightens the artwork only. A full-screen
        // white layer would obscure the Premiere track beneath a transparent title.
        c.save();
        if(!solid)c.globalCompositeOperation='source-atop';
        c.fillStyle='rgba(255,255,255,'+alpha+')';c.fillRect(0,0,1280,720);c.restore();
      }
    }
    return {clear,draw};
  }
  return {create};
}));
