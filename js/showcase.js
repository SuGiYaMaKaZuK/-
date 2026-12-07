(function (root, factory) {
  var api = factory(root.CardFonts || require('./fonts'), root.CardMotionOrder || require('./motion-order'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.CardShowcase = api;
}(typeof window === 'undefined' ? this : window, function (fonts, order) {
  'use strict';
  function ease(value) {
    var t = Math.max(0, Math.min(1, value));
    return t*t*(3-2*t);
  }
  function layout(p) {
    var portrait = p.width < p.height;
    var scale = Math.min(p.width/(portrait ? 394 : 700), p.height/(portrait ? 700 : 394));
    var w = p.width/scale, h = p.height/scale;
    return {scale:scale, width:w, height:h, x:portrait ? w/2 : w*.735,
      y:portrait ? h*.28 : h*.51, size:portrait ? 290 : 300,
      textX:portrait ? (w-320)/2 : w*.126, textY:portrait ? h*.55 : h*.18,
      textWidth:portrait ? 320 : Math.min(320, w*.43)};
  }
  function diamond(c, x, y, width, height) {
    c.moveTo(x, y-height); c.lineTo(x+width, y); c.lineTo(x, y+height); c.lineTo(x-width, y); c.closePath();
  }
  function paintBackdrop(c, w, h) {
    var light = c.createRadialGradient(w*.44,h*.39,0,w*.45,h*.47,Math.max(w,h)*.7);
    light.addColorStop(0,'#450951'); light.addColorStop(.52,'#250830'); light.addColorStop(1,'#0b0716');
    c.fillStyle=light; c.fillRect(0,0,w,h);
    var haze=c.createRadialGradient(w*.29,h*.7,0,w*.29,h*.7,h*.83);
    haze.addColorStop(0,'rgba(129,16,151,.18)');haze.addColorStop(1,'rgba(129,16,151,0)');
    c.fillStyle=haze;c.beginPath();c.moveTo(0,h*.12);c.bezierCurveTo(w*.32,h*.39,w*.48,h*.03,w*.69,h);
    c.lineTo(0,h);c.closePath();c.fill();
  }
  function drawDiamonds(c,w,h,time) {
    c.fillStyle='rgba(236,153,252,.085)'; c.beginPath();
    var shift=(time*3)%36;
    for (var y=-36; y<h+36; y+=36) {
      for (var x=18; x<w+18; x+=36) diamond(c,x,y+shift,2,4);
    }
    c.fill();
  }
  function polygon(c, points, color) {
    c.fillStyle=color; c.beginPath(); c.moveTo(points[0],points[1]);
    for (var i=2; i<points.length; i+=2) c.lineTo(points[i],points[i+1]);
    c.closePath(); c.fill();
  }
  function jewel(c,x,y,size) {
    c.save(); c.translate(x,y); c.scale(size,size);
    polygon(c,[-1,-.68,-.25,-1,1,-.46,.8,.65,.12,1,-.9,.55],'#e5a235');
    polygon(c,[-1,-.68,-.25,-1,1,-.46,.05,-.3],'#ffd677');
    polygon(c,[.05,-.3,1,-.46,.8,.65,.12,1],'#97521e');
    polygon(c,[-.64,-.42,0,-.7,.63,-.27,.49,.52,-.06,.74,-.62,.3],'#743990');
    polygon(c,[-.64,-.42,0,-.7,.63,-.27,-.04,-.09],'#e975f1');
    polygon(c,[-.04,-.09,.63,-.27,.49,.52,-.06,.74],'#a03bc1');
    c.restore();
  }
  // Original faceted artwork for a new preset with no assigned media.
  function bow(c) {
    c.lineWidth=2; c.strokeStyle='#d9a8e6'; c.beginPath(); c.moveTo(61,-133); c.lineTo(53,2); c.lineTo(-13,139); c.stroke();
    var spine=[[61,-133],[43,-115],[8,-103],[-4,-77],[1,-41],[-11,-12],[-39,13],[-54,47],[-42,81],[-34,115],[-13,139]];
    c.lineJoin='bevel'; c.lineCap='square';
    ['#281626','#9e624d','#db9964'].forEach(function(color,k){
      c.beginPath(); spine.forEach(function(pt,i){if(i)c.lineTo(pt[0]-k,pt[1]);else c.moveTo(pt[0]-k,pt[1]);});
      c.lineWidth=[18,12,4][k];c.strokeStyle=color;c.stroke();
    });
    polygon(c,[-2,-77,8,-76,8,-47,2,-31,-10,-33,-6,-48],'#42374d');
    polygon(c,[-7,-68,8,-64,8,-57,-8,-60],'#8b7791');
    polygon(c,[-7,-56,8,-53,6,-46,-8,-48],'#74687e');
    polygon(c,[-41,67,-32,64,-26,84,-36,91],'#4d3a51');
    polygon(c,[-39,75,-29,72,-27,78,-37,81],'#907785');
    jewel(c,58,-132,11);jewel(c,1,-91,22);jewel(c,-48,32,25);jewel(c,-13,136,12);
  }
  function drawItem(c,box,card,source,time) {
    var intro=ease(time/.69), settle=1-intro;
    c.save(); c.translate(box.x+settle*box.width*.29+card.mediaX/box.scale,
      box.y+Math.sin(Math.max(0,time-.65)*2.2)*2+card.mediaY/box.scale);
    c.rotate(settle*.99 + Math.sin(Math.max(0,time-.65)*1.5)*.015);
    var size=box.size*card.mediaScale/100;
    if (source) {
      var w=source.videoWidth || source.naturalWidth || source.width;
      var h=source.videoHeight || source.naturalHeight || source.height;
      if (w && h) {
        var fit=size/Math.max(w,h);
        c.drawImage(source,-w*fit/2,-h*fit/2,w*fit,h*fit);
      }
    } else { c.scale(size/300,size/300); bow(c); }
    c.restore();
  }
  // Five-bit rows form the square capitals in the standard game title.
  var glyphs={
    A:[14,17,17,31,17,17,17],B:[30,17,17,30,17,17,30],C:[15,16,16,16,16,16,15],
    D:[30,17,17,17,17,17,30],E:[31,16,16,30,16,16,31],F:[31,16,16,30,16,16,16],
    G:[15,16,16,23,17,17,15],H:[17,17,17,31,17,17,17],I:[31,4,4,4,4,4,31],
    J:[7,2,2,2,2,18,12],K:[17,18,20,24,20,18,17],L:[16,16,16,16,16,16,31],
    M:[17,27,21,21,17,17,17],N:[17,25,25,21,19,19,17],O:[14,17,17,17,17,17,14],
    P:[30,17,17,30,16,16,16],Q:[14,17,17,17,21,18,13],R:[30,17,17,30,20,18,17],
    S:[15,16,16,14,1,1,30],T:[31,4,4,4,4,4,4],U:[17,17,17,17,17,17,14],
    V:[17,17,17,17,17,10,4],W:[17,17,17,21,21,27,17],X:[17,17,10,4,10,17,17],
    Y:[17,17,10,4,4,4,4],Z:[31,1,2,4,8,16,31]
  };
  function titleLine(c,text,font,width,top,size,title) {
    if (!text) return;
    var japanese=fonts.hasJapanese(title);
    var pixel=!font && !japanese && /^[A-Z ]+$/.test(text);
    var cell=Math.min(size/7,width/(text.length*6-1));
    var baseline=top;
    if (!pixel) {
      var family=fonts.textFamily(font,title,'"Arial Black","Yu Gothic UI",sans-serif');
      fonts.fit(c,text,font ? 'normal' : (japanese ? 'bold' : '900'),size,family,width);
      c.textBaseline='alphabetic';
      var ink=c.measureText(text);
      baseline=Number.isFinite(ink.actualBoundingBoxAscent) && Number.isFinite(ink.actualBoundingBoxDescent)
        ? top+(size+ink.actualBoundingBoxAscent-ink.actualBoundingBoxDescent)/2 : top+size*.85;
    }
    var grad=c.createLinearGradient(0,top,0,top+size);
    grad.addColorStop(0,'#ffb6ff');grad.addColorStop(.19,'#fa58fc');grad.addColorStop(1,'#d52ee8');
    function paint(offset,ink) {
      c.fillStyle=ink;
      if (!pixel) {c.fillText(text,0,baseline+offset);return;}
      c.beginPath();
      for(var i=0;i<text.length;i++){
        var rows=glyphs[text[i]]; if(!rows)continue;
        rows.forEach(function(bits,row){for(var col=0;col<5;col++) if(bits & (16>>col)) c.rect((i*6+col)*cell,top+row*cell+offset,cell+.06,cell+.06);});
      }
      c.fill();
    }
    paint(4,'#14051c');paint(0,grad);
  }
  var cues=[0,.31,.57,.61,.89,1.17];
  function cue(settings,index) { return cues[order.rank(settings,index,cues.length)]; }
  function drawDetails(c,box,s,time) {
    var top=169, step=24, next=0, bottom=0;
    // Reserve each description's space before its animation starts.
    var rows=s.details.map(function (row) {
      var lines=row.text.trim() ? row.text.split(/\r\n|[\r\n]/) : [''], y=next;
      next+=33+(lines.length-1)*step;
      if (row.text.trim()) bottom=next-10;
      return {lines:lines,y:y};
    });
    var scale=bottom ? Math.min(1,(box.height-box.textY-top-10)/bottom) : 1;
    s.details.forEach(function (row,i) {
      var alpha=ease((time-cue(s,3+i))/.28);
      if (!row.text.trim() || alpha===0) return;
      var block=rows[i], family=fonts.textFamily(row.font,row.text,'"Yu Gothic UI","Meiryo",sans-serif');
      c.save();c.translate((1-alpha)*-10,top+block.y*scale);c.scale(scale,scale);c.globalAlpha*=alpha;
      c.fillStyle='#ffc642';c.beginPath();diamond(c,6,6,6,7);c.fill();
      // Fit the widest line. One description keeps one type size on every line.
      var available=box.textWidth/scale-23, size=18;
      block.lines.forEach(function (line) {size=fonts.fit(c,line,'normal',size,family,available);});
      c.fillStyle='#fbf3ff';c.textBaseline='middle';
      block.lines.forEach(function (line,j) {if(line)c.fillText(line,23,7+j*step);});
      c.restore();
    });
  }
  function drawText(c,box,s,time) {
    c.save();c.translate(box.textX,box.textY);c.textAlign='left';c.textBaseline='top';
    var reveal=ease((time-cue(s,1))/.4);
    c.save();c.globalAlpha*=reveal;c.translate((1-reveal)*-16,-(1-reveal)*5);
    var lines=s.name.split(/\r?\n/), size=Math.min(46,97/Math.max(1,lines.length));
    lines.forEach(function(line,i){titleLine(c,line,s.nameFont,box.textWidth,29+i*(size+4),size,s.name);});c.restore();
    var badge=ease((time-cue(s,2))/.31);
    if(s.rarity && badge>0){
      c.save();c.globalAlpha*=badge;fonts.fit(c,s.rarity,'900',17,fonts.textFamily(s.rarityFont,s.rarity,'"Courier New",monospace'),box.textWidth-14);
      var bw=Math.min(box.textWidth,c.measureText(s.rarity).width+14);
      c.fillStyle='#ffc33f';c.fillRect(0,0,bw,20);
      c.fillStyle='#28102e';c.textBaseline='middle';c.fillText(s.rarity,7,10);c.restore();
    }
    drawDetails(c,box,s,time);
    c.restore();
  }
  function renderBackdrop(p,createCanvas) {
    var box=layout(p),canvas=createCanvas(p.width,p.height);
    var c=canvas.getContext('2d',{willReadFrequently:true});
    c.scale(box.scale,box.scale);paintBackdrop(c,box.width,box.height);
    return canvas;
  }
  function draw(c,p,seconds,source,backdrop) {
    var box=layout(p), w=box.width,h=box.height;
    // Short edits keep the full entrance and exit; extending a clip extends its hold.
    var speed=Math.min(1,p.duration/3),time=seconds/speed;
    var frames=Math.ceil(p.duration*p.fps-1e-8), frameEnd=(frames-1)/p.fps;
    var leave=ease(1-(frameEnd-seconds)/(.76*speed));
    if(frames<3){time=2;leave=0;}
    else if(seconds<=0 || seconds>=frameEnd)return;
    c.save();c.scale(box.scale,box.scale);
    var enter=ease(time/.56), r=Math.hypot(w,h)*1.14;
    if(enter<1){
      var right=Math.sqrt(r*r-h*h/4);
      c.beginPath();c.arc(w+r+(right-w-r)*enter,h/2,r,0,Math.PI*2);c.clip();
    }
    if(leave>0){
      var bottom=Math.sqrt(r*r-w*w/4);
      c.beginPath();c.arc(w/2,bottom+(h+r-bottom)*leave,r,0,Math.PI*2);c.clip();
    }
    if (backdrop && enter===1 && leave===0) {
      // Copy the fully opaque background at its native resolution. During a wipe
      // each layer must still be composited under the original antialiased clip.
      c.save();c.setTransform(1,0,0,1,0,0);c.drawImage(backdrop,0,0);c.restore();
    } else paintBackdrop(c,w,h);
    drawDiamonds(c,w,h,time);
    var itemTime=time-cue(p.showcase,0);
    if (itemTime>=0) drawItem(c,box,p.cards[0],source,itemTime);
    drawText(c,box,p.showcase,time);
    c.restore();
  }
  return {layout:layout,draw:draw,renderBackdrop:renderBackdrop};
}));
