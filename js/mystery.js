(function (root, factory) {
  var api = factory(root.CardModel || require('./model'), root.CardFonts || require('./fonts'), root.CardMotionOrder || require('./motion-order'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.CardMystery = api;
}(typeof window === 'undefined' ? this : window, function (model, fonts, order) {
  'use strict';
  var font = '"Yu Gothic UI","Meiryo","Noto Sans CJK JP",sans-serif';
  var gemColors = ['#ff9468', '#8cdac3', '#beb0ff', '#68ccff', '#ffd176'];
  function ramp(value) { return Math.max(0, Math.min(1, value)); }
  function smooth(t) { t = ramp(t); return t*t*(3-2*t); }
  function ease(t) { t=ramp(t); return t*t*t*(10+t*(6*t-15)); }
  function start(p,index) { return Math.max(model.mysteryArrowsEnd,model.mysteryOpenTimes(p.mystery)[index]); }
  function mediaTime(p,time,index) { return Math.max(0,time-start(p,index)); }
  function transitionDuration(p) { return Math.min(.78,p.duration-p.mystery.revealAt); }
  function layout(project) {
    var ratio={'5:7':5/7,'2:3':2/3,'3:4':3/4}[project.mystery.ratio] || 5/7;
    var w=project.width,h=project.height,ch=Math.min(h*.392,w*.243/ratio),cw=ch*ratio;
    var dx=Math.min((w-cw)/2-w*.052,cw*1.65), dy=Math.min((h-ch)/2-h*.052,ch*1.12);
    return [[-1,-1],[0,-1],[1,0],[0,1],[-1,1]].map(function(pos) {
      return {x:w/2+dx*pos[0],y:h/2+dy*pos[1],w:cw,h:ch};
    });
  }
  function landingTime(index) { return .84+index*.12; }
  function pose(p,i,t,box) {
    var cue=start(p,i), end=Math.min(cue,landingTime(order.rank(p.mystery,i,5))), begin=Math.max(0,end-.84);
    var entry=end===begin ? 1 : ease((t-begin)/(end-begin));
    var turn=smooth((t-cue)/model.mysteryFlipDuration);
    var tilt=Math.sin(Math.PI*turn);
    return {x:box.x, y:box.y+(1-entry)*box.h*.47-tilt*box.h*.045,
      opacity:entry, scaleX:Math.max(.012,Math.abs(Math.cos(Math.PI*turn))),
      tilt:tilt, front:turn>=.5};
  }
  function hitTest(p,t,point) {
    if(t>=p.mystery.revealAt) return p.mystery.itemIndex;
    return layout(p).findIndex(function(box,i) {
      var at=pose(p,i,t,box);
      return at.opacity>.05 && Math.abs(point.x-at.x)<=box.w*at.scaleX/2 && Math.abs(point.y-at.y)<=box.h/2;
    });
  }
  function itemBox(p) {
    var tall = p.width < p.height;
    return {x:p.width * (tall ? 0.5 : 0.28), y:p.height * (tall ? 0.32 : 0.5),
      size:Math.min(p.width*(tall ? 0.73 : 0.42),p.height*(tall ? 0.45 : 0.8))};
  }
  function path(c, points, close) {
    c.beginPath(); points.forEach(function (p,i) { if (i) c.lineTo(p[0],p[1]); else c.moveTo(p[0],p[1]); });
    if (close) c.closePath();
  }
  function gem(c, x, y, size, i) {
    c.save(); c.translate(x,y); c.scale(size/100,size/100); c.rotate((i-2)*0.09);
    var a=[0,-47], b=[29,-16], d=[20,21], e=[-4,46], f=[-28,14], g=[-24,-19], m=[5,-9];
    [[a,b,m,'#f1efff'],[a,m,g,'#c6c1e4'],[g,m,f,gemColors[i]],[m,b,d,gemColors[i]],
     [m,d,e,'#535483'],[f,m,e,'#8581bc']].forEach(function (face) {
       path(c,face.slice(0,3),true); c.fillStyle=face[3]; c.fill();
     });
    c.restore();
  }
  function mace(c,x,y,size) {
    c.save(); c.translate(x,y); c.scale(size/100,size/100); c.rotate(.54);
    var parts=[
      [[-4,-16],[4,-16],[3,42],[-3,42],'#354562'],
      [[-3,-14],[0,-14],[0,39],[-3,40],'#83bbeb'],
      [[-5,36],[4,36],[6,42],[0,47],[-6,42],'#9aabd0'],
      [[-11,-8],[11,-8],[8,-2],[-8,-2],'#c6ad70'],
      [[0,-48],[15,-36],[22,-18],[12,-6],[-8,-5],[-20,-18],[-15,-34],'#68778e'],
      [[0,-48],[7,-34],[-3,-13],[-15,-14],[-15,-34],'#ecf1fa'],
      [[7,-34],[15,-36],[22,-18],[12,-6],[6,-12],'#859dc1'],
      [[7,-34],[6,-12],[-3,-6],[-3,-13],'#becde2'],
      [[-20,-18],[-15,-34],[-15,-14],[-8,-5],'#adbad0'],
      [[-5,-49],[1,-53],[8,-48],[5,-43],[-4,-43],'#d7bd7d']
    ];
    parts.forEach(function(face){path(c,face.slice(0,-1),true);c.fillStyle=face[face.length-1];c.fill();});
    c.strokeStyle='#d8c395';c.lineWidth=1.5;
    for(var y0=14;y0<34;y0+=5){path(c,[[-3,y0+2],[3,y0]],false);c.stroke();}
    c.restore();
  }
  function media(c, el, card, x, y, w, h, i) {
    if (!el) { if (i===2) mace(c,x,y,Math.min(w,h)*.93); else gem(c,x,y,Math.min(w,h)*.85,i); return; }
    var sw = el.videoWidth || el.naturalWidth || el.width, sh = el.videoHeight || el.naturalHeight || el.height;
    if (!sw || !sh) return;
    var scale = Math.min(w/sw,h/sh)*(card.mediaScale/100);
    c.drawImage(el,x-sw*scale/2+card.mediaX,y-sh*scale/2+card.mediaY,sw*scale,sh*scale);
  }
  function backdrop(c,w,h,a,b) {
    var bg=c.createLinearGradient(0,0,w*0.3,h); bg.addColorStop(0,a); bg.addColorStop(1,b);
    c.fillStyle=bg; c.fillRect(0,0,w,h);
  }
  function drawArrows(c,slots,t) {
    var startAt=landingTime(slots.length-1)+.10;
    if (t<=startAt) return;
    var progress=ramp((t-startAt)/(model.mysteryArrowsEnd-startAt));
    c.lineCap='round'; c.lineJoin='round'; c.strokeStyle='#e54553';
    for (var i=0;i<slots.length-1;i++) {
      var f=ease((progress-i/6)*2);
      if (!f) continue;
      var a=slots[i], b=slots[i+1], dx=b.x-a.x, dy=b.y-a.y, length=Math.hypot(dx,dy);
      var ux=dx/length, uy=dy/length;
      var edge=Math.min(a.w/(2*Math.abs(ux)),a.h/(2*Math.abs(uy)))+a.w*.055;
      var travel=Math.max(0,length-2*edge), x=a.x+ux*edge, y=a.y+uy*edge;
      var head=Math.min(a.w*.10,travel*.34)*smooth(f/.35);
      c.save(); c.translate(x,y); c.rotate(Math.atan2(dy,dx)); c.lineWidth=a.w*.024;
      var tip=travel*f;
      path(c,[[0,0],[tip,0]],false); c.stroke();
      path(c,[[tip-head,-head*.55],[tip,0],[tip-head,head*.55]],false); c.stroke(); c.restore();
    }
  }
  function frame(c,w,h,r) {
    var x=w/2,y=h/2;
    c.beginPath();c.moveTo(-x+r,-y);
    c.arcTo(x,-y,x,y,r);c.arcTo(x,y,-x,y,r);
    c.arcTo(-x,y,-x,-y,r);c.arcTo(-x,-y,x,-y,r);c.closePath();
  }
  function artBox(slot) {
    return {w:slot.w*.88,h:slot.h*.735};
  }
  function face(c,w,h,front,number) {
    var foil=c.createLinearGradient(-w*.46,-h*.4,w*.5,h*.48);
    foil.addColorStop(0,'#f4dfaa');foil.addColorStop(.38,'#bda06a');
    foil.addColorStop(.7,'#8a7254');foil.addColorStop(1,'#edd2a0');
    frame(c,w,h,w*.065);c.fillStyle=foil;c.fill();
    var ink=c.createLinearGradient(-w/2,-h/2,w/2,h/2);
    ink.addColorStop(0,front?'#344044':'#343447');
    ink.addColorStop(.5,front?'#1a282e':'#232536');ink.addColorStop(1,'#141720');
    frame(c,w*.969,h-w*.031,w*.053);c.fillStyle=ink;c.fill();
    frame(c,w*.918,h-w*.082,w*.04);c.strokeStyle='rgba(225,194,141,.38)';c.lineWidth=w*.005;c.stroke();
    c.font='bold '+w*.116+'px Georgia,serif';c.textAlign='left';c.textBaseline='middle';
    c.fillStyle='#f2dfb9';c.fillText(String(number),-w*.398,-h*.402);
    c.save();c.translate(w*.373,h*.402);
    path(c,[[0,-w*.034],[w*.023,0],[0,w*.034],[-w*.023,0]],true);c.fillStyle=foil;c.fill();c.restore();
    if (front) return;
    // Engraved lozenges surround the central mark while leaving the index clear.
    for (var ring=0;ring<2;ring++) {
      var x=w*(.365-ring*.047),y=h*(.324-ring*.042);
      path(c,[[0,-y],[x,0],[0,y],[-x,0]],true);
      c.strokeStyle=ring?'#706478':'#bb9b71';c.lineWidth=w*(ring?.005:.008);c.stroke();
    }
    c.fillStyle='#fff1d2';c.font='bold '+w*.47+'px Georgia,serif';c.textAlign='center';c.fillText('?',0,h*.012);
  }
  function drawBoard(c,p,t,images,slots,movingItem) {
    backdrop(c,p.width,p.height,'#14111a','#390e1a');
    c.save();
    drawArrows(c,order.indices(p.mystery,5).map(function (i) { return slots[i]; }),t);
    slots.forEach(function (box,i) {
      var at=pose(p,i,t,box), cw=box.w,ch=box.h;
      if (!at.opacity) return;
      c.save(); c.globalAlpha*=at.opacity; c.translate(at.x,at.y);
      c.transform(at.scaleX,-at.tilt*.058,0,1,0,0);
      face(c,cw,ch,at.front,i+1);
      if (at.front && (!movingItem || i!==p.mystery.itemIndex)) {
        var art=artBox(box);
        c.save();c.beginPath();c.rect(-art.w/2,-art.h/2,art.w,art.h);c.clip();
        media(c,images[i],p.cards[i],0,0,art.w,art.h,i);c.restore();
      }
      c.restore();
    }); c.restore();
  }
  function lines(c, text, width) {
    var result=[];
    text.split(/\r?\n/).forEach(function (paragraph) {
      var line='';
      Array.from(paragraph.normalize('NFC')).forEach(function (ch) {
        if (line && c.measureText(line+ch).width>width) {result.push(line); line='';}
        line+=ch;
      }); result.push(line);
    }); return result;
  }
  function textBlock(c,value,x,y,width,height,initial,weight,color,family) {
    var size=initial, list;
    do {
      c.font=weight+' '+size+'px '+family; list=lines(c,value,width);
      if (list.length*size*1.3<=height) break;
      size*=0.88;
    } while (size>0.8);
    c.fillStyle=color; c.textBaseline='top'; c.textAlign='left';
    list.forEach(function (line,i) {c.fillText(line,x,y+i*size*1.3,width);});
  }
  function drawItem(c,p,age,card,image,intro,i,from,mix) {
    var w=p.width,h=p.height,tall=w<h,box=itemBox(p);
    c.save(); c.globalAlpha*=mix;
    backdrop(c,w,h,'#201628','#44245e');
    var halo=c.createRadialGradient(box.x,box.y,0,box.x,box.y,box.size*.75);
    halo.addColorStop(0,'rgba(176,123,226,.37)'); halo.addColorStop(1,'rgba(126,84,178,0)');
    c.fillStyle=halo; c.fillRect(0,0,w,h); c.restore();
    // Carry the same front face from its slot to the showcase, including the video's clock.
    var move=function(a,b){return a+(b-a)*mix;};
    var phase=age-.55*(1-Math.exp(-age/.55));
    var custom=p.mode==='relic' && Array.isArray(intro.motionOrder);
    function delay(slot) { return custom ? order.rank(intro,slot,3)*.23 : (slot===2 ? .23 : 0); }
    c.save();
    if (custom) c.globalAlpha*=smooth((age-delay(0))/.35);
    c.translate(from ? move(from.x,box.x) : box.x,from ? move(from.y,box.y) : box.y);
    var art=from ? artBox(from) : {w:box.size*.9,h:box.size*.9},clipW=move(art.w,box.size*1.06),clipH=move(art.h,box.size*1.1);
    c.beginPath(); c.rect(-clipW/2,-clipH/2,clipW,clipH); c.clip();
    c.translate(0,Math.sin(phase*1.5)*box.size*.014*mix); c.rotate(.13*Math.sin(phase*1.2)*mix);
    c.scale(Math.cos(phase*1.72),1);
    media(c,image,card,0,0,move(art.w,box.size*.9),move(art.h,box.size*.9),i); c.restore();
    var x=w*(tall?.1:.53), y=h*(tall?.59:.33), tw=w*(tall?.8:.42), unit=Math.min(w,h);
    var titleFade=smooth((age-delay(1))/.55);
    c.save(); c.globalAlpha*=mix;
    c.save(); c.globalAlpha*=titleFade;
    c.fillStyle='#ddb97e'; c.fillRect(x,y,unit*.069,unit*.006);
    c.textBaseline='bottom'; c.font='600 '+unit*.022+'px '+font; c.fillText('RELIC   /   0'+(i+1),x,y-unit*.021);
    textBlock(c,intro.title,x,y+unit*.035,tw,h*(tall?.115:.185),unit*.083,'bold','#fff6e7',fonts.family(intro.titleFont,font));
    c.restore();
    c.globalAlpha*=(custom ? 1 : titleFade)*smooth((age-delay(2))/.38);
    textBlock(c,intro.description,x,y+h*(tall?.15:.247),tw,h*(tall?.21:.29),unit*.035,'normal','#e4d7ee',fonts.family(intro.descriptionFont,font)); c.restore();
  }
  function drawRelic(c,p,time,image) {
    drawItem(c,p,time,p.cards[0],image,p.relic,p.relic.artIndex,null,1);
  }
  function draw(c,project,t,images) {
    var age=t-project.mystery.revealAt, mix=ease(age/transitionDuration(project)), slots=layout(project);
    c.save();
    if (mix<1) drawBoard(c,project,t,images,slots,age>0);
    if (age>0) {
      var m=project.mystery,i=m.itemIndex;
      drawItem(c,project,age,project.cards[i],images[i],m.intros ? m.intros[i] : m,i,slots[i],mix);
    }
    c.restore();
  }
  return {draw:draw, drawRelic:drawRelic, layout:layout, pose:pose, hitTest:hitTest, itemBox:itemBox, artBox:artBox, start:start, mediaTime:mediaTime, transitionDuration:transitionDuration};
}));
