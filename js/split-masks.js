'use strict';

// The trapezoid has two straight edges. Work out their intersections once
// per scanline and fill contiguous spans. FFmpeg used to interpret a separate
// expression for every output pixel and every channel of every border.
const fs=require('fs').promises;
const path=require('path');
const model=require('./model');

function rasterize(project, points) {
  const {width,height,x,y}=model.splitBounds(points);
  const settings=model.splitSettings(project);
  const start=points[0].x-x, end=points[1].x-x;
  const a=(points[3].x-points[0].x)/height, b=(points[2].x-points[1].x)/height;
  const mask=(a || b || start || end!==width)?Buffer.alloc(width*height):null;
  const border=settings.borderWidth>0?Buffer.alloc(width*height):null;
  const half=settings.borderWidth/2, leftNorm=Math.sqrt(1+a*a), rightNorm=Math.sqrt(1+b*b);
  if (mask || border) for(let row=0;row<height;row++) {
    const left=start+a*row, right=end+b*row, offset=width*row;
    const lo=Math.max(0,Math.ceil(left)), hi=Math.min(width,Math.ceil(right));
    if (lo>=hi) continue;
    if (mask) mask.fill(255,offset+lo,offset+hi);
    if (!border) continue;
    if ((y>0 && row<=half) || (y+height<project.height && height-row<=half)) {
      border.fill(255,offset+lo,offset+hi);
      continue;
    }
    // Keep the original inclusive distance check, including half-pixel ties.
    if (points[0].x>0) {
      for(let i=lo;i<hi && Math.abs(i-left)/leftNorm<=half;i++) border[offset+i]=255;
    }
    if (points[1].x<project.width) {
      for(let i=hi-1;i>=lo && Math.abs(i-right)/rightNorm<=half;i--) border[offset+i]=255;
    }
  }
  return {mask,border};
}

async function prepare(project,dir,signal) {
  const files=[];
  for (const [index,points] of model.splitPolygons(project).entries()) {
    const planes=rasterize(project,points), item={};
    for (const key of ['mask','border']) {
      if (!planes[key]) continue;
      item[key]=path.join(dir,key+index+'.gray');
      await fs.writeFile(item[key],planes[key],{signal});
    }
    files.push(item);
  }
  return files;
}
module.exports={prepare,rasterize};
