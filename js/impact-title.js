(function(root,factory){
  const api=factory(root.CardImpact || require('./impact'));
  if (typeof module==='object' && module.exports) module.exports=api;
  root.CardImpactTitle=api;
}(typeof window!=='undefined'?window:this,function(scene){
  'use strict';
  const tau=Math.PI*2, clamp=(v,a,b)=>Math.min(b,Math.max(a,v));

  // Measure the whole run so the font controls proportional kana, punctuation,
  // mixed scripts and combining marks. Positions are in 1280 × 720 design units.
  function layoutRow(c,s,text,upper,both) {
    if(!text)return;
    c.font=scene.titleFace(s.titleFont,194);
    c.textAlign='left';c.textBaseline='alphabetic';
    const m=c.measureText(text);
    let a=m.actualBoundingBoxAscent || 160,b=m.actualBoundingBoxDescent || 0;
    // Some headless canvases only return the ink bounds of the first run.
    if(m.actualBoundingBoxRight<m.width*.65 && text.length>1) {
      for(const ch of new Set(text)) {
        const glyph=c.measureText(ch);
        a=Math.max(a,glyph.actualBoundingBoxAscent || 0);
        b=Math.max(b,glyph.actualBoundingBoxDescent || 0);
      }
    }
    const width=Math.max(1,m.width,m.actualBoundingBoxRight || 0);
    const size=both?1:1.32;
    // When a line needs shrinking, reserve room for shake on both sides.
    const sx=width*size*1.005<=1256?size*1.005:1200/width;
    const sy=Math.min(size,1.2*sx,(both?196:320)/Math.max(1,a+b));
    const x=644-m.width*sx/2;
    const y=both?(upper?355:518)-(1-sy)*68:360+(a-b)*sy/2;
    return {text,x,y,sx,sy};
  }

  // Interlock short brush tips, but make room when heavier strokes meet.
  // Test only the shared strip, once per edit at a fixed design scale.
  function leading(make,font,upper,lower) {
    const probe=make(640,48),c=probe.getContext('2d',{willReadFrequently:true});
    c.font=font;c.scale(.5,.5);c.translate(0,-316);
    c.globalCompositeOperation='lighter';
    for(const row of [upper,lower]) {
      c.save();c.translate(row.x,row.y);c.scale(row.sx,row.sy);
      c.fillStyle=row===upper?'#ff0000':'#00ff00';c.fillText(row.text,0,0);c.restore();
    }
    const pixels=c.getImageData(0,0,640,48).data;
    probe.width=probe.height=1;
    let count=0,depth=0;
    for(let x=0;x<640;x++) {
      let top=47,bottom=0;
      while(top>=0 && pixels[(top*640+x)*4]<120)top--;
      while(bottom<=top && pixels[(bottom*640+x)*4+1]<120)bottom++;
      if(top>=bottom){count++;depth=Math.max(depth,top-bottom+1);}
    }
    // Each row moves half the overlap, plus room for the dark outline.
    return count<5?0:Math.min(18,depth+4);
  }
  function printRow(c,s,row) {
    if(!row)return;
    const {text,x,y,sx,sy}=row;
    c.save();
    // Each color expands about the same vanishing point. Avoid over-separating
    // narrow strokes when a long line has been scaled to fit the frame.
    const spread=.018*s.rgb/100*Math.min(1,sx);
    function pass(delta,color,outline) {
      c.save();
      c.translate(640,360);c.scale(1+delta,1+delta);c.translate(x-640,y-360);
      c.scale(sx,sy);c.fillStyle=color;
      if(outline){
        c.strokeStyle=color;c.lineWidth=16;c.strokeText(text,0,0);
      }
      c.fillText(text,0,0);
      c.restore();
    }
    pass(0,'#000000',true);
    if(spread) {
      pass(-spread,'#000000',true);
      pass(spread,'#000000',true);
      c.globalCompositeOperation='lighter';
      const rgb=parseInt(s.titleColor.slice(1),16);
      pass(spread,'rgb('+(rgb>>16)+',0,0)');
      pass(0,'rgb(0,'+((rgb>>8)&255)+',0)');
      pass(-spread,'rgb(0,0,'+(rgb&255)+')');
    }else pass(0,s.titleColor);
    c.restore();
  }

  // Preserve the scale, slant and channel treatment of explicitly chosen
  // Windows fonts in existing projects.
  function customRow(ctx,s,txt,upper,both) {
    if (!txt) return [];
    const face=scene.titleFace(s.titleFont,170);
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
    c.transform(g.sx,0,-.101*g.sy,g.sy,0,0);c.font=g.face;c.textAlign='center';c.textBaseline='alphabetic';
    c.lineWidth=(outline || 1)/g.sy;
    c.strokeText(g.ch,0,g.center);c.fillText(g.ch,0,g.center);
    c.restore();
  }
  function customTitle(c,s,upper,lower,both) {
    const glyphs=customRow(c,s,upper,true,both).concat(customRow(c,s,lower,false,both));
    const dim=Math.min(1,14/glyphs.length);
    for(const g of glyphs){
      const dx=(g.x-640)*.031*s.rgb/100*dim*.43,dy=(g.y-360)*.020*s.rgb/100*dim;
      paint(c,g,0,0,'#050205',16*dim);
      if(s.rgb) {
        paint(c,g,dx,dy,'#050205',15*dim);
        paint(c,g,-dx,-dy,'#050205',15*dim);
        paint(c,g,dx,dy,'#ff0c06',2*dim);
        paint(c,g,-dx,-dy,'#1216ec',2*dim);
        paint(c,g,dx*.60,dy*.6,'#fff42a',2*dim);
        paint(c,g,-dx*.60,-dy*.6,'#00ddff',2*dim);
      }
      paint(c,g,0,0,s.titleColor,.5);
    }
  }
  function lettering(make,k,s) {
    const pad=108,w=1280+pad*2,h=446,y=138;
    const front=make(Math.ceil(w*k),Math.ceil(h*k));
    const c=front.getContext('2d');
    c.scale(k,k);c.translate(pad,-y);c.lineJoin='round';c.lineCap='round';
    const upper=s.upper.trim().normalize('NFC'), lower=s.lower.trim().normalize('NFC');
    const both=upper && lower;
    if(scene.builtIn(s.titleFont)){
      const top=layoutRow(c,s,upper,true,both),bottom=layoutRow(c,s,lower,false,both);
      if(both){
        const gap=leading(make,c.font,top,bottom);
        top.y-=gap;bottom.y+=gap;
      }
      printRow(c,s,top);
      printRow(c,s,bottom);
    } else customTitle(c,s,upper,lower,both);
    // Pin the silhouette to a common vanishing point. Extrude the cached mask
    // instead of stroking per-character paths for every depth sample and frame.
    if(!s.depth || (!upper && !lower)) return {canvas:front,x:-pad,y,w,h};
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
