'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const model = require('../js/model');
const renderer = require('../js/render');

test('shared source probes keep each video seek distinct and expire at the end of the render', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-probe-'));
  const originalSpawn = cp.spawn;
  try {
    const ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg';
    const source = path.join(dir, 'sample.mp4');
    cp.execFileSync(ffmpegPath, ['-v','error','-f','lavfi','-i','color=blue:s=64x64:r=10:d=1','-threads','1',source]);
    const p = model.createProject('cards');
    Object.assign(p,{width:128,height:96,fps:10,duration:1,dropDuration:.1,flipDuration:.1,cardWidth:32,cardHeight:32});
    p.cards.forEach((card,i) => Object.assign(card,{mediaPath:source,mediaType:'video',mediaOffset:i === 2 ? .4 : 0,dropAt:0,flipAt:.2,x:25+i*35,y:48}));
    const args = {outputPath:path.join(dir,'result.mov'), ffmpegPath};
    const probes = [];
    cp.spawn = function(file, argv, options) {
      if (argv.includes('-progress') && argv.includes('null')) {
        probes.push(argv.includes('-ss') ? Number(argv[argv.indexOf('-ss')+1]) : 0);
      }
      return originalSpawn.call(this,file,argv,options);
    };
    await renderer.render(p,args);
    assert.deepEqual(probes,[0,.4]);
    probes.length=0;
    p.cards[2].mediaOffset=4;
    await assert.rejects(renderer.render(p,args), error => error.code==='MEDIA_OFFSET_OUT_OF_RANGE' && /カード3/.test(error.message));
    assert.deepEqual(probes,[0,4]);
    probes.length=0;
    fs.writeFileSync(source,'bad video');
    await assert.rejects(renderer.render(p,args), error => error.code==='MEDIA_DECODE_FAILED' && /カード1/.test(error.message));
    assert.deepEqual(probes,[0]);
  } finally {
    cp.spawn=originalSpawn;
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
