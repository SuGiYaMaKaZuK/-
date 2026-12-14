'use strict';
// Exercise the delivered archive and the real batch path. Add --full for each
// template's exact duration, resolution, frame rate and original example media.
const path=require('node:path'),fs=require('node:fs/promises'),os=require('node:os');
const assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const {createCanvas,loadImage}=require('@napi-rs/canvas');
const root=path.resolve(process.argv.slice(2).find(x=>x!=='--full') || path.join(__dirname,'..'));
const js=name=>require(path.join(root,'js',name));
const Model=js('model'),Lib=js('library'),queue=js('movie-queue');
const share=js('transfer')(Lib,Model,js('media-groups'),f=>f.endsWith('.png')?'image':'');
const writeMovie=js('recent-export')(js('render').render);
(async()=>{
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'実況 素材 100%-'));
  const state=Lib.create(),sample=path.join(root,'実況サンプル.nolab');
  try{
    Lib.savePreset(state,{name:'保存済み',groupId:'main',project:Model.createProject('cards')});
    const before=JSON.stringify(state.presets[0]);
    const result=await share.unpack(sample,temp,fn=>fn(state));
    assert.equal(result.files,3);assert.equal(result.presets,10);assert.equal(result.groups,1);
    assert.equal(JSON.stringify(state.presets[0]),before);
    const jobs=state.presets.filter(x=>x.groupId===state.activeGroupId);
    assert.deepEqual(jobs.map(j=>j.project.mode),Model.studio.modes);
    const sheet=createCanvas(640,5*180),c=sheet.getContext('2d');
    for(const [i,job] of jobs.entries()){
      const preview=await loadImage(Buffer.from(job.thumbnail.split(',')[1],'base64'));
      c.drawImage(preview,(i%2)*320,Math.floor(i/2)*180);
      for(const card of Model.activeCards(job.project))if(card.mediaPath){
        assert.ok(card.mediaPath.startsWith(temp));
        assert.ok((await fs.stat(card.mediaPath)).size>0);
      }
      if(!process.argv.includes('--full')){
        const portrait=job.project.mode==='shorts';
        Object.assign(job.project,{fps:12,width:portrait?180:320,height:portrait?320:180});
      }
      assert.deepEqual(Model.validate(job.project),[]);
    }
    if(process.env.STUDIO_SHOTS)await fs.writeFile(path.join(process.env.STUDIO_SHOTS,'kit.png'),sheet.toBuffer('image/png'));
    const options={createCanvas,ffmpegPath:process.env.FFMPEG_PATH || '/usr/bin/ffmpeg'};
    const outputs=await queue.run(jobs,temp,async(project,outputPath,onProgress)=>{
      await writeMovie(project,{...options,outputPath,onProgress});
      return {outputPath};
    },{onUpdate:event=>{
      if(event.state!=='processing')console.log(jobs[event.index].name,event.state,event.error || '');
    }});
    assert.equal(outputs.results.length,10);
    for(const row of outputs.results){
      assert.equal(row.state,'done',row.error);
      const p=jobs[row.index].project;
      const [s]=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=nb_frames,width,height,codec_name,pix_fmt,r_frame_rate','-of','json',row.outputPath])).streams;
      assert.equal(+s.nb_frames,Math.ceil(p.fps*p.duration-1e-8));assert.equal(s.r_frame_rate,p.fps+'/1');
      assert.equal(s.width,p.width);assert.equal(s.height,p.height);
      assert.match(s.pix_fmt,/yuva444/);assert.equal(s.codec_name,'prores');
    }
    const copy=path.join(temp,'複製.mov');
    const repeat=await writeMovie(jobs[jobs.length-1].project,{...options,outputPath:copy});
    assert.ok(repeat.reused,'identical last movie should be reused');
    assert.deepEqual(await fs.readFile(copy),await fs.readFile(outputs.results.at(-1).outputPath));
    console.log('Verified sample pack, 10 queued ProRes exports and byte-exact repeat on',process.version);
  }finally{await fs.rm(temp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
