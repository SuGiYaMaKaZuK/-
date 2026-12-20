'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path'),os=require('node:os'),fs=require('node:fs/promises');
const {execFileSync}=require('node:child_process');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
(async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pickup-ui-'));
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',args:['--no-sandbox','--enable-unsafe-swiftshader']});
  try {
    const base='http://localhost:8298',errors=[];
    const files=['旅の動画.mp4','山 <旅> & 空.png','湖.png'].map((name,i)=>({
      name,type:i?'image':'video',path:path.join(dir,name.replace(/[<>]/g,'_')),url:base+'/media/'+i+(i?'.png':'.mp4')
    }));
    execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','testsrc2=s=180x320:d=2.5:r=30','-pix_fmt','yuv420p','-movflags','+faststart',files[0].path]);
    for(const [i,color] of ['blue','yellow'].entries())execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=c='+color+':s=180x320','-frames:v','1',files[i+1].path]);
    const page=await browser.newPage({viewport:{width:320,height:360}}),ui=s=>page.locator(s);
    page.setDefaultTimeout(20000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.route(base+'/**',route=>route.fulfill({path:path.join(root,new URL(route.request().url()).pathname)}));
    await page.route(base+'/media/**',route=>route.fulfill({path:files.find(f=>f.url===route.request().url()).path}));
    const load=async()=>{
      await page.goto(base+'/index.html');
      await page.evaluate(files=>{
        Object.assign(CardBridge,{hasHost:true,mediaURL:p=>files.find(f=>f.path===p)?.url || p,
          pickMedia:async()=>files,listFontFamilies:async()=>['Yu Gothic','Meiryo','Noto Sans CJK JP']});
      },files);
    };
    const project=()=>page.evaluate(()=>CardPanel.getProject());
    const loaded=()=>page.waitForFunction(()=>!CardPanel.isMediaPending());
    const time=()=>page.evaluate(()=>CardPanel.getTime());
    const number=async(id,n)=>{await ui(id).fill(String(n));await ui(id).blur();};
    const widthCheck=async()=>{
      for(const selector of ['#pane-settings','#spin-pickup','#pickup-fields','#pickup-fonts','.pickup-actions']){
        assert.ok(await ui(selector).evaluate(n=>n.scrollWidth<=n.clientWidth+1),selector+' overflow');
      }
    };
    await load();
    await ui('#empty-open-templates').click();await ui('#template-spin').click();
    await ui('#spin-add').click();await ui('#batch-apply').click();await loaded();
    await ui('#tab-settings').click();
    assert.equal(await ui('#pickup-fields').isVisible(),false);
    assert.equal((await project()).spin.pickup,undefined);
    await ui('#pickup-enabled').check();
    assert.equal((await project()).duration,14);
    assert.equal(await ui('#pickup-slot option').count(),3);
    assert.equal(await ui('#pickup-slot').inputValue(),'0');assert.ok(await ui('#pickup-restart').isVisible());
    await ui('#pickup-restart').check();
    await ui('#pickup-slot').selectOption('1');assert.ok(!await ui('#pickup-restart').isVisible());
    assert.match(await ui('#pickup-slot option:checked').textContent(),/山 <旅> & 空/);
    await ui('#pickup-title').fill('気球で空の旅');
    const description='朝の光に包まれた山々を、\n上空からゆっくり眺めます。';
    await ui('#pickup-description').fill(Array(13).fill('行').join('\n'));
    assert.ok(await ui('#pickup-limit').isVisible());
    await ui('#pickup-description').fill(description);
    assert.ok(!await ui('#pickup-limit').isVisible());
    await ui('#pickup-fonts summary').click();
    await ui('#pickup-title-font').fill('Yu Gothic');
    await ui('#pickup-description-font').locator('xpath=../following-sibling::button').click();
    await ui('#font-search').fill('Noto');await ui('#font-apply').click();
    await widthCheck();
    await number('#pickup-start',4.2);await number('#pickup-duration',3.3);
    assert.equal(await ui('#spin-period').textContent(),'1周 4.2秒');
    await ui('[data-spin-speed="2"]').click();
    assert.equal(await ui('#spin-period').textContent(),'1周 2.1秒');
    assert.equal((await project()).spin.turns,2);
    assert.equal(await ui('#pickup-start').inputValue(),'4.2');
    assert.equal((await project()).duration,7.5);
    const wanted={slot:1,enabled:true,duration:3.3,restart:true,title:'気球で空の旅',description,
      titleFont:'Yu Gothic',descriptionFont:'Noto Sans CJK JP'};
    assert.deepEqual((await project()).spin.pickup,wanted);
    await ui('#pickup-preview').click();
    assert.ok(await ui('#preview').isVisible());assert.ok((await time())>5 && (await time())<7.5);
    const stamp=await time(), before=await project();
    const alpha=ui('#spin-transparent');
    const cornerAlpha=()=>ui('#preview').evaluate(c=>c.getContext('2d').getImageData(0,0,1,1).data[3]);
    assert.equal(await cornerAlpha(),0);
    await alpha.uncheck();
    assert.equal(await cornerAlpha(),255);assert.equal(await time(),stamp);
    assert.deepEqual(await project(),{...before,backgroundMode:'solid'});
    await alpha.check();assert.equal(await cornerAlpha(),0);
    assert.equal(await time(),stamp);assert.deepEqual(await project(),before);
    const pixel=await page.evaluate(()=>{
      const canvas=document.getElementById('preview'),ctx=canvas.getContext('2d');
      const layout=CardSpin.pickup.layout({...CardPanel.getProject(),width:canvas.width,height:canvas.height});
      return Array.from(ctx.getImageData(layout.x,layout.y,1,1).data);
    });
    assert.ok(pixel[2]>220 && pixel[0]<30,'selected blue image '+pixel);
    await ui('#tab-settings').click();await ui('#pickup-play').click();
    await page.waitForFunction(()=>CardPanel.getTime()>3.51);
    assert.ok(await ui('#preview').isVisible());await ui('#play').click();
    await ui('#tab-settings').click();await ui('#pickup-enabled').uncheck();
    assert.equal((await project()).duration,4.2);
    await ui('#pickup-enabled').check();assert.deepEqual((await project()).spin.pickup,wanted);
    await page.setViewportSize({width:1150,height:740});await ui('#pane-media').waitFor();await widthCheck();
    const previous=(await project()).spin;
    await ui('[data-spin-speed="3"]').click();
    assert.equal(await time(),0);
    assert.deepEqual((await project()).spin,{...previous,turns:3});
    await ui('#undo-edit').click();await loaded();
    assert.deepEqual((await project()).spin,previous);
    await number('#spin-tilt',24);
    assert.equal(await time(),0,'editing the ring brings it back into view');
    await ui('#pickup-preview').click();await ui('#spin-level').click();
    assert.equal(await time(),0);assert.deepEqual((await project()).spin.pickup,wanted);
    assert.equal((await project()).duration,7.5);
    assert.equal((await project()).spin.tilt,0);
    await ui('#pickup-preview').click();
    await ui('#cards-list [data-select]').nth(2).press('Enter');await ui('#pickup-current').click();
    assert.equal((await project()).spin.pickup.slot,2);
    await ui('#undo-edit').click();await loaded();assert.deepEqual((await project()).spin.pickup,wanted);
    const thumbs=ui('#cards-list [data-thumb]');
    await thumbs.nth(1).dragTo(thumbs.nth(2));
    assert.equal((await project()).spin.pickup.slot,2);
    assert.equal((await project()).cards[2].mediaPath,files[1].path);
    await ui('#pickup-preview').click();
    await ui('[data-order=reverse]').click();assert.equal((await project()).spin.pickup.slot,2);
    assert.equal(await time(),0);
    await ui('#pickup-slot').selectOption('0');await ui('#pickup-slot').selectOption('2');
    await ui('#detach-card-media').click();
    assert.equal((await project()).spin.pickup.enabled,false);
    assert.equal((await project()).spin.pickup.description,description);assert.equal((await project()).duration,4.2);
    await ui('#undo-edit').click();await loaded();
    const saved=(await project()).spin;
    assert.deepEqual(saved.pickup,{...wanted,slot:2});
    await page.keyboard.press('Control+s');await ui('#preset-name').fill('紹介つきの回転');await ui('#save-preset').click();
    await ui('#open-share').click();assert.ok(await ui('#share-format option[value=legacy]').isDisabled());
    assert.match(await ui('#share-format-hint').innerText(),/0\.42/);await ui('#share-close').click();
    await load();await ui('[data-open-preset]').first().click();await loaded();
    assert.deepEqual((await project()).spin,saved);
    assert.equal(await ui('#spin-speeds [aria-pressed=true]').textContent(),'2×');
    assert.equal(await ui('#spin-period').textContent(),'1周 2.1秒');
    assert.equal(await ui('#pickup-description').inputValue(),description);
    await ui('#pickup-preview').click();
    await ui('#output-preset').selectOption('portrait');
    assert.equal((await project()).width,1080);assert.equal((await project()).height,1920);
    await number('[data-setting=duration]',.5);
    assert.equal((await project()).duration,3.8);
    assert.equal(await ui('#spin-period').textContent(),'1周 0.25秒');
    await ui('#pickup-slot').selectOption('0');assert.ok(await ui('#pickup-restart').isChecked());
    const checks=await page.evaluate(()=>{
      const p=CardModel.createProject('spin');
      Object.assign(p,{width:480,height:270,backgroundMode:'transparent'});
      p.cards[1].mediaType='video';p.cards[2].mediaType='image';
      CardSpin.pickup.toggle(p,true,1);
      p.spin.pickup.title='旅';p.spin.pickup.description='第二行\nテスト';
      const color=(r,g,b)=>({width:1,height:1,crop:{x:0,y:0,width:1,height:1},pixels:new Uint8Array([r,g,b,255])});
      const input=[null,color(255,0,0),color(0,255,0)];
      const factory=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;};
      const gpu=!!factory(2,2).getContext('webgl2'),errors=[],results=[];
      const layout=CardSpin.pickup.layout(p);
      const seconds=CardSpin.pickup.transition(p,p.duration,CardSpin.sequence(p)).seconds;
      for(const software of [true,false]){
        const renderer=CardSpinRender.create(factory,{software,onFallback:e=>errors.push(e.message)});
        for(const t of [10+seconds*.73,p.duration]){
          const out=renderer.frame(p,t,input),ctx=factory(p.width,p.height).getContext('2d');
          renderer.draw(ctx,p,t,input);
          const visible=ctx.getImageData(0,0,p.width,p.height).data;
          const q=CardSpin.projectPoint(CardSpin.scene(p,t).at(-1),0,0);
          const select=(array,x,y)=>Array.from(array.slice(4*(Math.floor(x)+p.width*Math.floor(y)),4*(Math.floor(x)+p.width*Math.floor(y))+4));
          for(const data of [out,visible]){
            const bg=select(data,layout.box.x+layout.box.width*.85,layout.box.y+layout.box.height*.5);
            results.push({alpha:bg[3],red:select(data,q.x,q.y)[0],corner:data[3],end:t===p.duration});
          }
        }
        renderer.dispose();
      }
      return {gpu,errors,results};
    });
    if(checks.gpu)assert.deepEqual(checks.errors,[]);
    for(const check of checks.results){
      assert.ok(check.red>=250 && check.corner===0,JSON.stringify(check));
      assert.ok(check.end?check.alpha===255:check.alpha>0 && check.alpha<255,JSON.stringify(check));
    }
    assert.deepEqual(errors,[]);
    console.log('Pickup UI passed. Narrow and wide panels, multiline captions, font chooser, timing and replay, selection, swap, undo, detach, save/reopen, share version, CPU and WebGL2='+checks.gpu);
  }finally{
    await browser.close();await fs.rm(dir,{force:true,recursive:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
