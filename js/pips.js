(function(root,factory){
  var api=factory(root.CardFonts || require('./fonts'), root.CardMotionOrder || require('./motion-order'));
  if(typeof module==='object' && module.exports) module.exports=api;
  root.CardPips=api;
}(typeof window!=='undefined'?window:this,function(fonts, order){
  'use strict';
  function defaultLabels(){
    return Array.from({length:12},function(_,i){return {text:'P'+(i+1)};});
  }
  function defaults(){
    return {count:6,interval:1.08,color:'#ee3315',title:'ONE CONTINUOUS PATH',subtitle:'› SWITCH POINTS AS YOU GO',labels:defaultLabels()};
  }
  function cycle(s){return 1.32+(s.count-1)*s.interval+1.75;}
  function phase(s,time,index){
    var rank=order.rank(s,index,s.count);
    var age=Math.max(0,time)%cycle(s)-1.32-rank*s.interval;
    var fill=rank===0 ? 1 : Math.min(1,Math.max(0,age/.12));
    var pulse=Math.min(1,Math.max(0,(age-.07)/.25));
    return {fill:fill,pulse:pulse,glow:age>.07 && age<.83 ? Math.min(1,(age-.07)/.12)*(1-(age-.07)/.76) : 0};
  }
  function draw(c,p,time){
    var s=p.pips,unit=Math.min(p.width/860,p.height/406);
    c.save();
    if(p.backgroundMode==='solid'){c.fillStyle=p.backgroundColor;c.fillRect(0,0,p.width,p.height);}
    c.translate(p.width/2,p.height/2);c.scale(unit,unit);
    c.textAlign='center';c.textBaseline='middle';c.fillStyle='#f5f5f5';
    c.font='500 24px '+fonts.family(s.titleFont,'"Arial Narrow","Yu Gothic UI",sans-serif');c.fillText(s.title,0,-37,760);
    c.fillStyle='#c4c4c4';c.font='10px '+fonts.family(s.subtitleFont,'"Courier New","Meiryo",monospace');c.fillText(s.subtitle,0,-11,700);
    c.translate(0,58);
    var fit=Math.min(1,770/(s.count*75-25));
    c.scale(fit,fit);var left=-(s.count-1)*75/2;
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
      c.fillStyle='#dedede';c.font='bold 16px '+fonts.family(label && label.font,'Arial,sans-serif');
      c.fillText(label ? label.text : 'P'+(i+1),x,-36,69);
    }
    c.restore();
  }
  return {defaults:defaults,defaultLabels:defaultLabels,cycle:cycle,phase:phase,draw:draw};
}));
