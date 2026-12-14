'use strict';

const fs = require('fs');
const path = require('path');
const {createHash} = require('crypto');
const {pipeline} = require('stream/promises');
const model = require('./model');

async function stamp(file) {
  try {
    const s = await fs.promises.stat(file, {bigint:true});
    if (!s.isFile() || !s.size || !s.ino || s.ctimeNs === undefined) return null;
    return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join('/');
  } catch (_) { return null; }
}

function fontStamp(project, options) {
  if (!model.studio.has(project.mode) && !['mystery','relic','pips','showcase','gallery'].includes(project.mode)) return '';
  if (options.fontsReady && !options.fontsReady()) return null;
  // Font family names alone do not identify the glyphs currently installed.
  // Sample the actual text renderer at output resolution with no external media.
  const canvas = options.createCanvas(project.width,project.height);
  try {
    const ctx = canvas.getContext('2d',{willReadFrequently:true});
    const hash = createHash('sha256');
    function sample() { hash.update(ctx.getImageData(0,0,canvas.width,canvas.height).data); }
    if (model.studio.has(project.mode)) {
      // Also cover glyphs that are not displayed on the preview frame.
      const scene=require('./studio-scenes');
      scene.draw(ctx,project,model.studio.sampleTime(project),[],options.createCanvas);
      sample();
      const s=project[project.mode];
      const text=Object.values(s).filter(a=>typeof a==='string').join('')+'0123456789:.,';
      const glyphs=Array.from(new Set(Array.from(text))).join('');
      ctx.font='700 38px '+require('./fonts').textFamily(s.font,glyphs,'Arial,sans-serif');
      ctx.fillStyle='#ffffff';ctx.textAlign='left';ctx.textBaseline='top';
      for (let i=0;i<glyphs.length;i+=24) {
        ctx.clearRect(0,0,project.width,project.height);
        ctx.fillText(glyphs.slice(i,i+24),0,0,Math.min(project.width,1050));
        hash.update(ctx.getImageData(0,0,Math.min(project.width,1050),52).data);
      }
    } else if (project.mode==='mystery') {
      const scene=require('./mystery');
      scene.draw(ctx,project,2,[]); sample();
      ctx.clearRect(0,0,canvas.width,canvas.height);
      scene.draw(ctx,project,project.mystery.revealAt+2,[]);
    } else if (project.mode==='relic') {
      require('./mystery').drawRelic(ctx,project,1.5,null);
    } else if (project.mode==='gallery') {
      require('./gallery').draw(ctx,project,project.duration*.50,[]);
    } else if (project.mode==='showcase') {
      require('./showcase').draw(ctx,project,project.duration*.5,null);
    } else {
      require('./pips').draw(ctx,project,0);
    }
    sample();
    return hash.digest('hex');
  } finally { canvas.width=1; canvas.height=1; }
}

async function signature(project, options) {
  try {
    const files = new Set(model.activeCards(project).map(c=>c.mediaPath).filter(Boolean));
    if (!path.isAbsolute(options.ffmpegPath || '')) return null;
    files.add(options.ffmpegPath);
    const stamps=await Promise.all(Array.from(files,stamp));
    if (stamps.includes(null)) return null;
    const fonts=fontStamp(project,options);
    return fonts===null ? null : JSON.stringify([project,options.ffmpegPath,stamps,fonts]);
  } catch (_) { return null; } // Metadata is optional; a normal export still works.
}

function checkAbort(signal) {
  if (signal && signal.aborted) throw Object.assign(new Error('書き出しを中止しました。'),{code:'CANCELLED'});
}

async function reuse(previous, project, options) {
  if (await stamp(previous.file)!==previous.stamp) return false;
  checkAbort(options.signal);
  if (path.resolve(previous.file)===path.resolve(options.outputPath)) return true;
  const staging=await fs.promises.mkdtemp(path.join(path.dirname(options.outputPath),'.card-reveal-'));
  try {
    const copy=path.join(staging,'copy.mov');
    try {
      if (options.onProgress) options.onProgress({phase:'copy',progress:0});
      checkAbort(options.signal);
      await pipeline(fs.createReadStream(previous.file),fs.createWriteStream(copy,{flags:'wx'}),{signal:options.signal});
    } catch (error) {
      checkAbort(options.signal);
      if (await stamp(previous.file)!==previous.stamp) return false;
      throw error;
    }
    if (await stamp(previous.file)!==previous.stamp || await signature(project,options)!==previous.key) return false;
    checkAbort(options.signal);
    await fs.promises.rename(copy,options.outputPath);
    return true;
  } finally { await fs.promises.rm(staging,{recursive:true,force:true}); }
}

// One completed file per open panel. Keep only its identity in memory; no permanent cache.
module.exports = function createExportSession(render) {
  let previous=null;
  return async function exportMovie(project, options) {
    const key=await signature(project,options);
    checkAbort(options.signal);
    if (!options.forceRender && key && previous && key===previous.key && await reuse(previous,project,options)) {
      if(previous.file!==options.outputPath){
        const outputStamp=await stamp(options.outputPath);
        previous=outputStamp ? {key,file:options.outputPath,stamp:outputStamp} : null;
      }
      if (options.onProgress) options.onProgress(1);
      return {outputPath:options.outputPath,reused:true};
    }
    const result=await render(project,options);
    const outputStamp=await stamp(options.outputPath);
    previous=key && outputStamp && key===await signature(project,options)
      ? {key,file:options.outputPath,stamp:outputStamp} : null;
    return result;
  };
};
