(function (root, factory) {
  var api = factory(root.CardFonts || require('./fonts'), root.CardMotionOrder || require('./motion-order'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.CardGallery = api;
}(typeof window === 'undefined' ? this : window, function (fonts, order) {
  'use strict';
  // Design coordinates match a 16:9 stage; the board always fits as a unit.
  var W = 900, H = 506, cardW = 210, cardH = 341;
  var art = {x:12, y:30, width:186, height:168};
  function smooth(t) { t = Math.min(1, Math.max(0, t)); return t*t*(3-2*t); }
  function start(p, i) { var rank=order.rank(p.gallery,i,3); return rank === 0 ? 0 : (.40 + (rank-1)*.54)*p.duration/6; }
  var zoomEnd=4, exitDuration=.30;
  function exitStart(i) { return 4.87+i*.20; }
  // In these intervals the complete board, including its camera, is stationary.
  function stillState(p,time) {
    var t=time*6/p.duration;
    if (t>=exitStart(2)+exitDuration) return 1;
    return t>=zoomEnd && t<=exitStart(0) ? 0 : -1;
  }
  function stage(p, time) {
    var t = time*6/p.duration;
    return Math.min(p.width/W,p.height/H)*(.80+.20*(1-Math.pow(1-Math.min(1,Math.max(0,t/zoomEnd)),3)));
  }
  function pose(p, time, i) {
    var t = time*6/p.duration;
    var rank = order.rank(p.gallery,i,3);
    var enter = rank===0 ? 1 : smooth((time-start(p,i))*6/p.duration/.31);
    var exit = smooth((t-exitStart(rank))/exitDuration);
    return {x:228+i*245, y:(i===1?282:225)+19*(1-enter)-8*exit,
      scale:.82+.18*enter-.20*exit, alpha:enter*(1-exit)};
  }
  function hitTest(p, time, point) {
    var scale=stage(p,time), x=(point.x-p.width/2)/scale+W/2, y=(point.y-p.height/2)/scale+H/2;
    for (var i=0;i<3;i++) {
      var s=pose(p,time,i), dx=(x-s.x)/s.scale+cardW/2, dy=(y-s.y)/s.scale+cardH/2;
      if (s.alpha>.05 && dx>=0 && dx<=cardW && dy>=0 && dy<=cardH && dx-dy<=cardW-46) return i;
    }
    return -1;
  }
  function drawGrid(c,p) {
    c.fillStyle=p.backgroundColor; c.fillRect(0,0,p.width,p.height);
    var unit=Math.max(p.width/8,p.height/5);
    c.save(); c.translate(p.width*.1,p.height*.09); c.scale(unit,unit);
    var w=p.width/unit,h=p.height/unit;
    c.strokeStyle='rgba(218,225,225,.23)';c.lineWidth=.0065;c.beginPath();
    for (var x=-1;x<w;x++) { c.moveTo(x,-1);c.lineTo(x,h); }
    for (var y=-1;y<h;y++) { c.moveTo(-1,y);c.lineTo(w,y); }
    c.stroke(); c.strokeStyle='rgba(220,226,224,.055)';c.beginPath();
    for(var n=-7;n<w+h;n+=4){c.moveTo(n,-1);c.lineTo(n+h+1,h);c.moveTo(n,-1);c.lineTo(n-h-1,h);}
    c.stroke(); c.fillStyle='rgba(218,223,224,.105)';
    for(y=-.76;y<h;y+=.46)for(x=-.91;x<w;x+=.4){c.beginPath();c.moveTo(x-.012,y+.028);c.lineTo(x+.012,y-.029);c.lineTo(x+.019,y-.001);c.lineTo(x-.005,y+.037);c.fill();}
    c.restore();
  }
  function outline(c) {
    c.beginPath(); c.moveTo(0,0); c.lineTo(cardW-46,0);c.lineTo(cardW,46);
    c.lineTo(cardW,cardH);c.lineTo(0,cardH);c.closePath();
  }
  // Neutral geometric artwork appears until the editor assigns a source.
  function sample(c,i) {
    c.save();c.translate(art.x+art.width/2,art.y+art.height/2);c.lineJoin='round';
    c.strokeStyle='#eef1ed';c.lineWidth=2.2;c.beginPath();
    if (i===0) {
      c.moveTo(0,-53);c.lineTo(40,-10);c.lineTo(0,54);c.lineTo(-40,-10);c.closePath();
      c.moveTo(-40,-10);c.lineTo(40,-10);c.moveTo(0,-53);c.lineTo(-15,-10);c.lineTo(0,54);c.lineTo(15,-10);c.closePath();
    } else if (i===1) {
      c.arc(0,0,42,0,2*Math.PI);c.moveTo(12,-32);c.lineTo(5,10);c.lineTo(-12,32);c.lineTo(-5,-10);c.closePath();
      c.moveTo(-30,0);c.lineTo(-20,0);c.moveTo(20,0);c.lineTo(30,0);
    } else {
      for(var j=0;j<8;j++){var a=j*Math.PI/4-Math.PI/2,r=j%2?14:48;
        if(j)c.lineTo(Math.cos(a)*r,Math.sin(a)*r);else c.moveTo(Math.cos(a)*r,Math.sin(a)*r);}
      c.closePath();
    }
    c.stroke();c.restore();
  }
  // Preserve explicit line breaks and wrap at spaces or, for Japanese, characters.
  function lines(c,text,width) {
    var result=[];
    text.replace(/\r\n?/g,'\n').split('\n').forEach(function(paragraph){
      var line='';
      for (var ch of Array.from(paragraph.normalize('NFC'))) {
        if(line && c.measureText(line+ch).width>width) {
          var space=line.lastIndexOf(' ');
          if(space>0){result.push(line.slice(0,space));line=line.slice(space+1);}
          else {result.push(line);line='';}
        }
        line+=ch;
      }
      result.push(line.trim());
    });
    return result;
  }
  function textLayout(c,text,font,w,h,maxSize) {
    var family=fonts.family(font,'"Yu Mincho","Noto Serif CJK JP",serif'), size=maxSize, rows;
    do {
      c.font=size+'px '+family; rows=lines(c,text,w);
      if(rows.length*size*1.20<=h || size<=3) break;
      size-=1;
    } while(size>0);
    return {font:c.font,rows:rows,step:Math.min(size*1.20,h/rows.length)};
  }
  function caption(c,text,font,x,y,w,h,maxSize,align,layouts,index) {
    if (!text.trim()) return;
    var layout=layouts && layouts[index];
    if(!layout){
      layout=textLayout(c,text,font,w,h,maxSize);
      if(layouts)layouts[index]=layout;
    }
    c.font=layout.font;c.fillStyle='#fafaf5';c.textAlign=align;c.textBaseline='middle';
    layout.rows.forEach(function(line,i){if(line)c.fillText(line,x,y+(i+.5)*layout.step,w);});
  }
  function card(c,p,i,image,scale,layouts) {
    c.save();outline(c);c.clip();
    c.save();c.beginPath();c.rect(art.x,art.y,art.width,art.height);c.clip();
    var src=p.cards[i];
    c.translate((src.mediaX || 0)/scale,(src.mediaY || 0)/scale);
    var cx=art.x+art.width/2, cy=art.y+art.height/2, zoom=src.mediaScale/100;
    c.translate(cx,cy);c.scale(zoom,zoom);c.translate(-cx,-cy);
    if(image) {
      var w=image.videoWidth || image.naturalWidth || image.width,h=image.videoHeight || image.naturalHeight || image.height;
      if(w && h){var fit=Math.min(art.width/w,art.height/h);c.drawImage(image,cx-w*fit/2,cy-h*fit/2,w*fit,h*fit);}
    } else if(!src.mediaPath) sample(c,i);
    c.restore();
    caption(c,src.description,src.descriptionFont,cardW/2,art.y+art.height+19,cardW-24,105,20,'center',layouts,i);
    c.restore();c.strokeStyle='#f2f2ed';c.lineWidth=1.55;outline(c);c.stroke();
  }
  function draw(c,p,time,images,background,layouts) {
    var scale=stage(p,time),unit=Math.min(p.width/W,p.height/H);
    if(p.backgroundMode==='solid'){if(background)c.drawImage(background,0,0);else drawGrid(c,p);}
    c.save();c.translate(p.width/2,p.height/2);c.scale(scale,scale);c.translate(-W/2,-H/2);
    for(var i=0;i<3;i++){
      var s=pose(p,time,i);if(s.alpha<=0)continue;
      c.save();c.globalAlpha*=s.alpha;c.translate(s.x,s.y);c.scale(s.scale,s.scale);c.translate(-cardW/2,-cardH/2);
      card(c,p,i,images && images[i],unit,layouts);c.restore();
    }
    c.restore();
    if(p.gallery.footer){
      c.save();c.translate(p.width*.07,p.height*.913);c.scale(unit,unit);
      caption(c,p.gallery.footer,p.gallery.footerFont,0,0,W*.84,26,10,'left',layouts,3);c.restore();
    }
  }
  return {stillState:stillState,draw:draw,drawGrid:drawGrid,start:start,pose:pose,hitTest:hitTest,
    artSize:function(p){var unit=Math.min(p.width/W,p.height/H);return {width:art.width*unit,height:art.height*unit};}};
}));
