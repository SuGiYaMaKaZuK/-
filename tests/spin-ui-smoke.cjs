'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path'),os=require('node:os'),fs=require('node:fs/promises');
const {execFileSync}=require('node:child_process');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
(async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'spin-ui-'));
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',args:['--no-sandbox','--enable-unsafe-swiftshader']});
  try {
    const base='http://localhost:8297',errors=[];
    const files=['縦動画.mp4','写真.png','風景.png','空.png','海.png'].map((name,i)=>({
      name,type:i?'image':'video',path:path.join(dir,name),url:base+'/assets/'+i+(i?'.png':'.mp4')
    }));
    execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','testsrc2=s=180x320:d=1.7:r=30','-pix_fmt','yuv420p','-movflags','+faststart',files[0].path]);
    for(const [i,name] of ['boss','portal','treasure','quest'].entries())await fs.copyFile(path.join(root,'examples/media/'+name+'.png'),files[i+1].path);
    const page=await browser.newPage({viewport:{width:320,height:360}}),ui=s=>page.locator(s);
    page.setDefaultTimeout(12000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.route(base+'/**',route=>route.fulfill({path:path.join(root,new URL(route.request().url()).pathname)}));
    await page.route(base+'/assets/**',route=>route.fulfill({path:files.find(f=>f.url===route.request().url()).path}));
    async function load(){
      await page.goto(base+'/index.html');
      await page.evaluate(files=>{
        Object.defineProperty(File.prototype,'path',{get(){return files.find(f=>f.name===this.name)?.path;}});
        Object.assign(CardBridge,{hasHost:true,mediaURL:p=>files.find(f=>f.path===p)?.url || p,
          droppedMedia:p=>files.find(f=>f.path===p),pickMedia:async ()=>files[1]});
        window.spinErrors=[];
        const create=CardSpinRender.create;
        CardSpinRender.create=(make,options)=>create(make,{...options,onFallback:e=>spinErrors.push(e.message)});
      },files);
    }
    const cdp=await page.context().newCDPSession(page);
    async function drop(el,chosen) {
      await el.scrollIntoViewIfNeeded();
      const {x,y,width,height}=await el.boundingBox();
      for(const type of ['dragEnter','dragOver','drop']) {
        await cdp.send('Input.dispatchDragEvent',{type,x:x+width/2,y:y+height/2,data:{items:[],files:chosen.map(f=>f.path),dragOperationsMask:1}});
      }
    }
    const project=()=>page.evaluate(()=>CardPanel.getProject());
    const loaded=()=>page.waitForFunction(()=>!CardPanel.isMediaPending());
    const edit=async (id,value)=>{await ui('#spin-'+id).fill(String(value));await ui('#spin-'+id).blur();};
    await load();
    await ui('#empty-open-templates').click();
    assert.equal(await ui('#channel-template-count').textContent(),'14');
    await ui('#template-spin').click();await ui('#spin-add').waitFor();
    assert.equal(await ui('#editor-title').innerText(),'縦動画リング');
    const alpha=ui('#spin-transparent'),background=ui('#background-mode');
    const corner=()=>ui('#preview').evaluate(c=>Array.from(c.getContext('2d').getImageData(0,0,1,1).data));
    assert.ok(await alpha.isVisible() && await alpha.isChecked());
    assert.ok(await ui('.editor-history').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    assert.equal(await background.inputValue(),'transparent');
    assert.equal((await corner())[3],0);
    await alpha.uncheck();
    assert.equal((await project()).backgroundMode,'solid');
    assert.equal(await background.inputValue(),'solid');
    assert.deepEqual(await corner(),[172,95,52,255]);
    await ui('#undo-edit').click();assert.ok(await alpha.isChecked());assert.equal((await corner())[3],0);
    await ui('#redo-edit').click();assert.equal(await alpha.isChecked(),false);
    await ui('#tab-settings').click();
    const size=ui('#output-preset');
    assert.equal(await size.inputValue(),'landscape');
    await size.selectOption('portrait4k');
    assert.ok(await ui('.output-options').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    assert.deepEqual([(await project()).width,(await project()).height],[2160,3840]);
    assert.equal(await ui('[data-setting=height]').getAttribute('max'),'3840');
    assert.equal(await ui('[data-setting=width]').getAttribute('max'),'2160');
    await size.selectOption('landscape');
    await ui('[data-setting=backgroundColor]').fill('#214a8c');
    assert.equal((await project()).backgroundColor,'#214a8c');
    await ui('#tab-preview').click();await alpha.check();assert.equal((await corner())[3],0);
    await alpha.uncheck();assert.deepEqual(await corner(),[33,74,140,255]);
    await drop(ui('#preview'),[files[0]]);await loaded();
    assert.equal((await project()).cards[0].mediaPath,files[0].path);
    assert.match(await ui('#spin-summary').textContent(),/1点 × 20セット/);
    await ui('#spin-add').click();await loaded();
    assert.equal((await project()).cards[1].mediaPath,files[1].path);
    await ui('#play').click();await page.waitForFunction(()=>CardPanel.getTime()>.12);await ui('#play').click();
    const rect=await ui('#preview').boundingBox();
    await page.mouse.move(rect.x+.5*rect.width,rect.y+.7*rect.height);await page.mouse.down();
    await page.mouse.move(rect.x+.7*rect.width,rect.y+.7*rect.height,{steps:3});await page.mouse.up();
    assert.ok(Math.abs((await project()).spin.angle-30)<2);
    await ui('#undo-edit').click();await loaded();assert.equal((await project()).spin.angle,0);
    await ui('#redo-edit').click();await loaded();assert.ok((await project()).spin.angle>0);
    await ui('#tab-media').click();await drop(ui('[data-thumb]').nth(2),[files[2]]);await loaded();
    await ui('#detach-card-media').click();assert.equal((await project()).cards[2].mediaType,'');
    await ui('#tab-settings').click();await ui('#spin-details summary').click();
    for (const s of ['#pane-settings','#spin-settings','#spin-speeds','#spin-details'])assert.ok(await ui(s).evaluate(n=>n.scrollWidth<=n.clientWidth+1),s+' overflow');
    assert.equal(await ui('#spin-motion').inputValue(),'fixed');
    assert.equal(await ui('#spin-tilt').inputValue(),'0');
    assert.ok(await ui('#spin-level').isDisabled());
    const pressed=ui('#spin-speeds [aria-pressed=true]');
    assert.equal(await pressed.textContent(),'1×');
    assert.equal(await ui('#spin-period').textContent(),'1周 10秒');
    const initial=await project();
    for(const speed of [.5,1,1.5,2,3,4]) {
      const button=ui('[data-spin-speed="'+speed+'"]');
      assert.ok(await button.evaluate(n=>n.scrollWidth<=n.clientWidth+1),'speed label fits');
      await button.click();
      assert.equal(await pressed.textContent(),speed+'×');
      assert.equal(await ui('#spin-turns').inputValue(),String(speed));
      const p=await project();
      assert.deepEqual(p.spin,{...initial.spin,turns:speed});
      assert.equal(p.duration,initial.duration);
    }
    await edit('turns',0);
    assert.equal(await ui('#spin-period').textContent(),'回転なし');
    assert.equal(await pressed.count(),0);
    await edit('turns',.75);assert.equal(await pressed.count(),0);
    await edit('turns',2);assert.equal(await pressed.textContent(),'2×');
    await ui('#spin-speed-preview').click();
    await page.waitForFunction(()=>CardPanel.getTime()>.03);
    assert.ok(await ui('#preview').isVisible());
    assert.equal(await ui('#play').getAttribute('aria-label'),'一時停止');
    await ui('#play').click();await ui('#tab-settings').click();
    await ui('#spin-motion').selectOption('wave');
    assert.equal(await ui('#spin-tilt').inputValue(),'19');
    await ui('#spin-level').click();
    assert.equal((await project()).spin.motion,'fixed');
    assert.equal((await project()).spin.tilt,0);
    await ui('#spin-motion').selectOption('pulse');await ui('#spin-direction').selectOption('right');
    await edit('tilt',-22);await edit('turns',.75);await edit('size',105);await edit('gap',19);await edit('angle',-30);
    await ui('#spin-density').selectOption('16');
    await ui('[data-order=reverse]').click();
    const wanted={motion:'pulse',direction:'right',tilt:-22,turns:.75,size:105,gap:19,angle:-30,density:16,motionOrder:[1,0,2,3]};
    assert.deepEqual((await project()).spin,wanted);
    assert.equal((await project()).backgroundMode,'solid');
    await background.selectOption('transparent');
    assert.ok(await alpha.isChecked());assert.ok(await ui('#background-color-field').isHidden());
    await ui('#tab-preview').click();
    assert.equal(await page.evaluate(()=>document.getElementById('preview').getContext('2d').getImageData(0,0,1,1).data[3]),0);
    const gpuErrors=await page.evaluate(()=>window.spinErrors);
    // WebGL can be disabled by the host. Exercise readback and orientation on
    // real GPU contexts, and the software path on every machine.
    const checks=await page.evaluate(()=>{
      const p=CardModel.createProject('spin');
      Object.assign(p,{width:400,height:224,backgroundMode:'transparent'});
      p.cards[1].mediaType='video';p.spin.tilt=0;
      const input=[null,{width:2,height:2,crop:{x:0,y:0,width:1,height:1},
        pixels:new Uint8Array([255,0,0,255,0,255,0,255,0,0,255,255,255,255,0,255])}];
      const factory=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;};
      const gpu=!!factory(2,2).getContext('webgl2');
      const pixels=[],quality=[];
      for(const software of [true,false]){
        const renderer=CardSpinRender.create(factory,{software});
        const out=renderer.frame(p,0,input),ctx=factory(p.width,p.height).getContext('2d');
        renderer.draw(ctx,p,0,input);
        const visible=ctx.getImageData(0,0,p.width,p.height).data,near=CardSpin.scene(p,0).at(-1);
        for(const [u,v] of [[-.7,-.7],[.7,-.7],[-.7,.7]]){
          const q=CardSpin.projectPoint(near,u,v),idx=4*(Math.floor(q.x)+p.width*Math.floor(q.y));
          for(const raw of [out,visible])pixels.push(Array.from(raw.slice(idx,idx+4)));
        }
        const width=100,height=178,pattern=new Uint8Array(width*height*4);
        for(let y=0,k=0;y<height;y++)for(let x=0;x<width;x++,k+=4) {
          pattern[k]=x%2?230:26;pattern[k+1]=128+102*Math.sin((y+.5)*Math.PI/4);pattern[k+3]=255;
        }
        const crop=input[1].crop;
        const reduced=renderer.frame(p,0,[null,{pixels:pattern,width,height,crop}]);
        const side=CardSpin.scene(p,0).find(b=>b.front && b.matrix[2]/b.matrix[8]>p.width/2 &&
          Math.abs(b.depth-Math.cos(54*Math.PI/180))<1e-6);
        const center=CardSpin.projectPoint(side,0,0);
        let alias=0,detail=0,count=0;
        for(let y=92;y<132;y++)for(let x=Math.round(center.x)-3;x<Math.round(center.x)+4;x++) {
          const i=4*(y*p.width+x);
          alias+=(reduced[i]/side.shade-128)**2;
          detail+=(reduced[i+1]/side.shade-128)**2;
          count++;
        }
        const sample=v=>renderer.frame(p,0,[null,{width:2,height:1,crop,
          pixels:new Uint8Array([230,0,0,255,0,v,v,0])}]);
        const a=sample(0),b=sample(255);
        quality.push({software,alias:Math.sqrt(alias/count),detail:Math.sqrt(detail/count),
          clean:a.every((value,i)=>value===b[i])});
        renderer.dispose();
      }
      return {gpu,pixels,quality,fallbacks:window.spinErrors};
    });
    for(const [i,pix] of checks.pixels.entries()) {
      assert.ok(pix[Math.floor(i/2)%3]>240 && pix[3]===255,'orientation at pixel '+i+': '+pix);
    }
    for (const q of checks.quality) assert.ok(q.alias<20 && q.detail>48 && q.clean,JSON.stringify(q));
    if(checks.gpu){assert.deepEqual(gpuErrors,[]);assert.deepEqual(checks.fallbacks,[]);}
    await page.keyboard.press('Control+s');await ui('#preset-name').fill('縦動画を回転');await ui('#save-preset').click();
    await ui('#open-share').click();assert.ok(await ui('#share-format option[value=legacy]').isDisabled());
    assert.match(await ui('#share-format-hint').innerText(),/0\.41/);await ui('#share-close').click();
    await load();await ui('[data-open-preset]').first().click();await loaded();
    assert.deepEqual((await project()).spin,wanted);
    assert.equal(await pressed.count(),0);
    assert.equal(await ui('#spin-period').textContent(),'1周 13.33秒');
    assert.equal((await project()).backgroundMode,'transparent');
    assert.equal((await project()).backgroundColor,'#214a8c');
    assert.ok(await alpha.isChecked());
    await page.setViewportSize({width:1150,height:735});
    await ui('#media-x').fill('12');await ui('#media-x').blur();
    const previous=await project();
    await size.selectOption('landscape4k');
    const ultra=await project();
    assert.equal(ultra.width,3840);assert.equal(ultra.height,2160);
    assert.equal(ultra.fps,previous.fps);assert.deepEqual(ultra.spin,previous.spin);
    assert.ok(ultra.cards.some(c=>c.mediaX===24));
    await ui('#undo-edit').click();await loaded();assert.deepEqual(await project(),previous);
    await ui('#redo-edit').click();await loaded();assert.deepEqual(await project(),ultra);
    await size.selectOption('landscape');assert.deepEqual(await project(),previous);
    await ui('#spin-level').click();
    assert.deepEqual((await project()).spin,{...wanted,tilt:0,motion:'fixed'});
    await ui('#undo-edit').click();await loaded();assert.deepEqual((await project()).spin,wanted);
    await ui('#spin-details summary').click();await ui('#spin-reset').click();assert.equal((await project()).spin.angle,0);
    assert.deepEqual((await project()).spin.motionOrder,wanted.motionOrder);
    await drop(ui('#preview'),files);await ui('#batch-review').waitFor();await ui('#batch-apply').click();await loaded();
    assert.equal((await project()).cards.length,5);
    assert.match(await ui('#spin-summary').textContent(),/5点 × 4セット/);
    await size.selectOption('portrait4k');
    await page.keyboard.press('Control+s');await ui('#close-editor').click();
    await ui('#open-share').click();
    assert.match(await ui('#share-format-hint').innerText(),/0\.46/);await ui('#share-close').click();
    await load();await ui('[data-open-preset]').first().click();await loaded();
    assert.equal(await size.inputValue(),'portrait4k');
    assert.deepEqual([(await project()).width,(await project()).height],[2160,3840]);
    assert.equal((await project()).backgroundMode,'transparent');
    await page.evaluate(()=>CardPanel.setProject(CardModel.createProject('line')));
    assert.equal(await size.locator('option[data-mode-only]:not([hidden])').count(),0);
    assert.equal(await ui('[data-setting=height]').getAttribute('max'),'2160');
    assert.deepEqual(errors,[]);
    console.log('Spin UI, direct video drop, multi-placement, GPU availability '+checks.gpu+', orientation, compact controls, undo, presets and share format passed.');
  }finally{await browser.close();await fs.rm(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
