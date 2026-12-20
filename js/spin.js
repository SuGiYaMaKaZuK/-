(function (root, factory) {
  'use strict';
  const api = factory(root.CardMotionOrder || require('./motion-order'),root.CardSpinPickup || require('./spin-pickup'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.CardSpin = api;
}(typeof window === 'undefined' ? this : window, function (order,pickup) {
  'use strict';

  const TAU = 2 * Math.PI, aspect = 9 / 16;
  function defaults() {
    return {direction:'left', turns:1, angle:0, tilt:0, motion:'fixed', density:20, gap:9, size:100};
  }
  function validate(s,project) {
    const errors = [];
    if (!s || typeof s !== 'object' || Array.isArray(s)) return ['縦動画リングの設定がありません。'];
    if (!['left','right'].includes(s.direction)) errors.push('回転の向きを選んでください。');
    if (!['wave','fixed','pulse'].includes(s.motion)) errors.push('リングの動きを選んでください。');
    if (![0,12,16,20,24].includes(s.density)) errors.push('輪に並べる枚数を選んでください。');
    for (const [key,min,max,label] of [['turns',0,20,'回転数'], ['tilt',-45,45,'傾き'],
      ['angle',-180,180,'開始角度'], ['gap',0,75,'間隔'], ['size',25,160,'リングの大きさ']]) {
      if (!Number.isFinite(s[key]) || s[key]<min || s[key]>max) {
        errors.push(label+'は'+min+'〜'+max+'で指定してください。');
      }
    }
    return project?errors.concat(pickup.validate(project)):errors;
  }

  // Only occupied slots participate. A new template shows four original sample
  // illustrations until the first clip is assigned. Never repeat a partial set.
  function sequence(project) {
    const slots = order.indices(project.spin,project.cards.length);
    const used = slots.filter(i=>project.cards[i].mediaType || project.cards[i].mediaPath);
    const indices = used.length ? used : slots;
    const repetitions = Math.max(Math.ceil(3/indices.length), Math.round(project.spin.density/indices.length));
    return {indices, count:indices.length*repetitions, demo:!used.length};
  }

  // Radius = 1. Every panel lies on a separate tangent plane. The perspective
  // camera is at Z = 1/k, looking at the origin, with screen Y pointing down.
  function bounds(r,h,k,angle) {
    const co=Math.cos(angle), si=Math.sin(angle);
    let left=0, top=Infinity, bottom=-Infinity;
    for (const y of [-h,h]) {
      const d=1+k*si*y;
      left=Math.max(left,r/Math.sqrt(d*d-(k*co*r)**2));
      for (const z of [-r,r]) {
        const v=(si*z+co*y)/(d-k*co*z);
        top=Math.min(top,v); bottom=Math.max(bottom,v);
      }
    }
    return {left,top,bottom};
  }
  function layout(p) {
    const s=p.spin, items=sequence(p);
    const w=Math.tan(Math.PI/items.count)*(1-s.gap/100), h=w/aspect;
    const radius=Math.hypot(1,w), k=.405/Math.hypot(radius,h);
    const tilt=s.tilt*TAU/360;
    // Fit the full orbit, including the top and bottom corners. Keep the same
    // focal length throughout a tilt so the gallery never pumps at the edges.
    const steps=s.motion==='fixed'?0:Math.ceil(Math.abs(s.tilt)/3);
    let f=Infinity;
    for (let i=0;i<=steps;i++) {
      const b=bounds(radius,h,k,steps ? tilt*i/steps : tilt);
      f=Math.min(f,p.width*.463/b.left,p.height*.88/(b.bottom-b.top));
    }
    f*=s.size/100;
    return {w,h,radius,k,tilt,f,items,width:2*w*f/(1-k),height:2*h*f/(1-k)};
  }

  // Pan is measured in pixels on the face of a *front-facing* panel. Keep
  // the crop fixed even if the new canvas fits the ring on a different axis.
  function resize(p,width,height) {
    const before=layout(p).width;
    p.width=width;p.height=height;
    const ratio=layout(p).width/before;
    for(const card of p.cards) {
      card.mediaX=Math.max(-2*width, Math.min(2*width,(card.mediaX || 0)*ratio));
      card.mediaY=Math.max(-2*height,Math.min(2*height,(card.mediaY || 0)*ratio));
    }
  }

  function pose(p,time,base) {
    const progress=Math.max(0,Math.min(time/pickup.start(p),1)), s=p.spin;
    const cycle=progress*TAU, pulse=s.motion==='pulse';
    const phase=s.angle*TAU/360+(s.direction==='right'?1:-1)*cycle*s.turns;
    return {
      phase,
      tilt:base.tilt*(s.motion==='fixed'?1:Math.cos(cycle)),
      // Uniform scaling keeps all 9:16 footage undistorted as the gaps grow.
      scale:pulse ? .69+.31*Math.cos(2*cycle) : 1
    };
  }
  function projectPoint(panel,u,v) {
    const m=panel.matrix, d=m[6]*u+m[7]*v+m[8];
    return {x:(m[0]*u+m[1]*v+m[2])/d,y:(m[3]*u+m[4]*v+m[5])/d};
  }
  function inverse(m) {
    const [a,b,c,d,e,f,g,h,i]=m;
    // Homogeneous coordinates cancel the determinant.
    return [e*i-f*h,c*h-b*i,b*f-c*e, f*g-d*i,a*i-c*g,c*d-a*f, d*h-e*g,b*g-a*h,a*e-b*d];
  }
  function scene(p,time,base=layout(p)) {
    const {w,h,k,radius,f,items}=base;
    const poseAtTime=pose(p,time,base), scale=poseAtTime.scale;
    const pick=pickup.transition(p,time,items);
    const phase=poseAtTime.phase+(pick?pick.turn:0), tilt=poseAtTime.tilt*(pick?1-pick.level:1);
    const co=Math.cos(tilt), si=Math.sin(tilt);
    const ext=bounds(radius,h,k,tilt);
    const cx=p.width/2, cy=p.height/2-(ext.bottom+ext.top)*f/2;
    const panels=[];
    for (let i=0;i<items.count;i++) {
      const chosen=pick && pick.index===i;
      const opacity=pick && !chosen?1-pick.fade:1;
      if (!opacity) continue;
      const theta=phase+(p.spin.direction==='right'?-1:1)*TAU*i/items.count;
      const ca=Math.cos(theta), sa=Math.sin(theta);
      const front=ca*co-k>0;
      // Show the video upright and readable even from inside the cylinder.
      const du=(front?1:-1)*w*scale, dv=h*scale;
      const a=k*co*sa*du, b=k*si*dv, c=1-k*co*ca;
      const matrix=[
        f*ca*du+cx*a, cx*b, f*sa+cx*c,
        -f*si*sa*du+cy*a, f*co*dv+cy*b, f*si*ca+cy*c,
        a,b,c
      ];
      // Once facing forward, animate the same plane to its presentation
      // position. Normalize homogeneous coordinates before interpolating.
      if (chosen && pick.lift>0) {
        const end=pickup.layout(p);
        const dest=[end.width/2,0,end.x,0,end.height/2,end.y,0,0,1];
        for(let j=0;j<9;j++)matrix[j]=matrix[j]/c*(1-pick.lift)+dest[j]*pick.lift;
      }
      const panel={matrix, opacity, inverse:inverse(matrix), front, depth:ca*co, slot:items.indices[i%items.indices.length],
        shade:front ? .86+.14*Math.max(0,ca) : .72+.08*Math.abs(ca)};
      panel.corners=[projectPoint(panel,-1,-1),projectPoint(panel,1,-1),
        projectPoint(panel,1,1),projectPoint(panel,-1,1)];
      panels.push(panel);
    }
    return panels.sort((a,b)=>a.depth-b.depth);
  }
  function localPoint(panel,x,y) {
    const m=panel.inverse, d=m[6]*x+m[7]*y+m[8];
    return {u:(m[0]*x+m[1]*y+m[2])/d,v:(m[3]*x+m[4]*y+m[5])/d};
  }
  function hitTest(p,time,point) {
    const panels=scene(p,time);
    for (let i=panels.length-1;i>=0;i--) {
      if (panels[i].opacity<.15) continue;
      const {u,v}=localPoint(panels[i],point.x,point.y);
      if (Math.abs(u)<=1 && Math.abs(v)<=1 &&
          Math.hypot(Math.max(0,Math.abs(u)-.91),Math.max(0,(Math.abs(v)-1)/aspect+.09))<=.09) {
        return panels[i].slot;
      }
    }
    return -1;
  }
  // Mapping from the panel's [0,1] UVs to source UVs. Apply adjustment in
  // front-facing pixels before projection, independently for each source.
  function crop(base,card,width,height) {
    const scale=Math.max(base.width/width,base.height/height)*(card.mediaScale || 100)/100;
    const w=width*scale,h=height*scale;
    return {x:(w-base.width-2*(card.mediaX || 0))/(2*w),y:(h-base.height-2*(card.mediaY || 0))/(2*h),
      width:base.width/w,height:base.height/h};
  }
  return {defaults,validate,sequence,layout,resize,pose,scene,projectPoint,localPoint,hitTest,crop,aspect,pickup};
}));
