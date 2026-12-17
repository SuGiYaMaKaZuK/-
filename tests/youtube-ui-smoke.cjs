'use strict';
// No external requests. The native importer is replaced at the CEP boundary,
// while the real dialogs, video element, preview, placement and library run.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path'),os=require('node:os'),fs=require('node:fs/promises');
const {execFileSync}=require('node:child_process');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
(async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'yt-panel-'));
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',args:['--no-sandbox','--enable-unsafe-swiftshader']});
  try {
    const base='http://localhost:8623',errors=[],external=[];
    const clip=path.join(dir,'緑の縦動画.mp4');
    execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=lime:s=180x320:d=2:r=30','-threads','1','-pix_fmt','yuv420p','-movflags','+faststart',clip]);
    const page=await browser.newPage({viewport:{width:320,height:360}}),ui=s=>page.locator(s);
    const click=s=>ui(s).click(), project=()=>page.evaluate(()=>CardPanel.getProject());
    const loaded=()=>page.waitForFunction(()=>!CardPanel.isMediaPending() && !document.querySelector('#youtube-dialog[open]'));
    const link='https://youtu.be/AbC_Def-gHi?t=1m30s&si=discard';
    const paste=(selector='body',text=link)=>page.evaluate(([selector,text])=>{
      const data=new DataTransfer();data.setData('text/plain',text);
      return !document.querySelector(selector).dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
    },[selector,text]);
    const fit=async selectors=>{
      for(const s of selectors)assert.ok(await ui(s).evaluate(el=>el.scrollWidth<=el.clientWidth+1),s+' overflow');
    };
    page.setDefaultTimeout(12000);
    page.on('pageerror',e=>{errors.push(e.message);console.error(e);});
    await page.route('**/*',route=>{
      const u=new URL(route.request().url());
      if(u.origin!==base){external.push(u.origin);return route.abort();}
      return route.fulfill({path:u.pathname.startsWith('/clip/')?clip:path.join(root,u.pathname)});
    });
    await page.goto(base+'/index.html');
    await page.evaluate(({base,dir})=>{
      window.calls=[];window.testMode='ok';
      const media=(id)=>({type:'video',path:dir+'/'+id+'.mp4',url:base+'/clip/'+id+'.mp4',name:'旅 <山> '+id,resetOffset:true});
      Object.assign(CardBridge,{hasHost:true,mediaURL:p=>base+'/clip/'+p.split('/').pop(),
        pickMedia:async()=>media('pc'),checkMediaFiles:async files=>{if(files.length!==1)throw Error('file count');},
        importYouTube:async(req,signal,progress)=>{
          calls.push(req);
          if(testMode==='error')throw Error('取り込みに失敗しました。');
          if(testMode==='wait'){
            progress('映像を取得中',38);
            await new Promise(resolve=>signal.addEventListener('abort',()=>{window.aborted=true;resolve();},{once:true}));
          }
          return media(calls.length);
        }});
    },{base,dir});
    assert.equal(await paste(),false);
    await click('#empty-open-templates');await click('#template-spin');await click('#tab-preview');
    await fit(['.editor-history']);
    assert.ok(await ui('#preview-youtube').isVisible());
    assert.equal(await paste('body','https://example.org/'),false);
    await click('#preview-youtube');
    assert.equal(await ui('#youtube-link').inputValue(),'');
    await ui('#youtube-link').fill('https://www.youtube.com/playlist?list=invalid');
    await click('#youtube-submit');assert.match(await ui('#youtube-error').textContent(),/リンク/);
    assert.ok(!await ui('#youtube-local').isVisible());
    await click('#youtube-close');
    assert.equal(await paste(),true);
    assert.equal(await ui('#youtube-link').inputValue(),link);
    assert.equal(await ui('#youtube-start').inputValue(),'90');
    assert.equal(await ui('#youtube-length').inputValue(),'10');
    assert.match(await ui('#youtube-target option:checked').textContent(),/空き/);
    await fit(['#youtube-dialog','#youtube-form','.yt-body','#youtube-fields','#youtube-form footer']);
    await ui('#youtube-length').fill('121');await click('#youtube-submit');
    assert.match(await ui('#youtube-error').textContent(),/120/);
    assert.deepEqual(await page.evaluate(()=>calls),[]);
    await ui('#youtube-length').fill('2.5');
    await ui('#youtube-start').fill('2:00.25');
    await ui('#youtube-target').selectOption('2');
    await ui('#youtube-start').press('Enter');await loaded();
    assert.deepEqual(await page.evaluate(()=>calls),[{id:'AbC_Def-gHi',url:'https://www.youtube.com/watch?v=AbC_Def-gHi',start:120.25,length:2.5}]);
    const p=await project();
    assert.equal(p.cards[2].mediaPath,dir+'/1.mp4');assert.equal(p.cards[2].mediaType,'video');
    assert.ok(!JSON.stringify(p).includes('youtu'));
    assert.ok(await ui('#preview').isVisible());
    const pixel=await page.evaluate(()=>{
      const el=document.getElementById('preview');
      return Array.from(el.getContext('2d').getImageData(el.width/2,el.height/2,1,1).data);
    });
    assert.ok(pixel[1]>210 && pixel[2]<45 && pixel[0]<45,'video in preview '+pixel);
    await click('#undo-edit');await loaded();assert.ok(!(await project()).cards[2].mediaPath);
    await click('#redo-edit');await loaded();assert.equal((await project()).cards[2].mediaPath,dir+'/1.mp4');
    await click('#tab-settings');await ui('#pickup-enabled').check();
    await ui('#pickup-description').fill('説明はそのまま');
    assert.equal(await paste('#pickup-description'),false);
    assert.ok(!await ui('#youtube-dialog').isVisible());
    await click('#tab-media');await click('#open-youtube');
    assert.match(await ui('#youtube-target option:checked').textContent(),/空き/);
    assert.match(await ui('#youtube-target option[value="2"]').textContent(),/差替.*<山>/);
    await ui('#youtube-link').fill('https://youtube.com/shorts/AbC_Def-gHi');
    const before=await project();
    await page.evaluate(()=>window.testMode='wait');
    await click('#youtube-submit');assert.match(await ui('#youtube-state').textContent(),/38%/);
    assert.ok(await ui('#youtube-link').isDisabled());await page.keyboard.press('Escape');await loaded();
    assert.equal(await page.evaluate(()=>window.aborted),true);assert.deepEqual(await project(),before);
    await page.evaluate(()=>window.testMode='error');
    assert.ok(await paste());await ui('#youtube-target').selectOption('2');
    await click('#youtube-submit');assert.ok(await ui('#youtube-local').isVisible());
    assert.deepEqual(await project(),before);await fit(['#youtube-form footer','.yt-body']);
    await click('#youtube-local');await loaded();
    assert.equal((await project()).cards[2].mediaPath,dir+'/pc.mp4');
    assert.equal((await project()).spin.pickup.description,'説明はそのまま');
    await page.evaluate(()=>window.testMode='ok');await click('#tab-media');await click('#open-batch');
    await click('#batch-youtube');assert.ok(!await ui('#youtube-target').isVisible());
    await ui('#youtube-link').fill(link);await click('#youtube-submit');
    await ui('.batch-target').selectOption('0');await click('#batch-apply');await loaded();
    assert.equal((await project()).cards[0].mediaPath,dir+'/4.mp4');
    for(const width of [881,960,1190]){
      await page.setViewportSize({width,height:720});
      await ui('#pane-media').waitFor();await fit(['.editor-history','.media-tools']);
      assert.ok(await ui('#preview-youtube').isVisible());
    }
    await click('#close-editor');await click('#discard-editor');
    await click('#open-image-library');assert.ok(!await ui('#library-youtube').isVisible());
    assert.equal(await paste(),false);
    await click('#open-video-library');assert.ok(await ui('#library-youtube').isVisible());
    await click('#add-media-group');await ui('#media-group-name').fill('グループA');await ui('#media-group-name').press('Enter');
    assert.equal(await paste('#media-collection-search'),false);
    await click('#library-youtube');assert.match(await ui('#youtube-destination').textContent(),/グループA/);
    await ui('#youtube-link').fill(link);await click('#youtube-submit');await loaded();
    assert.equal(await ui('#media-collection-grid .media-tile').count(),1);
    assert.match(await ui('#media-collection-grid .preset-title').textContent(),/旅 <山> 5/);
    assert.equal((await page.evaluate(()=>CardLibraryPanel.getMediaView())).media[0].mediaPath,dir+'/5.mp4');
    assert.ok(await paste());await click('#youtube-cancel');assert.ok(!await ui('#youtube-dialog').isVisible());
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
    console.log('YouTube paste, text fields, validation, placement, preview pixels, undo/redo, cancellation, fallback, batch, grouping and 320–1190 px layouts passed.');
  } finally {
    await browser.close();await fs.rm(dir,{recursive:true,force:true});
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
