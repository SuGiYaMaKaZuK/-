'use strict';
// Integration check for the optional local Canvas implementation used in render smoke tests.
const assert=require('node:assert/strict'), fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const {createCanvas}=require('@napi-rs/canvas');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
const createSession=require(path.join(root,'js/recent-export')), model=require(path.join(root,'js/model'));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'card-session-font-'));
(async()=>{
  const opts={ffmpegPath:process.execPath,outputPath:path.join(dir,'result.mov'),createCanvas};
  async function render(){fs.writeFileSync(opts.outputPath,'completed');return {outputPath:opts.outputPath};}
  for(const mode of ['pips','mystery','showcase','gallery','impact','time','score']){
    const p=model.createProject(mode),session=createSession(render);
    if (mode==='score') p.score.font='sans-serif';
    if (mode==='time') p.time.upper='集合時間';
    Object.assign(p,{width:320,height:180});
    assert.ok(!(await session(p,opts)).reused);
    assert.ok((await session(p,opts)).reused,mode+' unchanged glyphs');
    // Simulate a font resolving to different glyph metrics under the same family name.
    function changedCanvas(w,h){
      const canvas=createCanvas(w,h),ctx=canvas.getContext('2d'),original=ctx.fillText;
      ctx.fillText=function(value,...args){return original.call(this,'X'+value,...args);};
      return canvas;
    }
    assert.ok(!(await session(p,{...opts,createCanvas:changedCanvas})).reused,mode+' changed glyphs');
    assert.ok(!(await session(p,{...opts,fontsReady:()=>false})).reused,mode+' font load in progress');
  }
  console.log('All seven tested text templates invalidate reuse when glyphs change or fonts are loading.');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>fs.rmSync(dir,{recursive:true,force:true}));
