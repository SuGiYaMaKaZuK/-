(function (root, factory) {
  'use strict';
  const api=factory();
  if (typeof module==='object' && module.exports) module.exports=api;
  root.CardSpinArt=api;
}(typeof window==='undefined'?this:window, function () {
  'use strict';

  // Original, self-contained scenic posters. These are only used for the
  // unfilled template and its library thumbnail. No network or font access.
  const colors=[
    ['#10427c','#279aba','#ffdaa4','#fff1ad','#458494','#1d5869','#08364d','#052333'],
    ['#bc3752','#ff815f','#ffd48f','#fff8cb','#dc6756','#95334c','#492649','#211733'],
    ['#170f43','#563b96','#ef8ca2','#f8d4bb','#925ba2','#58337e','#312556','#130e32'],
    ['#14796a','#70c7a8','#fff4bb','#ffefd7','#78ae91','#277774','#0b5c55','#052e38']
  ];
  function draw(canvas,index,phase=0) {
    const ctx=canvas.getContext('2d'), i=index%4, c=colors[i];
    let seed=293+i*731, wave=phase*2*Math.PI;
    function rand(){ seed=seed*16807%2147483647; return seed/2147483647; }
    function gradient(y0,y1,a,b,d) {
      const g=ctx.createLinearGradient(0,y0,0,y1);
      g.addColorStop(0,a);if(d)g.addColorStop(.55,b);g.addColorStop(1,d || b);return g;
    }
    function disk(x,y,r,fill) {
      ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fillStyle=fill;ctx.fill();
    }
    function polygon(points,fill) {
      ctx.beginPath();ctx.moveTo(...points[0]);
      for(let j=1;j<points.length;j++)ctx.lineTo(...points[j]);
      ctx.closePath();ctx.fillStyle=fill;ctx.fill();
    }
    ctx.save();ctx.scale(canvas.width/360,canvas.height/640);
    ctx.fillStyle=gradient(0,365,c[0],c[1],c[2]);ctx.fillRect(0,0,360,640);
    const sunX=[122,208,210,140][i]+16*Math.sin(wave);
    const sunY=[181,209,159,209][i]+22*Math.cos(wave);
    if (i===2) {
      for (let n=0;n<110;n++) {
        ctx.globalAlpha=.65+.3*Math.sin(wave*2+n);
        disk(rand()*360,rand()*288,rand()*1.6,c[3]);
      }
    }
    ctx.globalAlpha=.12;disk(sunX,sunY,106,c[3]);disk(sunX,sunY,87,c[3]);
    ctx.globalAlpha=1;disk(sunX,sunY,74,c[3]);
    if (i===2) {
      ctx.save();ctx.translate(sunX,sunY);ctx.rotate(-.43+.13*Math.sin(wave));
      ctx.lineWidth=9;ctx.strokeStyle=c[3];ctx.beginPath();
      ctx.ellipse(0,0,116,23,0,-.55,Math.PI+.47);ctx.stroke();ctx.restore();
    } else {
      for (let n=0;n<12;n++) {
        const x=rand()*432-120+46*Math.cos(wave+n),y=rand()*190+90;
        ctx.globalAlpha=.28;
        polygon([[x,y],[x+rand()*75,y-5],[x+110+rand()*90,y],[x+60,y+3]],c[3]);
      }
      ctx.globalAlpha=1;
    }
    for (let n=0;n<3;n++) {
      const line=[[0,390]],ridge=235+55*n;
      for (let x=0;x<=360;x+=5) {
        const y=ridge+35*Math.sin(x/78+i+n*2.4)+21*Math.sin(x/36+i+n)+7*rand();
        line.push([x,y]);
      }
      line.push([360,390]);
      polygon(line,c[4+n]);
    }
    if (i===0 || i===3) {
      const x=i===0?242:101;
      polygon([[x-182,337],[x-81,234],[x-62,225],[x,146],[x+54,219],[x+168,337]],c[5]);
      polygon([[x,146],[x+54,219],[x+168,337],[x+37,310],[x-6,252]],c[6]);
      polygon([[x-81,234],[x-62,225],[x,146],[x+54,219],[x+9,190],[x+19,218],[x-13,194],[x-37,234],[x-33,212]],c[3]);
    }
    const shore=376;
    ctx.fillStyle=gradient(shore,640,c[1],c[5],c[7]);ctx.fillRect(0,shore,360,270);
    for (let n=0;n<172;n++) {
      const y=rand()*197, span=12+y*.34, x=sunX+(rand()-.5)*span+Math.sin(n+wave*3)*8;
      ctx.fillStyle=rand()>.33?c[3]:c[1];ctx.globalAlpha=.6*(1-y/206);
      ctx.fillRect(x-16,shore+y,rand()*48+1,rand()*2+1);
    }
    ctx.globalAlpha=1;
    polygon([[0,340],[146,402],[0,418]],c[6]);polygon([[360,322],[196,385],[360,402]],c[6]);
    if (i!==2) {
      for (let n=0;n<4;n++) {
        const x=94+28*n+46*Math.sin(wave), y=103+12*Math.sin(wave*2+n)-n*8, flap=7*Math.cos(n+wave*6);
        polygon([[x-11,y-flap],[x,y+1],[x+11,y-flap],[x,y+4]],c[7]);
      }
    }
    if (i===1) {
      ctx.save();ctx.translate(180+48*Math.sin(wave),435+5*Math.sin(4*wave));ctx.rotate(.04*Math.cos(4*wave));
      polygon([[-41,-1],[36,-1],[24,12],[-28,12]],c[7]);
      polygon([[-26,-7],[1,-94],[1,-7]],c[3]);
      polygon([[6,-71],[30,-7],[6,-7]],c[2]);
      ctx.restore();
    }
    if (i===3) {
      ctx.save();ctx.translate(251+45*Math.sin(wave),163+53*Math.cos(wave));
      polygon([[-12,38],[-8,57],[8,57],[12,38]],c[7]);
      for (const [radius,fill] of [[41,'#c64542'],[29,'#ffe3ac'],[12,'#ef7546']]) {
        ctx.beginPath();ctx.moveTo(0,-40);
        ctx.bezierCurveTo(radius*1.36,-40,radius*1.27,7,radius*.31,41);
        ctx.lineTo(-radius*.31,41);
        ctx.bezierCurveTo(-radius*1.27,7,-radius*1.36,-40,0,-40);
        ctx.fillStyle=fill;ctx.fill();
      }
      ctx.fillStyle=c[7];ctx.fillRect(-8,54,16,10);ctx.restore();
    }
    for (let j=0;j<2;j++) {
      ctx.save();if ((i+j)%2) {ctx.translate(360,0);ctx.scale(-1,1);}
      for (let n=0;n<18;n++) {
        const x=rand()*235, base=500+x*.57+45*rand(), h=(.38+rand())*(j?1.5:1)*(1.1-x/300);
        for(let t=0;t<4;t++){
          const y=base-(114-23*t)*h, w=(13+t*6)*h;
          polygon([[x,y],[x-w,y+50*h],[x+w,y+50*h]],c[6+j]);
        }
      }
      polygon([[0,465],[120,531],[360,636],[360,640],[0,640]],c[6+j]);ctx.restore();
    }
    ctx.restore();
    return canvas;
  }
  return {draw};
}));
