'use strict';
// Offline check of the importer -> cache -> real renderer. The external service
// is represented by a short H.264 file made locally, never a YouTube request.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process'),{createCanvas}=require('@napi-rs/canvas');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
const load=name=>require(path.join(root,'js',name));
const {importClip}=load('youtube-import'),model=load('model'),batch=load('media-batch');
const ff=(...args)=>execFileSync('ffmpeg',['-nostdin','-loglevel','error',...args]);
(async()=>{
  const base=await fs.mkdtemp(path.join(os.tmpdir(),'NOLAB 動画 '));
  try {
    let prepared=0,downloaded=0;
    const options={base,signal:new AbortController().signal,ffmpeg:'ffmpeg',
      prepare:async()=>{prepared++;return {};},
      download:async (clip,tmp)=>{
        downloaded++;
        assert.equal(clip.url,'https://www.youtube.com/watch?v=AbC_Def-gHi');
        assert.equal(clip.start,90);
        ff('-f','lavfi','-i','color=lime:s=180x320:r=10:d='+clip.length,'-c:v','libx264','-threads','1',
          '-pix_fmt','yuv420p','-movflags','+faststart',path.join(tmp,'clip.mp4'));
        return 'テスト動画\n縦';
      }};
    const request={link:'https://youtu.be/AbC_Def-gHi?t=1m30s&si=discard',length:1};
    const record=await importClip(request,options);
    assert.equal(record.name,'テスト動画 縦 · 90秒');assert.equal(record.reused,false);
    const repeated=await importClip({link:'https://youtube.com/shorts/AbC_Def-gHi',start:90,length:1},options);
    assert.deepEqual(repeated,{...record,reused:true});assert.equal(prepared,1);assert.equal(downloaded,1);
    const sidecar=await fs.readFile(record.path+'.json','utf8');
    assert.ok(!sidecar.includes('youtu') && !sidecar.includes('discard'));
    const project=model.createProject('spin');
    Object.assign(project,{width:480,height:270,duration:1.2,fps:10,backgroundMode:'transparent'});
    batch.assign(project.cards[0],{...record,type:'video',resetOffset:true});
    const outputPath=path.join(base,'リング.mov');
    await load('render').render(project,{outputPath,createCanvas,softwareSpin:true});
    const streams=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',outputPath])).streams;
    assert.equal(streams.length,1);const [v]=streams;
    assert.equal(v.codec_name,'prores');assert.match(v.pix_fmt,/^yuva444p/);assert.equal(Number(v.nb_frames),12);
    const pixels=ff('-i',outputPath,'-vf','crop=2:2:240:135','-frames:v','1','-pix_fmt','rgba','-f','rawvideo','-');
    assert.ok(pixels[0]<35 && pixels[1]>220 && pixels[2]<35 && pixels[3]>245,'imported clip in center of ring');
    const changed=await fs.readFile(record.path);changed[changed.length-1]^=1;await fs.writeFile(record.path,changed);
    await assert.rejects(importClip(request,options),/変更/);assert.equal(downloaded,1);
    assert.deepEqual(await fs.readFile(record.path),changed);
    await assert.rejects(importClip({...request,length:2},{...options,download:async(clip,tmp)=>{
      await fs.writeFile(path.join(tmp,'clip.mp4'),Buffer.alloc(1024));return 'invalid';
    }}));
    assert.deepEqual((await fs.readdir(path.dirname(record.path))).sort(),[path.basename(record.path),path.basename(record.path)+'.json']);
    console.log('Offline H.264 import, normalized cache, tamper detection, invalid media cleanup and 12 ProRes 4444 frames passed.');
  } finally { await fs.rm(base,{recursive:true,force:true}); }
})().catch(error=>{console.error(error);process.exitCode=1;});
