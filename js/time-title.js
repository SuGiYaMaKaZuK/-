(function(root, factory) {
  const api=factory(root.CardFonts || require('./fonts'),root.CardTimeNumerals || require('./time-numerals'));
  if (typeof module==='object' && module.exports) module.exports=api;
  root.CardTimeTitle=api;
}(typeof window!=='undefined'?window:this, function(fonts,numerals) {
  'use strict';

  const rows=['upper','lower'];
  const serif='"Noto Serif CJK JP","Noto Serif JP","Yu Mincho","游明朝","MS PMincho","ＭＳ Ｐ明朝",serif';
  const clamp=v=>Math.max(0,Math.min(1,v));
  function defaults() {
    return {
      upper:'12月1日',lower:'AM9:00',
      upperFont:'',lowerFont:'',upperColor:'#ffffff',lowerColor:'#ffffff',
      upperSize:100,lowerSize:100,lineColor:'#000000',thickness:28,
      pattern:false,shadow:true,gap:18,speed:100,scale:100
    };
  }
  function validate(s) {
    if (!s || typeof s!=='object' || Array.isArray(s)) return ['日時テロップの設定を確認してください。'];
    const errors=[];
    rows.forEach((key,i)=>{
      if(typeof s[key]!=='string' || s[key].length>80 || /[\r\n]/.test(s[key]) ||
        typeof s[key+'Font']!=='string' || !fonts.valid(s[key+'Font']))
        errors.push((i?'下段':'上段')+'は1行・80文字以内です。文字とフォントを確認してください。');
    });
    if(!['upperColor','lowerColor','lineColor'].every(k=>typeof s[k]==='string' && /^#[\da-f]{6}$/i.test(s[k])))
      errors.push('上下の文字色と線の色を選び直してください。');
    const between=(key,min,max)=>Number.isFinite(s[key]) && s[key]>=min && s[key]<=max;
    if(!between('upperSize',40,160) || !between('lowerSize',40,160) || !between('thickness',1,64) ||
      !between('scale',40,160) || !between('gap',0,100) || !between('speed',50,200) || typeof s.pattern!=='boolean' || typeof s.shadow!=='boolean')
      errors.push('日時テロップの大きさ、間隔、線と動きを確認してください。');
    return errors;
  }

  // The entrance has its own clock. Extending a title only lengthens the hold.
  // The bar reaches full width on frame 5. The first text appears on frame 8
  // and both lines have cleared the divider by frame 11 (at 60 fps).
  function phase(p,t) {
    const frame=t*60*p.time.speed/100;
    const f=Math.abs(frame-Math.round(frame))<1e-8?Math.round(frame):frame;
    return {bar:clamp(f/5),text:clamp((f-7)/4)};
  }
  function stillState(p,t,moving) {
    if (moving && moving.length) return -1;
    const a=phase(p,t);
    return a.text>=1 ? 2 : a.bar>=1 && a.text===0 ? 1 : -1;
  }
  function peek(p) { return Math.min(p.duration, .25*100/p.time.speed); }
  function slots() { return [0]; }
  function mediaWindow(p) { return {from:0,to:p.duration}; }
  function artSize(p) { return {width:p.width,height:p.height}; }
  function mediaRect(p,slot,w,h) {
    const card=p.cards[slot];
    const zoom=Math.max(p.width/w,p.height/h)*(card.mediaScale || 100)/100;
    return {x:(p.width-w*zoom)/2+(card.mediaX || 0),y:(p.height-h*zoom)/2+(card.mediaY || 0),
      width:w*zoom,height:h*zoom,zoom};
  }
  function resize(p,w,h) {
    p.cards.forEach(c=>{
      c.mediaX=(c.mediaX || 0)*w/p.width;
      c.mediaY=(c.mediaY || 0)*h/p.height;
    });
    p.width=w;p.height=h;
  }

  // Preserve native shaping and kerning for all typed phrases and selected
  // fonts. Measure actual ink so mixed scripts line up with the divider.
  function measure(c,text,font) {
    const clock=!font && numerals.measure(text);
    if(clock)return clock;
    c.font='700 185px '+fonts.family(font,serif);
    c.textAlign='left';c.textBaseline='alphabetic';
    const m=c.measureText(text);
    let left=m.actualBoundingBoxLeft || 0;
    let width=left+(m.actualBoundingBoxRight || m.width);
    // Some fallback runs only report the bounds of the last font.
    if(width<m.width*.78){ left=0;width=m.width; }
    let top=m.actualBoundingBoxAscent,bottom=m.actualBoundingBoxDescent;
    if(!Number.isFinite(top+bottom) || top+bottom<1) { top=153;bottom=18; }
    return {font:c.font,width:Math.max(1,width),height:top+bottom,paint(ctx,fill) {
      if(fill)ctx.fillText(text,left,top);
      else ctx.strokeText(text,left,top);
    }};
  }

  // Rasterize each line at full export density, including at 4K. A seek or
  // a long hold must not remeasure type or blur the outline every frame.
  function layer(make,s,key,maxWidth,maxHeight,density) {
    const text=s[key].normalize('NFC').trim();
    if(!text)return null;
    const canvas=make(1,1),c=canvas.getContext('2d');
    const m=measure(c,text,s[key+'Font'].trim());
    const weight=m.font?3:1;
    const unit=Math.min(s[key+'Size']/100,maxWidth/(m.width+weight),maxHeight/(m.height+weight));
    const pad=Math.ceil(unit*density*52)+1;
    const width=m.width*unit,height=m.height*unit;
    canvas.width=Math.ceil(width*density)+2*pad;canvas.height=Math.ceil(height*density)+2*pad;
    if(m.font)c.font=m.font;
    c.textAlign='left';c.textBaseline='alphabetic';
    c.translate(pad,pad);c.scale(unit*density,unit*density);c.lineJoin='round';
    if(s.shadow) {
      c.fillStyle=c.strokeStyle='#000000';c.lineWidth=11;
      m.paint(c,false);m.paint(c,true);
      // Blur one opaque silhouette, then build up the falloff from that
      // mask. The bright face is painted last and never passes through blur.
      const glow=make(canvas.width,canvas.height),g=glow.getContext('2d');
      g.filter='blur('+(12*unit*density)+'px)';
      g.drawImage(canvas,0,0);
      c.save();c.setTransform(1,0,0,1,0,0);
      for(let i=0;i<4;i++)c.drawImage(glow,0,0);
      c.restore();glow.width=glow.height=1;
    }
    c.strokeStyle=c.fillStyle=s[key+'Color'];c.lineWidth=weight;
    m.paint(c,false);m.paint(c,true);
    return {canvas,width,height,pad:pad/density,density};
  }

  // A seamless, optional illustrated background. One small tile supplies
  // every resolution, including 4K. No image file is needed for this preset.
  function clockTile(make) {
    const tile=make(592,624),c=tile.getContext('2d');
    c.fillStyle='#faf7f0';c.fillRect(0,0,tile.width,tile.height);
    c.fillStyle=c.strokeStyle='#e3dacd';c.lineCap='round';c.scale(2,2);
    function circle(x,y,r,width) {
      c.beginPath();c.arc(x,y,r,0,2*Math.PI);
      if(width){c.lineWidth=width;c.stroke();}else c.fill();
    }
    for(let i=0;i<4;i++) {
      c.save();c.translate(74+148*(i%2),78+156*Math.floor(i/2));
      if(i===1 || i===2)c.scale(.54,.54);
      c.rotate(-.2);
      for(let n=0;n<8;n++){
        c.rotate(Math.PI/4);c.beginPath();c.moveTo(-13,-46);c.lineTo(0,-61);c.lineTo(13,-46);c.fill();
      }
      circle(0,0,39,4);circle(0,0,33,1.5);
      for(let n=0;n<12;n++){c.rotate(Math.PI/6);circle(0,-27,n%3===0?1.9:1);}
      c.beginPath();c.moveTo(-15,-8);c.lineTo(0,0);c.lineTo(14,-15);c.lineWidth=3;c.stroke();
      circle(0,0,3);c.restore();
    }
    return tile;
  }
  function pattern(c,tile,w,h) {
    const scale=Math.max(w,h)/1920;
    c.save();c.beginPath();c.rect(0,0,w,h);c.clip();
    c.scale(scale,scale);c.translate(12,24);c.rotate(-.032);c.translate(-64,-56);c.scale(.5,.5);
    c.fillStyle=c.createPattern(tile,'repeat');c.fillRect(-256,-256,4608,4608);c.restore();
  }

  function create(make) {
    const cached=[],ink=[];
    let tile;
    function clear() {
      for(const row of ink)if(row)row.canvas.width=row.canvas.height=1;
      cached.length=ink.length=0;
      if(tile)tile.width=tile.height=1;
      tile=null;
    }
    function draw(c,p,t,images) {
      const s=p.time,w=p.width,h=p.height,media=images && images[0];
      c.save();
      c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
      if(p.backgroundMode==='solid'){c.fillStyle=p.backgroundColor;c.fillRect(0,0,w,h);}
      if(s.pattern && !media && !p.cards[0].mediaType) {
        if(!tile)tile=clockTile(make);
        pattern(c,tile,w,h);
      }
      if(media && !media.empty) {
        const img=media.layer || media;
        const iw=img.videoWidth || img.naturalWidth || img.width,ih=img.videoHeight || img.naturalHeight || img.height;
        if(iw && ih) {
          const rect=media.rect || mediaRect(p,0,iw,ih);
          c.drawImage(img,rect.x,rect.y,rect.width,rect.height);
        }
      }
      const progress=phase(p,t);
      if(!progress.bar){c.restore();return;}
      const unit=Math.min(w,h)/1080;
      const scale=unit*s.scale/100;
      const maxWidth=w*.83/scale;
      const maxHeight=h*.455/scale-s.thickness/2-s.gap-10;
      // Panel previews can be much smaller than the project. Keep the design
      // density as a floor and never upscale a raster layer during export.
      const density=Math.max(1,scale*c.getTransform().a);
      rows.forEach((key,i)=>{
        const stamp=JSON.stringify([s[key],s[key+'Font'],s[key+'Color'],s[key+'Size'],s.shadow,maxWidth,maxHeight,density]);
        if(cached[i]===stamp)return;
        if(ink[i])ink[i].canvas.width=ink[i].canvas.height=1;
        ink[i]=layer(make,s,key,maxWidth,maxHeight,density);
        cached[i]=stamp;
      });
      const widest=Math.max(...ink.map(row=>row?row.width:0));
      const length=Math.min(w*.93,Math.max(894,widest+166)*scale);
      c.translate(w/2,h/2);
      if(progress.text>0)ink.forEach((row,i)=>{
        if(!row)return;
        const direction=i?1:-1;
        const edge=s.thickness/2+Math.max(2,s.gap+(i?6:-3));
        // Preserve the unequal 36/52 px travel on the last three reference
        // frames. On faster output clocks, ease in from fully behind the mask.
        const distance=(i?208:144)*row.height/(i?146:171);
        const travel=(1-progress.text)*distance+Math.max(0,1-4*progress.text)*
          Math.max(0,row.height+edge+row.pad-distance);
        const y=direction*(edge-travel)-(i?0:row.height);
        c.save();
        c.beginPath();c.rect(-w/2,i?0:-h/2,w,h/2);c.clip();
        const offset=Math.min(10,(w/scale-row.width)/4);
        c.drawImage(row.canvas,Math.round((offset-row.width/2-row.pad)*scale),Math.round((y-row.pad)*scale),
          row.canvas.width*scale/row.density,row.canvas.height*scale/row.density);
        c.restore();
      });
      const bar=length*progress.bar;
      c.fillStyle=s.lineColor;c.fillRect(-bar/2,-s.thickness*scale/2,bar,s.thickness*scale);
      c.restore();
    }
    return {draw,clear};
  }
  return {defaults,validate,phase,stillState,peek,slots,mediaWindow,artSize,mediaRect,resize,create};
}));
