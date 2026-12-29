(function(root,factory) {
  const api=factory(root.CardFonts || require('./fonts'));
  if(typeof module==='object' && module.exports)module.exports=api;
  root.CardScore=api;
}(typeof window!=='undefined'?window:this,function(fonts) {
  'use strict';
  const fontAlias='NOLAB-Score-Mincho',fontName='戦績明朝',limit=10;
  const bounds={width:[640,1360],left:[0,180],shift:[-180,180],size:[24,144],spacing:[100,200],textY:[-320,420]};
  const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
  function defaults() {
    return {mode:'table',rows:['総勝利数','勝利数','',''].map(label=>({label,value:'221勝'})),
      message:'勝敗を分けたのは\n最後の一手。',delimiter:'ー',font:'',color:'#ebebeb',valueColor:'#ebebeb',
      size:72,spacing:120,textY:0,align:'left',width:1080,left:70,shift:0,fit:'cover'};
  }
  function validate(s) {
    if(!s || typeof s!=='object' || Array.isArray(s))return ['動画＋テキストの設定を確認してください。'];
    const errors=[],line=(t,max)=>typeof t==='string' && t.length<=max && !/[\x00-\x1f]/.test(t);
    if(!['table','text'].includes(s.mode) || !['left','center','right'].includes(s.align) ||
      !['contain','cover'].includes(s.fit))errors.push('動画と文字の配置を選び直してください。');
    if(!Array.isArray(s.rows) || !s.rows.length || s.rows.length>limit || !Array.from(s.rows).every(r=>
      r && line(r.label,48) && line(r.value,48)) || !line(s.delimiter,4))
      errors.push('戦績は1〜10行、項目と値は各48文字以内で指定してください。');
    if(typeof s.message!=='string' || s.message.length>600 || s.message.includes('\0'))
      errors.push('自由文は600文字以内で入力してください。');
    if(typeof s.font!=='string' || !fonts.valid(s.font) ||
      ![s.color,s.valueColor].every(c=>typeof c==='string' && /^#[\da-f]{6}$/i.test(c)))
      errors.push('文字の色とフォントを確認してください。');
    if(!Object.keys(bounds).every(key=>Number.isInteger(s[key]) && s[key]>=bounds[key][0] && s[key]<=bounds[key][1]))
      errors.push('動画枠の位置・幅、文字のサイズ・位置・行間を確認してください。');
    return errors;
  }
  function builtIn(name){return !name || !name.trim() || name.trim()===fontName;}
  function needsFont(p){return !!p && p.mode==='score' && builtIn(p.score.font) &&
    (p.score.mode==='text'?!!p.score.message.trim():p.score.rows.some(r=>r.label.trim() || r.value.trim()));}
  function face(s,size){
    const stock=builtIn(s.font);
    return (stock?'400 ':'700 ')+size+'px '+fonts.family(stock?fontAlias:s.font,
      '"Yu Mincho","MS PMincho","Noto Serif CJK JP",serif');
  }

  // Keep the two columns in a single 1920x1080 design space. An odd-height
  // movie aperture is intentional. Never round this to a 4:2:0 boundary.
  function layout(p) {
    const s=p.score,scale=Math.min(p.width/1920,p.height/1080);
    const x=(p.width-1920*scale)/2,y=(p.height-1080*scale)/2;
    const h=s.width*605/1080,top=clamp(511.5+s.shift-h/2,0,1080-h);
    const video={x:Math.round(x+s.left*scale),y:Math.round(y+top*scale),
      width:Math.max(1,Math.round(s.width*scale)),height:Math.max(1,Math.round(h*scale))};
    const left=s.left+s.width+24,right=1892;
    return {video,scale,x,y,left,right,top:top+51+s.textY};
  }
  function hit(p,point){
    const r=layout(p).video;
    return point.x>=r.x && point.x<r.x+r.width && point.y>=r.y && point.y<r.y+r.height;
  }
  function resize(p,w,h) {
    const factor=Math.min(w/1920,h/1080)/layout(p).scale;
    for(const c of p.cards) {
      c.mediaX=clamp((c.mediaX || 0)*factor,-2*w,2*w);
      c.mediaY=clamp((c.mediaY || 0)*factor,-2*h,2*h);
    }
    p.width=w;p.height=h;
  }
  // Resolve "fit" before feeding the same rounded source rectangle to Canvas
  // and the FFmpeg cropper. Pan is in output pixels, not source pixels.
  function mediaRect(p,sw,sh) {
    const r=layout(p).video,card=p.cards[0];
    const ratio=(p.score.fit==='contain'?Math.min:Math.max)(r.width/sw,r.height/sh)*(card.mediaScale || 100)/100;
    const w=Math.max(1,Math.round(sw*ratio)),h=Math.max(1,Math.round(sh*ratio));
    return {x:Math.round((r.width-w)/2+(card.mediaX || 0)),y:Math.round((r.height-h)/2+(card.mediaY || 0)),width:w,height:h};
  }
  function drawMovie(c,p,image) {
    if(!image)return;
    const sw=image.videoWidth || image.naturalWidth || image.width, sh=image.videoHeight || image.naturalHeight || image.height;
    if(!sw || !sh)return;
    const r=layout(p).video,rect=mediaRect(p,sw,sh);
    c.save();c.beginPath();c.rect(r.x,r.y,r.width,r.height);c.clip();
    c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
    c.drawImage(image,r.x+rect.x,r.y+rect.y,rect.width,rect.height);c.restore();
  }
  function background(c,p) {
    if(p.backgroundMode==='solid'){c.fillStyle=p.backgroundColor;c.fillRect(0,0,p.width,p.height);}
  }

  // A fixed measurement em avoids browser-dependent line heights. Some
  // canvas backends only report the first glyph's ink for a mixed run.
  function paint(c,s,text,left,w,center,size,color,align) {
    text=text.trim().normalize('NFC');if(!text)return;
    const m=c.measureText(text),l=m.actualBoundingBoxLeft || 0;
    const r=m.actualBoundingBoxRight>m.width*.6?m.actualBoundingBoxRight:m.width;
    const a=m.actualBoundingBoxAscent || 86,b=m.actualBoundingBoxDescent || 0;
    const k=Math.min(size/100,(w-2)/Math.max(l+r,1),size/Math.max(a+b,1));
    const x=align==='right'?left+w-1-r*k:align==='center'?left+(w-(r-l)*k)/2:left+1+l*k;
    const baseline=builtIn(s.font)?38:(a-b)/2;
    c.save();c.translate(x,center+baseline*k);c.scale(k,k);
    c.fillStyle=color;
    if(builtIn(s.font)){
      c.lineJoin='round';c.strokeStyle=color;c.lineWidth=1.2;c.strokeText(text,0,0);
    }
    c.fillText(text,0,0);c.restore();
  }
  function separator(c,s,x,y,size) {
    if(!s.delimiter.trim())return;
    if(!builtIn(s.font) || s.delimiter!=='ー'){
      paint(c,s,s.delimiter,x-size*.56,size*1.12,y,size,s.color,'center');return;
    }
    c.save();c.translate(x,y-3*size/72);c.scale(size/72,size/72);
    c.fillStyle=s.color;c.beginPath();c.moveTo(-33,0);c.lineTo(-25,-11);
    c.lineTo(-21,-6);c.quadraticCurveTo(6,-5,33,-7);c.lineTo(31,8);
    c.quadraticCurveTo(5,7,-21,8);c.lineTo(-25,11);c.closePath();c.fill();c.restore();
  }
  // Japanese copy can break between characters. Keep explicit line breaks and
  // avoid leaving punctuation at the start of a line.
  function wrap(c,copy,width) {
    const lines=[];
    for(const para of copy.normalize('NFC').split(/\r\n?|\n/)){
      let line='';
      for(const ch of Array.from(para)){
        if(line && c.measureText(line+ch).width>width && !/^[、。，．！？…」』）】]/.test(ch)){
          lines.push(line);line='';
        }
        line+=ch;
      }
      lines.push(line);
    }
    return lines;
  }
  function maxSize(s,n){return 1010/(1+Math.max(0,n-1)*s.spacing/100);}
  function textGeometry(g,s,size,n){
    const pitch=size*s.spacing/100;
    return {size,pitch,top:clamp(g.top,32,1048-size-pitch*(n-1)),dx:g.left+(g.right-g.left)*.547};
  }
  function tableGeometry(g,s){
    const n=s.rows.length;
    return textGeometry(g,s,Math.min(s.size,maxSize(s,n),(g.right-g.left)*.16),n);
  }
  // Editor hit targets use the same vertical limits and scale as the output.
  function cellAt(p,point){
    const g=layout(p),s=p.score;
    if(s.mode!=='table')return null;
    const {top,size,pitch,dx}=tableGeometry(g,s);
    const y=(point.y-g.y)/g.scale,x=(point.x-g.x)/g.scale;
    const index=clamp(Math.round((y-top-size/2)/pitch),0,s.rows.length-1);
    return {index,column:x<dx?'label':'value'};
  }
  function drawText(c,p){
    const g=layout(p),s=p.score,w=g.right-g.left;
    c.save();c.translate(g.x,g.y);c.scale(g.scale,g.scale);
    c.font=face(s,100);c.textAlign='left';c.textBaseline='alphabetic';
    let size=s.size,lines,geometry;
    const room=n=>maxSize(s,n);
    if(s.mode==='text'){
      lines=wrap(c,s.message,(w-5)*100/size);
      if(size>room(lines.length)){
        let low=room(s.message.length+1),high=size;
        for(let i=0;i<8;i++){
          const mid=(low+high)/2;
          if(mid>room(wrap(c,s.message,(w-5)*100/mid).length))high=mid;else low=mid;
        }
        size=low;lines=wrap(c,s.message,(w-5)*100/size);
      }
      geometry=textGeometry(g,s,size,lines.length);
    }else {
      lines=s.rows;geometry=tableGeometry(g,s);size=geometry.size;
    }
    const {pitch,top,dx}=geometry;
    lines.forEach((row,i)=>{
      const center=top+size/2+i*pitch;
      if(s.mode==='text'){
        paint(c,s,row,g.left,w,center,size,s.color,s.align);return;
      }
      if(!row.label.trim() && !row.value.trim())return;
      const dash=s.delimiter.trim(),slot=dash?Math.min(w*.18,size*1.23):0;
      const a=dx-slot/2-g.left-8,b=g.right-dx-slot/2-8;
      // Keep the original centers for four-character labels and longer
      // figures, while letting long runs use the available column.
      const labelX=g.left+Math.min(a/2,w*.1985);
      const measured=c.measureText(row.label).width*size/100;
      const span=Math.min(a,measured<=w*.41?w*.397:measured+4);
      paint(c,s,row.label,Math.max(g.left,labelX-span/2),span,center,size,s.color,'center');
      separator(c,s,dx,center,size);
      paint(c,s,row.value,g.right-b,b,center,size,s.valueColor,'right');
    });
    c.restore();
  }
  return {defaults,validate,layout,hit,cellAt,resize,mediaRect,drawMovie,drawText,background,wrap,face,
    fontAlias,fontName,builtIn,needsFont,limit,bounds};
}));
