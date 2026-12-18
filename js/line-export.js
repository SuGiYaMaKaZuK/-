'use strict';
const chart=require('./line-chart');
const held=require('./held-frames');

function framePlan(project) {
  return held.framePlan(project,time=>chart.staticState(project,time));
}

async function* frames(project,options,signal,plan,compact) {
  const canvas=options.createCanvas(project.width,project.height);
  try {
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const count=compact?plan.draw.length:plan.timeline.length;
    let previous,buffer;
    for (let n=0;n<count;n++) {
      if(signal.aborted)throw Object.assign(new Error('書き出しを中止しました。'),{code:'CANCELLED'});
      const index=plan.draw[compact?n:plan.timeline[n]];
      if (index!==previous) {
        ctx.clearRect(0,0,canvas.width,canvas.height);
        chart.draw(ctx,project,index/project.fps);
        const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
        buffer=Buffer.from(pixels.buffer,pixels.byteOffset,pixels.byteLength);
        previous=index;
      }
      yield buffer;
    }
  } finally {canvas.width=canvas.height=1;}
}
module.exports={framePlan,frames};
