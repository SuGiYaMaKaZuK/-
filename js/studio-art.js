// Canvas primitives shared by the template thumbnails, editor and full resolution MOV export.
(function(root,factory) {
  const art=factory(root.CardFonts || require('./fonts'));
  if (typeof module==='object' && module.exports) module.exports=art;
  root.CardStudioArt=art;
}(typeof window!=='undefined'?window:this,function(fonts) {
  'use strict';
  const tau=Math.PI*2;
  const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
  const ease=x=>1-(1-clamp(x))**4;
  const smooth=x=>(x=clamp(x), x*x*(3-2*x));
  const mix=(a,b,t)=>a+(b-a)*t;
  const arc=(c,x,y,r)=>c.arc(x,y,Math.max(0,r),0,tau);
  function circle(c,x,y,r,fill,width=0,stroke) {
    c.beginPath();arc(c,x,y,r);
    if (fill) {c.fillStyle=fill;c.fill();}
    if (width) {c.strokeStyle=stroke;c.lineWidth=width;c.stroke();}
  }
  function path(c,x,y,w,h,r=0) {
    c.beginPath();
    if (!r) {c.rect(x,y,w,h);return;}
    r=Math.min(r,w/2,h/2);
    c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);
    c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath();
  }
  function rect(c,x,y,w,h,fill,r=0) {
    if(w<=0 || h<=0)return;
    c.fillStyle=fill;
    if (!r) c.fillRect(x,y,w,h);
    else {path(c,x,y,w,h,r);c.fill();}
  }
  function poly(c,fill,...points) {
    c.beginPath();c.moveTo(points[0],points[1]);
    for(let i=2;i<points.length;i+=2)c.lineTo(points[i],points[i+1]);
    c.closePath();c.fillStyle=fill;c.fill();
  }
  function line(c,x,y,xx,yy,w,color) {
    c.beginPath();c.moveTo(x,y);c.lineTo(xx,yy);c.lineWidth=w;c.strokeStyle=color;c.stroke();
  }
  function gradient(c,x,y,xx,yy,colors) {
    const g=c.createLinearGradient(x,y,xx,yy);
    colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));
    return g;
  }
  function contrast(hex) {
    const rgb=hex.slice(1).match(/../g).map(s=>parseInt(s,16)/255);
    const linear=rgb.map(n=>n<=.04045?n/12.92:Math.pow((n+.055)/1.055,2.4));
    return .2126*linear[0]+.7152*linear[1]+.0722*linear[2]>.2?'#101524':'#ffffff';
  }
  const family=(s,text)=>fonts.textFamily(s.font,text,'"Arial","Yu Gothic","Meiryo","Noto Sans CJK JP",sans-serif');
  function label(c,s,text,x,y,size,width,fill,align='left',weight=700,outline=0) {
    if (text==='' || width<=0) return 0;
    text=String(text);
    const fitted=fonts.fit(c,text,String(weight),size,family(s,text),width);
    c.textAlign=align;c.textBaseline='middle';
    if (outline) {c.lineJoin='round';c.lineWidth=outline;c.strokeStyle='#10131deb';c.strokeText(text,x,y);}
    c.fillStyle=fill || s.ink;c.fillText(text,x,y);
    return fitted;
  }
  // Wrap at word boundaries where possible. Grapheme clusters, emoji and
  // Japanese combining marks stay intact. Every explicit line is retained.
  const segmenter=typeof Intl!=='undefined' && Intl.Segmenter ? new Intl.Segmenter('ja',{granularity:'grapheme'}) : null;
  const glyphs=text=>segmenter?Array.from(segmenter.segment(text),v=>v.segment):Array.from(text);
  function lines(c,s,text,size,width,maxHeight,weight=700) {
    const lineSet=text.replace(/\r/g,'').split('\n');
    const name=family(s,text);
    function wrap(size) {
      c.font=weight+' '+size+'px '+name;
      const result=[];
      for(const src of lineSet) {
        if (c.measureText(src).width<=width) {result.push(src);continue;}
        let row='';
        for(const cluster of glyphs(src)) {
          if(row && c.measureText(row+cluster).width>width) {
            let n=row.lastIndexOf(' ');
            if(n>0 && /[a-z0-9]$/i.test(row) && /[a-z0-9]/i.test(cluster)) {
              result.push(row.slice(0,n));row=row.slice(n+1);
            } else if (/^[、。，．！？）』」]/.test(cluster)) {
              result.push(row+cluster);row='';continue;
            } else {result.push(row);row='';}
          }
          if(row || cluster.trim())row+=cluster;
        }
        if(row)result.push(row);
      }
      return result;
    }
    let rows=wrap(size);
    if (rows.length*size*1.32>maxHeight) {
      let low=0,high=size;
      for (let i=0;i<8;i++) {
        const mid=(low+high)/2;
        if(wrap(mid).length*mid*1.32>maxHeight)high=mid;
        else low=mid;
      }
      size=Math.max(1,low);rows=wrap(size);
    }
    return {rows,size,gap:size*1.32};
  }
  function block(c,s,text,x,y,size,width,maxHeight,color,align='center') {
    if (!text) return;
    const run=lines(c,s,text,size,width,maxHeight);
    run.rows.forEach((value,i)=>label(c,s,value,x,y+run.gap*(i-(run.rows.length-1)/2),run.size,width,color,align));
  }

  // Original landscape illustrations give image-based effects a useful preview without file I/O.
  function landscape(c,x,y,w,h,night) {
    c.save();path(c,x,y,w,h);c.clip();
    const k=Math.max(w/1600,h/900);
    c.translate(x+w/2-800*k,y+h/2-450*k);c.scale(k,k);
    const colors=night?['#10153c','#473478','#d76872']:['#77cadd','#fbe29e','#ff985c'];
    rect(c,0,0,1600,900,gradient(c,0,0,0,625,colors));
    if (night) {
      for(let i=1;i<=72;i++) circle(c,(i*433)%1600,20+(i*i*43)%400,(i%4)*.5+1,'#fffbe0bb');
    }
    circle(c,985,278,190,'#fff4d122');
    circle(c,985,278,148,'#fff8cb33');
    circle(c,985,278,119,night?'#eeecff':'#fff6ca');
    if(night) circle(c,941,235,108,'#533974');
    for (let i=0;i<8;i++) {
      const a=(i*513+32)%1500,b=110+(i*83)%275;
      rect(c,a,b,134+i*11,7,'#fff1d75c',4);rect(c,a+46,b-11,77,6,'#fff1d744',4);
    }
    poly(c,night?'#503a74':'#cd8372',0,350,187,205,444,389,682,228,913,432,1116,280,1419,398,1600,286,1600,620,0,620);
    poly(c,night?'#372e69':'#896478',0,472,161,369,284,432,606,168,728,304,754,289,940,494,1103,367,1270,453,1430,264,1600,336,1600,606,0,606);
    poly(c,night?'#e5b6e5':'#fff1ce',469,280,606,168,728,304,620,238,577,266,601,220,538,268,537,248);
    poly(c,night?'#252455':'#47536b',0,333,166,415,280,382,515,502,699,445,878,532,1117,409,1280,470,1600,274,1600,635,0,635);
    rect(c,0,568,1600,332,gradient(c,0,568,0,900,night?['#a569a1','#23225b']:['#f3c180','#287386']));
    for(let i=0;i<36;i++){
      const len=(i*59)%165+21;
      rect(c,969-len*.5+(i*89)%43,576+i*8,len,3.5,'#fff0c88a',2);
      rect(c,(i*349)%1500,583+(i*19)%273,i*2+39,2,'#fffde455',1);
    }
    const pine=(px,py,size,color)=>{
      rect(c,px-size*.034,py-size*.29,size*.068,size*.29,color);
      for(let i=0;i<3;i++) {
        const y=py-size*(1-i*.21),r=size*(.15+i*.044);
        poly(c,color,px,y,px-r,y+size*.47,px+r,y+size*.47);
      }
    };
    const dark=night?'#161938':'#163e50';
    for(let i=0;i<40;i++){
      const x=i*43;
      if(x<550 || x>1160)pine(x,600+15*Math.sin(i),Math.abs(x-827)*.3*((i*83)%71+42)/100,dark);
    }
    poly(c,dark,0,463,587,590,721,620,0,661);poly(c,dark,1600,456,1217,575,1090,641,1600,664);
    const land=night?'#0e102c':'#102e40';
    poly(c,land,0,714,232,698,531,747,651,711,941,752,1102,805,1470,712,1600,685,1600,900,0,900);
    for(let i=0;i<13;i++){
      pine(i*52,788-i%3*30,116+(i*39)%78+(12-i)*21,land);
      pine(1600-i*36,822-i%2*18,189+(i*47)%200,land);
    }
    // A small tent and flag make a useful detail to inspect with the loupe.
    poly(c,'#ff9a48',757,748,837,611,972,637,1043,768);
    poly(c,'#ffe4a1',757,748,837,611,910,763);poly(c,'#934137',784,751,837,649,865,758);
    line(c,969,638,969,540,5,'#f7efdd');poly(c,'#f45149',970,542,1037,560,970,579);
    for(let i=0;i<4;i++)circle(c,885+28*i,711+i*6,6,'#ffe9b1');
    c.restore();
  }
  function image(c,source,card,unit,x,y,w,h,fit='cover',fallback) {
    c.save();path(c,x,y,w,h);c.clip();
    const sw=source && (source.videoWidth || source.naturalWidth || source.width);
    const sh=source && (source.videoHeight || source.naturalHeight || source.height);
    if(sw && sh) {
      const scale=(fit==='contain'?Math.min(w/sw,h/sh):Math.max(w/sw,h/sh))*(card.mediaScale || 100)/100;
      c.drawImage(source,x+(w-sw*scale)/2+(card.mediaX||0)/unit,y+(h-sh*scale)/2+(card.mediaY||0)/unit,sw*scale,sh*scale);
    } else if(fallback!==undefined) landscape(c,x,y,w,h,fallback);
    c.restore();
  }
  return {family,tau,clamp,ease,smooth,mix,arc,circle,path,rect,poly,line,gradient,contrast,label,lines,block,image,landscape};
}));
