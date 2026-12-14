// Optional FHD benchmark. Run without other render jobs. Compare against full
// encoding of the same frames, then decode all four results to check pixels.
'use strict';
const path=require('node:path'),os=require('node:os'),fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {createCanvas}=require('@napi-rs/canvas');
const {performance}=require('node:perf_hooks');
const root=path.resolve(process.argv[2]||path.join(__dirname,'..'));
const Model=require(path.join(root,'js/model')),Scenes=require(path.join(root,'js/studio-scenes'));
const {render}=require(path.join(root,'js/render')),held=require(path.join(root,'js/held-frames'));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nolab-speed-'));
const p=Model.createProject('captions');
Object.assign(p,{width:1920,height:1080,fps:30,duration:6});
(async()=>{
  const plan=held.framePlan(p,t=>Scenes.stillState(p,t));
  const runs=[];
  // Alternate the order to reduce startup and warm-cache bias.
  for(const disableHeldFrames of [true,false,false,true]){
    const outputPath=path.join(dir,runs.length+'.mov');
    const start=performance.now();
    await render(p,{outputPath,createCanvas,disableHeldFrames});
    const ms=performance.now()-start;
    runs.push({outputPath,ms});
    console.log(disableHeldFrames?'full':'hold',ms.toFixed(1)+'ms',fs.statSync(outputPath).size,'bytes');
  }
  console.log('planned encodes',plan.draw.length,'timeline',plan.timeline.length,
    'ratio',((runs[0].ms+runs[3].ms)/(runs[1].ms+runs[2].ms)).toFixed(2));
  let reference;
  for(const {outputPath} of runs){
    const hashes=execFileSync('ffmpeg',['-v','error','-threads','2','-i',outputPath,'-map','0:v','-f','framemd5','-'])
      .toString().split('\n').filter(l=>l && l[0]!=='#');
    if(hashes.length!==plan.timeline.length)throw new Error('wrong frame count '+hashes.length);
    if(reference && hashes.some((value,idx)=>reference[idx]!==value))throw new Error('frame or time mismatch');
    reference=hashes;
  }
  console.log('All decoded frames and timestamps matched.');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>fs.rmSync(dir,{recursive:true,force:true}));
