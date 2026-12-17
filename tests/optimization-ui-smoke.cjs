'use strict';
// The only substituted service is the Premiere native export dialog.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const path=require('node:path'),os=require('node:os'),fs=require('node:fs/promises');
const {execFileSync}=require('node:child_process');
const root=path.resolve(process.argv[2]||path.join(__dirname,'..'));
const measure=process.argv.includes('--measure');
(async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'ring-preview-'));
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',
    args:['--no-sandbox','--enable-unsafe-swiftshader']});
  try {
    const base='http://localhost:8548',errors=[],clip=path.join(dir,'color.mp4');
    const video='color=red:s=180x320:r=24:d=2,drawbox=w=iw:h=ih:color=lime:t=fill:enable=gte(t\\,1)';
    execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i',video,'-c:v','libx264','-threads','1','-pix_fmt','yuv420p','-movflags','+faststart',clip]);
    const movie=await fs.readFile(clip);
    const page=await browser.newPage({viewport:{width:320,height:360}});
    const ui=s=>page.locator(s);
    page.setDefaultTimeout(20000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route(base+'/**',r=>{
      const name=new URL(r.request().url()).pathname;
      if(name!=='/video.mp4')return r.fulfill({path:path.join(root,name)});
      const from=Number(((r.request().headers().range||'').match(/bytes=(\d+)/)||[])[1]||0);
      return r.fulfill({status:206,contentType:'video/mp4',headers:{'Accept-Ranges':'bytes',
        'Content-Range':'bytes '+from+'-'+(movie.length-1)+'/'+movie.length},body:movie.subarray(from)});
    });
    await page.goto(base+'/index.html');
    const result=await page.evaluate(async base=>{
      const video=document.createElement('video');video.muted=true;video.preload='auto';
      await new Promise((resolve,reject)=>{
        if (CardMediaThumbs.firstVideoFrame) CardMediaThumbs.firstVideoFrame(video,resolve);
        else video.onloadeddata=()=>requestAnimationFrame(resolve);
        video.onerror=()=>reject(Error('fixture'));video.src=base+'/video.mp4';
      });
      const p=CardModel.createProject('spin');Object.assign(p,{width:320,height:180});
      p.cards[0].mediaType='video';p.cards[0].mediaPath='video.mp4';
      const factory=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;};
      const canvas=factory(320,180),ctx=canvas.getContext('2d',{willReadFrequently:true});
      const gpu=!!factory(1,1).getContext('webgl2');
      const errors=[],rows=[];
      for(const software of gpu?[true,false]:[true]){
        let uploads=0;
        const proto=software?CanvasRenderingContext2D.prototype:WebGL2RenderingContext.prototype;
        const key=software?'drawImage':'texImage2D',original=proto[key];
        proto[key]=function(...args){
          if (args.includes(video))uploads++;
          return original.apply(this,args);
        };
        const r=CardSpinRender.create(factory,{software,onFallback:e=>errors.push(e.message)});
        const pixel=()=>Array.from(ctx.getImageData(160,90,1,1).data);
        const seek=n=>new Promise(resolve=>{video.onseeked=()=>requestAnimationFrame(resolve);video.currentTime=n;});
        try {
          if(video.currentTime!==0)await seek(0);
          for(let i=0;i<20;i++){
            p.spin.angle=i%5;
            r.draw(ctx,p,0,[video]);
          }
          p.spin.angle=0;
          const red=pixel(),paused=uploads;
          await seek(1.25);r.draw(ctx,p,0,[video]);
          const sample={software,red,green:pixel(),paused,afterSeek:uploads,time:video.currentTime};
          // Make sure a still cached by a drag never sticks when playback resumes.
          await seek(.65);await video.play();
          r.draw(ctx,p,0,[video]);
          sample.start=pixel();
          await new Promise((resolve,reject)=>{
            const deadline=performance.now()+5000;
            function update() {
              r.draw(ctx,p,0,[video]);
              if (video.currentTime>=1.2) return resolve();
              if (performance.now()>deadline) return reject(Error('Playback did not advance'));
              requestAnimationFrame(update);
            }
            requestAnimationFrame(update);
          });
          sample.playing=pixel();video.pause();
          rows.push(sample);
        } finally {proto[key]=original;r.dispose();}
      }
      return {rows,errors};
    },base);
    assert.deepEqual(result.errors,[]);
    for(const r of result.rows){
      assert.ok(r.red[0]>210 && r.red[1]<35 && r.green[1]>210 && r.green[0]<35,JSON.stringify(r));
      assert.ok(r.start[0]>210 && r.playing[1]>210 && r.playing[0]<35,JSON.stringify(r));
      if(!measure){assert.equal(r.paused,1);assert.equal(r.afterSeek,2);}
    }
    console.log(JSON.stringify(result));
    if (measure)return;
    await page.evaluate(()=>{
      Object.assign(CardBridge,{hasHost:true,render:async(p,onProgress)=>{
        window.prog=onProgress;
        return new Promise(resolve=>{window.complete=()=>resolve(null);});
      }});
    });
    await ui('#empty-open-templates').click();await ui('#template-spin').click();
    await ui('#render').evaluate(el=>el.disabled=false);await ui('#render').click();
    await page.waitForFunction(()=>!!window.prog);
    for (const [step,label] of [
      [{phase:'media',current:12,total:12},'確認 12/12'],[{phase:'prepare'},'準備中'],
      [{phase:'copy'},'コピー中'],[.637,'63%'],[1,'読込中']
    ]){
      await page.evaluate(value=>window.prog(value),step);
      assert.equal(await ui('#compact-render-label').textContent(),label);
      for(const selector of ['.editor-header','.editor-actions','#render']){
        assert.ok(await ui(selector).evaluate(e=>e.scrollWidth<=e.clientWidth+1),label+' '+selector);
      }
    }
    await page.evaluate(()=>window.complete());
    await page.waitForFunction(()=>!CardPanel.isBusy());
    assert.equal(await ui('#compact-render-label').textContent(),'書き出し');
    await page.evaluate(base=>{
      const p=CardModel.createProject('spin');
      Object.assign(p,{width:320,height:180,duration:2});p.spin.turns=0;
      Object.assign(p.cards[0],{mediaType:'video',mediaPath:base+'/video.mp4'});
      CardPanel.setProject(p);
      const scrub=document.querySelector('#scrub');
      window.seekVideo=t=>{scrub.value=t;scrub.dispatchEvent(new Event('input'));};
      window.centerPixel=selector=>{
        const c=document.querySelector(selector);
        return c && c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data;
      };
      seekVideo(0);
    },base);
    await page.waitForFunction(()=>!CardPanel.isMediaPending() && centerPixel('[data-thumb] canvas')?.[0]>210 && centerPixel('#preview')[0]>210);
    for(const time of [1.25,.25,1.5,.1]){
      await page.evaluate(t=>seekVideo(t),time);
      await page.waitForFunction(t=>centerPixel('#preview')[t>=1?1:0]>210,time);
    }
    assert.deepEqual(errors,[]);
    console.log('Paused frame uploads, seeking, playback, progress phases and layout at 320 px passed.');
  }finally{await browser.close();await fs.rm(dir,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
