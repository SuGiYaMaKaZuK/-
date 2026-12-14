'use strict';
const scene = require('./gallery');
const canvasFrames = require('./canvas-export');

module.exports = function galleryFrames(project, sources, options, signal, plan, compact) {
  const layouts=[],art=scene.artSize(project);
  let background;
  if (project.backgroundMode==='solid') {
    background=options.createCanvas(project.width,project.height);
    scene.drawGrid(background.getContext('2d'),project);
  }
  return canvasFrames(project,sources,options,signal,plan,compact,{
    opaque:!!background,
    start:scene.start,
    sourceScale(p,source,i){
      return Math.min(1,Math.min(art.width/source.width,art.height/source.height)*p.cards[i].mediaScale/100);
    },
    draw(ctx,p,time,images){scene.draw(ctx,p,time,images,background,layouts);}
  });
};
