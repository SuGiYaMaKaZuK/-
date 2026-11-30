(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.CardMystery = api;
}(typeof window === 'undefined' ? this : window, function () {
  'use strict';
  var font = '"Yu Gothic UI","Meiryo","Noto Sans CJK JP",sans-serif';
  var gemColors = ['#ff9468', '#8cdac3', '#beb0ff', '#68ccff', '#ffd176'];
  function ramp(value) { return Math.max(0, Math.min(1, value)); }
  function smooth(t) { t = ramp(t); return t*t*(3-2*t); }
  function start(project) { return project.mystery.revealAt - 0.7; }
  function mediaTime(project, time) { return Math.max(0, time - start(project)); }
  function layout(project) {
    var w = project.width, h = project.height;
    var cw = Math.min(w * 0.243, h * 0.335), ch = cw * 1.19;
    var dx = cw * 1.19, dy = ch * 0.58;
    return Array.from({length:5}, function (_, i) {
      return {x:w/2 + (i<2 ? i-0.5 : i-3)*dx, y:h/2 + (i<2 ? -dy : dy), w:cw, h:ch};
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
  function drawBoard(c,p,t,images) {
    var w=p.width,h=p.height, slots=layout(p), cue=p.mystery.revealAt;
    backdrop(c,w,h,'#14111a','#390e1a');
    var enter=Math.min(1.5,cue*0.34), wires=smooth((t-enter)/(cue*0.36));
    c.save(); c.translate(w/2,h/2);
    var zoom=1+0.14*smooth((t-cue+0.38)/0.62); c.scale(zoom,zoom); c.translate(-w/2,-h/2);
    [[0,1],[1,4],[4,3],[3,2],[2,0]].forEach(function (edge,i) {
      var f=smooth(wires*3-i*0.48), a=slots[edge[0]],b=slots[edge[1]];
      if (!f) return;
      var bow = i===1 ? a.w*.98 : i===4 ? -a.w*.67 : 0;
      var cx=(a.x+b.x)/2+bow, cy=(a.y+b.y)/2-(i===1 ? a.h*.22 : 0);
      var firstX=a.x+(cx-a.x)*f, firstY=a.y+(cy-a.y)*f;
      var endX=firstX+(cx+(b.x-cx)*f-firstX)*f, endY=firstY+(cy+(b.y-cy)*f-firstY)*f;
      c.beginPath(); c.moveTo(a.x,a.y); c.quadraticCurveTo(firstX,firstY,endX,endY);
      c.strokeStyle='#e54553'; c.lineWidth=a.w*.023; c.stroke();
    });
    slots.forEach(function (box,i) {
      var rise=smooth((t/enter-i*0.105)/0.58);
      if (!rise) return;
      var flip=smooth((t-start(p))/0.52), cw=box.w,ch=box.h;
      c.save(); c.globalAlpha=rise; c.translate(box.x,box.y+(1-rise)*h*0.53);
      c.scale(Math.max(0.009,Math.abs(Math.cos(Math.PI*flip))),1);
      var panel=c.createLinearGradient(-cw/2,-ch/2,cw/2,ch/2);
      panel.addColorStop(0,'#30303a'); panel.addColorStop(1,'#111018');
      c.fillStyle=panel; c.fillRect(-cw/2,-ch/2,cw,ch);
      c.strokeStyle='#e9e2db'; c.lineWidth=cw*0.012; c.strokeRect(-cw/2,-ch/2,cw,ch);
      c.strokeStyle='#615760'; c.lineWidth=cw*0.006; c.strokeRect(-cw*0.47,-ch*0.47,cw*0.94,ch*0.94);
      c.textAlign='center'; c.textBaseline='middle';
      c.fillStyle='#d0c9c7'; c.font='600 '+cw*.063+'px '+font; c.fillText('FILE  /  0'+(i+1),0,-ch*.39);
      if (flip < 0.5) {
        c.fillStyle='#f6f0e3'; c.font='bold '+ch*0.5+'px Georgia,serif'; c.fillText('?',0,ch*.013);
      } else {
        c.save(); c.beginPath(); c.rect(-cw*.45,-ch*.31,cw*.9,ch*.64); c.clip();
        media(c,images[i],p.cards[i],0,0,cw*.85,ch*.6,i); c.restore();
      }
      c.fillStyle=i===p.mystery.itemIndex && flip>0.5?'#ffe1a0':'#d7ab5b';
      c.fillRect(-cw*.46,ch*.345,cw*.92,ch*.1); c.fillStyle='#211a1c';
      c.font='bold '+cw*.067+'px '+font; c.fillText('RELIC   0'+(i+1),0,ch*.397);
      c.restore();
    }); c.restore();
  }
  function lines(c, text, width) {
    var result=[];
    text.split(/\r?\n/).forEach(function (paragraph) {
      var line='';
      Array.from(paragraph).forEach(function (ch) {
        if (line && c.measureText(line+ch).width>width) {result.push(line); line='';}
        line+=ch;
      }); result.push(line);
    }); return result;
  }
  function textBlock(c,value,x,y,width,height,initial,weight,color) {
    var size=initial, list;
    do {
      c.font=weight+' '+size+'px '+font; list=lines(c,value,width);
      if (list.length*size*1.3<=height) break;
      size*=0.88;
    } while (size>0.8);
    c.fillStyle=color; c.textBaseline='top'; c.textAlign='left';
    list.forEach(function (line,i) {c.fillText(line,x,y+i*size*1.3,width);});
  }
  function drawItem(c,p,age,images) {
    var w=p.width,h=p.height, tall=w<h, box=itemBox(p), i=p.mystery.itemIndex;
    backdrop(c,w,h,'#201628','#44245e');
    var halo=c.createRadialGradient(box.x,box.y,0,box.x,box.y,box.size*.75);
    halo.addColorStop(0,'rgba(176,123,226,.37)'); halo.addColorStop(1,'rgba(126,84,178,0)');
    c.fillStyle=halo; c.fillRect(0,0,w,h);
    c.save(); c.translate(box.x,box.y); c.beginPath(); c.rect(-box.size*.53,-box.size*.55,box.size*1.06,box.size*1.1); c.clip();
    c.translate(0,Math.sin(age*1.8)*box.size*.019); c.rotate(-.13+.14*Math.sin(age*1.6));
    c.scale(Math.cos(age*2.35),1); media(c,images[i],p.cards[i],0,0,box.size*.9,box.size*.9,i); c.restore();
    var x=w*(tall?.1:.53), y=h*(tall?.59:.33), tw=w*(tall?.8:.42), unit=Math.min(w,h);
    c.save(); c.globalAlpha=smooth((age+.04)/.36);
    c.fillStyle='#ddb97e'; c.fillRect(x,y,unit*.069,unit*.006);
    c.textBaseline='bottom'; c.font='600 '+unit*.022+'px '+font; c.fillText('RELIC   /   0'+(i+1),x,y-unit*.021);
    textBlock(c,p.mystery.title,x,y+unit*.035,tw,h*(tall?.115:.185),unit*.083,'bold','#fff6e7');
    c.globalAlpha*=smooth((age-.23)/.38);
    textBlock(c,p.mystery.description,x,y+h*(tall?.15:.247),tw,h*(tall?.21:.29),unit*.035,'normal','#e4d7ee'); c.restore();
  }
  function draw(c,project,t,images) {
    var age=t-project.mystery.revealAt, mix=smooth(age/.32);
    c.save();
    if (mix<1) drawBoard(c,project,t,images);
    if (mix>0) {c.globalAlpha*=mix; drawItem(c,project,age,images);}
    c.restore();
  }
  return {draw:draw, layout:layout, itemBox:itemBox, start:start, mediaTime:mediaTime};
}));
