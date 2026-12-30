(function(root,factory){
  var api=factory(root.CardFonts || require('./fonts'), root.CardMotionOrder || require('./motion-order'));
  if(typeof module==='object' && module.exports) module.exports=api;
  root.CardPips=api;
}(typeof window!=='undefined'?window:this,function(fonts, order){
  'use strict';
  var flagLength=.4;
  function defaultLabels(prefix){
    return Array.from({length:12},function(_,i){return {text:(prefix || 'Day')+(i+1)};});
  }
  function defaults(){
    return {count:7,interval:1.08,color:'#ee3315',title:'ONE CONTINUOUS PATH',subtitle:'› SWITCH POINTS AS YOU GO',
      labels:defaultLabels(),flagSlot:7,loop:false};
  }
  // Only an explicit request from the editor renames an existing preset.
  function setWeek(s){
    s.count=7;s.flagSlot=7;s.loop=false;
    for(var i=0;i<7;i++)s.labels[i].text='Day'+(i+1);
    delete s.motionOrder;
  }
  function cycle(s){return 1.32+(s.count-1)*s.interval+1.75;}
  function clock(s,time){
    var t=Math.max(0,time);
    if(s.loop===false)return t;
    // Keep the first frame of later cycles exact, e.g. 28.65 % 9.55.
    var length=cycle(s),local=t%length;
    return length-local<1e-9?0:local;
  }
  function beat(s,rank){return Number((1.32+rank*s.interval).toFixed(8));}
  function phase(s,time,index){
    var rank=order.rank(s,index,s.count);
    var age=clock(s,time)-beat(s,rank);
    var fill=rank===0 ? 1 : Math.min(1,Math.max(0,age/.12));
    var pulse=Math.min(1,Math.max(0,(age-.07)/.25));
    return {fill:fill,pulse:pulse,glow:age>.07 && age<.83 ? Math.min(1,(age-.07)/.12)*(1-(age-.07)/.76) : 0};
  }
  // The flag follows its physical square, even in reverse or a custom order.
  // The first square is already filled on the opening frame.
  function flagTime(s){
    if(!s.flagSlot || s.flagSlot>s.count)return null;
    var rank=order.rank(s,s.flagSlot-1,s.count);
    return rank===0?0:beat(s,rank);
  }
  function flagPose(s,time){
    var cue=flagTime(s);
    if(cue===null)return null;
    var age=clock(s,time)-cue;
    if(age < -1e-9)return null;
    age=Math.max(0,age);
    if(age>=flagLength-1e-9)return {moving:false,dy:0,tilt:0,lift:0,burst:0,alpha:1};
    var fall=Math.min(1,age/.15),after=Math.max(0,age-.15);
    var bounce=Math.min(1,after/.25),impact=Math.sin(bounce*2*Math.PI)*(1-bounce)*(1-bounce);
    return {
      moving:true,dy:-88*(1-fall*fall)+5*impact,
      tilt:-.16*(1-fall)+.105*impact,
      lift:-9*fall*(1-fall)*4+12*impact,
      burst:after>0 && after<.17 ? after/.17 : 0,
      alpha:Math.min(1,age/.043)
    };
  }
  function drawFlag(c,x,pose){
    if(!pose || pose.alpha===0)return;
    c.save();
    c.globalAlpha*=pose.alpha;
    // The ferrule stays above the label, including on the impact frame.
    c.translate(x-5,-51+pose.dy);
    c.rotate(pose.tilt);
    c.lineJoin='round';c.lineCap='round';
    function pole(color,width,offset){
      c.strokeStyle=color;c.lineWidth=width;
      c.beginPath();c.moveTo(offset,0);c.lineTo(offset,-52);c.stroke();
    }
    pole('#57101a',4.8,0);pole('#ebebef',2.7,0);pole('#ffffff',.9,-.76);
    var k=pose.lift;
    // A swept fly edge, curved seam and darker return give the fabric depth.
    var red=c.createLinearGradient(1,0,48,0);
    red.addColorStop(0,'#ff3543');red.addColorStop(.3,'#ff172c');
    red.addColorStop(.55,'#ca061f');red.addColorStop(.78,'#ef1027');red.addColorStop(1,'#ff3241');
    c.beginPath();c.moveTo(1,-49);
    c.bezierCurveTo(17,-58,28,-38+k*.65,49,-47+k);
    c.quadraticCurveTo(46,-40+k,37,-31+k);
    c.lineTo(48,-17+k);
    c.bezierCurveTo(29,-8+k*.6,17,-28,1,-20);
    c.closePath();c.strokeStyle='#8d0f23';c.lineWidth=2.4;c.stroke();
    c.fillStyle=red;c.fill();
    c.beginPath();c.moveTo(3,-48.4);
    c.bezierCurveTo(18,-55,29,-36+k*.65,46,-45+k);
    c.strokeStyle='#ff8180';c.lineWidth=1.45;c.stroke();
    c.beginPath();c.moveTo(27,-42.6+k*.48);
    c.bezierCurveTo(21,-38,29,-28,25,-18+k*.32);
    c.quadraticCurveTo(20,-28,27,-42.6+k*.48);c.fillStyle='#a3001e73';c.fill();
    c.beginPath();c.arc(0,-54,3.55,0,Math.PI*2);
    c.fillStyle='#ffcf6c';c.strokeStyle='#7b2a1b';c.lineWidth=1.75;c.stroke();c.fill();
    c.beginPath();c.arc(-.95,-55.1,1.35,0,Math.PI*2);c.fillStyle='#fff5db';c.fill();
    if(pose.burst){
      var u=pose.burst;
      c.strokeStyle='#ffd18a';c.lineWidth=2.7*(1-u)+.6;c.globalAlpha*=1-u*u;
      for(var i=-1;i<=1;i++){
        var a=i*.83-Math.PI/2,r=6+14*u,len=9*(1-u);
        c.beginPath();c.moveTo(Math.cos(a)*r,-54+Math.sin(a)*r);
        c.lineTo(Math.cos(a)*(r+len),-54+Math.sin(a)*(r+len));c.stroke();
      }
    }
    c.restore();
  }
  function draw(c,p,time){
    var s=p.pips,unit=Math.min(p.width/860,p.height/406);
    c.save();
    if(p.backgroundMode==='solid'){c.fillStyle=p.backgroundColor;c.fillRect(0,0,p.width,p.height);}
    c.translate(p.width/2,p.height/2);c.scale(unit,unit);
    c.textAlign='center';c.textBaseline='middle';c.fillStyle='#f5f5f5';
    var fit=Math.min(1,770/(s.count*75-25)),left=-(s.count-1)*75/2;
    var flagX=left+(s.flagSlot-1)*75,pose=flagPose(s,time);
    // Reserve the drop path for the whole clip so even a long custom title
    // never jumps or gets covered when the flag enters near the middle.
    var title=fonts.textFamily(s.titleFont,s.title,'"Arial Narrow","Yu Gothic UI",sans-serif');
    var sub=fonts.textFamily(s.subtitleFont,s.subtitle,'"Courier New","Meiryo",monospace');
    fonts.fit(c,s.title,'500',24,title,760);
    var titleFont=c.font,half=c.measureText(s.title).width/2;
    fonts.fit(c,s.subtitle,'normal',10,sub,700);
    var subFont=c.font;
    half=Math.max(half,c.measureText(s.subtitle).width/2);
    var raised=half>0 && flagTime(s)!==null && (flagX-33)*fit<half && (flagX+59)*fit>-half;
    var offset=raised?-75:0;
    c.font=titleFont;c.fillText(s.title,0,-37+offset);
    c.fillStyle='#c4c4c4';c.font=subFont;c.fillText(s.subtitle,0,-11+offset);
    c.translate(0,58);c.scale(fit,fit);
    for(var i=0;i<s.count;i++){
      var x=left+i*75,at=phase(s,time,i);
      if(i<s.count-1){c.fillStyle=s.color;c.fillRect(x+25,-1.6,25,3.2);}
      c.strokeStyle=s.color;c.lineWidth=1.8;c.globalAlpha=.86;c.strokeRect(x-24,-24,48,48);c.globalAlpha=1;
      if(at.glow>0){
        var outer=50+32*at.pulse;c.globalAlpha=at.glow*.42;c.fillStyle=s.color;
        c.fillRect(x-outer/2,-outer/2,outer,outer);c.globalAlpha=1;
      }
      var size=50*at.fill;if(size){c.fillStyle=s.color;c.fillRect(x-size/2,-size/2,size,size);}
      var label=s.labels && s.labels[i];
      c.fillStyle='#dedede';var value=label ? label.text : 'P'+(i+1);
      fonts.fit(c,value,'bold',16,fonts.textFamily(label && label.font,value,'Arial,sans-serif'),69);
      c.fillText(value,x,-36);
    }
    if(pose){
      if(raised){c.beginPath();c.rect(-450,-133,900,145);c.clip();}
      drawFlag(c,flagX,pose);
    }
    c.restore();
  }
  return {defaults:defaults,defaultLabels:defaultLabels,cycle:cycle,phase:phase,draw:draw,
    setWeek:setWeek,flagTime:flagTime,flagPose:flagPose,flagLength:flagLength};
}));
