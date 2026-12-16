(function (root, factory) {
  'use strict';
  const api=factory(root.CardFonts || require('./fonts'));
  if (typeof module==='object' && module.exports) module.exports=api;
  root.CardSpinPickup=api;
}(typeof window==='undefined'?this:window, function (fonts) {
  'use strict';

  const TAU=Math.PI*2;
  function clamp(x,lo=0,hi=1) {return Math.max(lo,Math.min(hi,x));}
  function ease(x) {x=clamp(x);return x*x*(3-2*x);}
  function rounded(n) {return Number(n.toFixed(6));}
  function enabled(p) {return !!(p.mode==='spin' && p.spin && p.spin.pickup && p.spin.pickup.enabled);}
  function start(p) {return enabled(p)?rounded(p.duration-p.spin.pickup.duration):p.duration;}
  function hasText(p) {
    return enabled(p) && !!(p.spin.pickup.title.trim() || p.spin.pickup.description.trim());
  }
  function validate(p) {
    const s=p.spin.pickup;
    if (s===undefined) return [];
    if (!s || typeof s!=='object' || Array.isArray(s) || typeof s.enabled!=='boolean' ||
        (s.restart!==undefined && typeof s.restart!=='boolean') ||
        !Number.isInteger(s.slot) || s.slot<0 || !Array.isArray(p.cards) || s.slot>=p.cards.length) {
      return ['ピックアップする素材を選び直してください。'];
    }
    const errors=[];
    if (!Number.isFinite(s.duration) || s.duration<1.5 || s.duration>119.5 ||
        (s.enabled && p.duration-s.duration<.5-1e-7)) {
      errors.push('回転は0.5秒以上、紹介は1.5秒以上、全体は120秒以内にしてください。');
    }
    if (typeof s.title!=='string' || s.title.length>48 || /[\r\n]/.test(s.title) ||
        typeof s.description!=='string' || s.description.length>240 ||
        (s.enabled && s.description.split(/\r\n?|\n/).length>12)) {
      errors.push('見出しは1行48文字以内、説明文は12行240文字以内で入力してください。');
    }
    if (!fonts.valid(s.titleFont) || !fonts.valid(s.descriptionFont)) errors.push('フォント名は128文字以内で指定してください。');
    return errors;
  }
  function setTiming(p,ringSeconds,introSeconds) {
    const s=p.spin.pickup;
    s.duration=rounded(clamp(introSeconds,1.5,119.5));
    p.duration=rounded(clamp(ringSeconds,.5,120-s.duration)+s.duration);
  }
  function toggle(p,on,slot) {
    const ringSeconds=start(p);
    if (!p.spin.pickup) {
      p.spin.pickup={enabled:false,slot:0,duration:4,restart:false,title:'',description:'',titleFont:'',descriptionFont:''};
    }
    const s=p.spin.pickup;
    if (slot!==undefined) s.slot=slot;
    s.enabled=on;
    if (on) setTiming(p,ringSeconds,s.duration);
    else p.duration=ringSeconds;
  }
  function target(p,items) {
    const slot=p.spin.pickup.slot;
    return items.indices.includes(slot)?slot:items.indices[0];
  }

  // Continue in the original direction to the next occurrence of the chosen
  // source. Identify the physical plane, not just its repeated source slot.
  function transition(p,time,items) {
    if (!enabled(p)) return null;
    const ring=start(p), elapsed=time-ring;
    if (elapsed<0) return null;
    const s=p.spin, slot=target(p,items), dir=s.direction==='left'?-1:1;
    const endAngle=dir*s.angle*TAU/360+TAU*s.turns;
    let distance=Infinity, index=-1;
    for (let i=items.indices.indexOf(slot);i<items.count;i+=items.indices.length) {
      let angle=((TAU*i/items.count-endAngle)%TAU+TAU)%TAU;
      if (TAU-angle<1e-8) angle=0;
      if (angle<distance) {distance=angle;index=i;}
    }
    // Leave at least one fully settled frame even at 1 fps.
    const seconds=Math.min(1.18+distance*.24,s.pickup.duration*.57,s.pickup.duration-1/p.fps);
    const align=seconds*(.23+.34*Math.sqrt(distance/TAU));
    const t=clamp(elapsed/align);
    // Hermite interpolation with bounded initial angular velocity and zero
    // terminal velocity. Tilting settles before the selected clip pulls out.
    const velocity=Math.min(distance*2.5,TAU*s.turns/ring*align);
    const turn=distance*ease(t)+velocity*t*(1-t)*(1-t);
    const move=elapsed>=seconds-1e-9?1:clamp((elapsed-align)/(seconds-align));
    return {slot,index,seconds,turn:dir*turn,level:ease(t),lift:ease(move),
      fade:ease(move/.84),copy:ease((move-.36)/.64)};
  }

  // Align an optional replay with the first fully enlarged output frame.
  function restartFrame(p,pick) {
    if (!pick || !p.spin.pickup.restart || p.cards[pick.slot].mediaType!=='video') return Infinity;
    return Math.ceil((start(p)+pick.seconds)*p.fps-1e-8);
  }
  // Both the projection and the caption use this same final framing.
  function layout(p) {
    const w=p.width,h=p.height,stack=w/h<1.17,caption=hasText(p),ratio=9/16;
    if (!caption) {
      const height=Math.min(h*.83,w*.84/ratio);
      return {x:w/2,y:h/2,width:height*ratio,height,box:null};
    }
    if (stack) {
      const height=Math.min(h*.505,w*.76/ratio);
      return {x:w*.5,y:h*.055+height/2,width:height*ratio,height,
        box:{x:w*.065,y:h*.598,width:w*.87,height:h*.345}};
    }
    const height=Math.min(h*.805,w*.34/ratio),width=height*ratio;
    const gap=Math.min(w*.05,h*.085),copyWidth=Math.min(w*.515,h*.995);
    const left=(w-width-copyWidth-gap)/2;
    return {x:left+width/2,y:h/2,width,height,
      box:{x:left+width+gap,y:h*.14,width:copyWidth,height:h*.72}};
  }
  return {enabled,start,hasText,validate,setTiming,toggle,target,transition,restartFrame,layout};
}));
