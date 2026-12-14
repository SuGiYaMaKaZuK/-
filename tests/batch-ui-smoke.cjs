'use strict';
const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));

(async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(),'nolab-batch-'));
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',args:['--no-sandbox']});
  const base = 'http://localhost:8248', errors = [];
  try {
    const files=['シーン 10.png','シーン 2.mp4','シーン 1.png','シーン 4.png','シーン 3.png','シーン 5.png'].map((name,index)=>({
      name, path:path.join(temp,name), type:index===1?'video':'image', url:base+'/assets/'+index+(index===1?'.mp4':'.png')
    }));
    const locations=files.map(f=>f.path);
    for(const [i,f] of files.entries()) {
      if(f.type==='video') execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','testsrc2=s=320x180:d=1.1','-pix_fmt','yuv420p',f.path]);
      else await fs.copyFile(path.join(root,'examples/media/', ['boss','portal','portal','treasure','quest','boss'][i]+'.png'),f.path);
    }
    const page=await browser.newPage({viewport:{width:1120,height:750}});
    page.setDefaultTimeout(5500);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route(base+'/**',r=>r.fulfill({path:path.join(root,new URL(r.request().url()).pathname)}));
    await page.route(base+'/assets/**',r=>r.fulfill({path:files.find(f=>f.url===r.request().url()).path}));
    const panel=async()=>{
      await page.goto(base+'/index.html');
      await page.evaluate(files=>{
        // Provide the CEP file locations and native picker, keeping the actual FileList, UI and history.
        Object.defineProperty(File.prototype,'path',{get(){return files.find(f=>f.name===this.name)?.path;}});
        CardBridge.hasHost=true;
        CardBridge.mediaURL=p=>files.find(f=>f.path===p)?.url || p;
        CardBridge.droppedMedia=p=>files.find(f=>f.path===p);
        CardBridge.pickMedia=async multi=>{
          window.wantedMultiple=multi;
          return multi?files.slice(0,3):files[1];
        };
      },files);
    };
    await panel();
    const click = selector=>page.locator(selector).click();
    const project = ()=>page.evaluate(()=>CardPanel.getProject());
    const paths = async()=>(await project()).cards.map(c=>c.mediaPath);
    const saved = ()=>page.evaluate(()=>CardLibraryPanel.getState().presets);
    const targets = ()=>page.locator('.batch-target').evaluateAll(rows=>rows.map(s=>Number(s.value)));
    const names = ()=>page.locator('#batch-rows .batch-name').allTextContents();
    const loaded = ()=>page.waitForFunction(()=>!CardPanel.isMediaPending());
    const visible = id=>page.locator(id).isVisible();
    const shot = async label=>{
      if(process.env.BATCH_SHOTS) await page.screenshot({path:path.join(process.env.BATCH_SHOTS,label+'.png')});
    };
    const cdp=await page.context().newCDPSession(page);
    async function drop(target, paths) {
      await target.scrollIntoViewIfNeeded();
      const {x,y,width,height}=await target.boundingBox();
      for (const type of ['dragEnter','dragOver','drop']) {
        await cdp.send('Input.dispatchDragEvent',{type,x:x+width/2,y:y+height/2,data:{items:[],files:paths,dragOperationsMask:1}});
      }
    }
    async function checkFits(width,height) {
      await page.setViewportSize({width,height});
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      const issues=await page.evaluate(()=>{
        const result=[];
        for(const el of document.querySelectorAll('#batch-dialog,#batch-dialog header,#batch-dialog footer,#batch-review,#batch-source,#batch-rows,#batch-library,.batch-item,#batch-apply,#batch-close,.batch-controls')) {
          const b=el.getBoundingClientRect();
          if(!b.width)continue;
          if(b.x<0 || b.right>innerWidth || el.scrollWidth>el.clientWidth+1 || (!el.classList.contains('batch-item') && (b.y<0||b.bottom>innerHeight)))result.push([el.id||el.className,b.x,b.y,b.width,b.height,el.scrollWidth]);
        }
        return result;
      });
      assert.deepEqual(issues,[],width+'x'+height);
    }

    // Make a five-way split directly from a template with no partial edits, even on errors.
    await click('#empty-open-templates');
    const quad = page.locator('#template-quad');
    await drop(quad,locations);
    assert.ok(!await visible('#batch-dialog') && !await visible('#editor-dialog'));
    assert.match(await page.locator('#status-text').textContent(),/5点/);
    await drop(quad,locations.slice(0,5));
    assert.ok(await visible('#batch-review'));
    assert.match(await page.locator('#batch-summary').textContent(),/5分割/);
    await click('#batch-close'); assert.ok(!await visible('#editor-dialog'));
    await drop(quad,locations.slice(0,5));
    await click('#batch-sort');
    assert.deepEqual(await names(),[2,1,4,3,0].map(i=>files[i].name));
    await click('#batch-reverse');
    assert.deepEqual(await names(),[0,3,4,1,2].map(i=>files[i].name));
    await click('#batch-reverse');
    await page.locator('.batch-target').first().selectOption('3');
    assert.deepEqual(await targets(),[3,1,2,0,4]);
    assert.equal(await page.inputValue('#batch-rule'),'custom');
    await page.selectOption('#batch-rule','slots');
    await page.waitForSelector('#batch-rows .has-video-frame canvas');
    await checkFits(320,360); await shot('review-small');
    await checkFits(420,560); await shot('review');
    await checkFits(1120,750);
    await click('#batch-apply'); await loaded();
    assert.equal((await project()).quad.count,5);
    const original = [2,1,4,3,0].map(i=>locations[i]);
    assert.deepEqual(await paths(),original);
    assert.ok(await visible('#editor-dialog'));
    await click('#undo-edit'); assert.equal(await page.evaluate(()=>CardModel.splitCount(CardPanel.getProject())),4);
    assert.deepEqual(await paths(),['','','','']);
    await click('#redo-edit'); await loaded(); assert.deepEqual(await paths(),original);
    assert.equal(await page.locator('#cards-list .has-video-frame canvas').count(),1);
    await shot('editor');

    // Drag one source over another, then use the accessible shortcut to reverse it.
    const thumbs=page.locator('#cards-list [data-thumb]');
    await thumbs.nth(0).dragTo(thumbs.nth(1));
    assert.deepEqual(await paths(),[original[1],original[0],...original.slice(2)]);
    await page.keyboard.press('Alt+ArrowUp');
    assert.deepEqual(await paths(),original);
    await click('#save-to-group');
    await page.fill('#preset-name','実況セット');
    await click('#save-preset');
    const first=await saved();
    assert.equal(first.length,1);
    const tile=page.locator('[data-open-preset]').first();
    await drop(tile,[locations[5],locations[4]]);
    assert.match(await page.locator('#batch-summary').textContent(),/コピー/);
    await page.keyboard.press('Control+s'); assert.ok(!await visible('#save-dialog'));
    await page.keyboard.press('Escape'); assert.deepEqual(await saved(),first);
    await drop(tile,[locations[5],locations[4]]);
    await checkFits(320,360); await shot('copy-small');
    await checkFits(420,560); await shot('copy');
    await page.evaluate(()=>{
      const make=document.createElement.bind(document);
      window.started=0;
      document.createElement=(tag,...args)=>{
        const node=make(tag,...args);
        if(tag==='video') window.started++;
        return node;
      };
    });
    await click('#batch-apply'); await loaded();
    assert.equal(await page.evaluate(()=>window.started),0,'the discarded original video should never be loaded');
    await page.keyboard.press('Control+z'); await loaded();
    assert.deepEqual(await paths(),original);
    assert.equal(await page.evaluate(()=>window.started),1);
    await page.keyboard.press('Control+y'); await loaded();
    assert.ok(await visible('#pane-preview'));
    assert.equal(await page.evaluate(()=>CardLibraryPanel.getEditingId()),null);
    assert.deepEqual(await paths(),[locations[5],locations[4],...original.slice(2)]);
    await page.keyboard.press('Control+s');
    assert.equal(await page.inputValue('#preset-name'),'実況セット コピー');
    await click('#save-preset');
    const second=await saved();
    assert.equal(second.length,2);
    assert.deepEqual(second.find(p=>p.id===first[0].id),first[0]);

    await panel();
    await page.locator('[data-manage-preset="'+first[0].id+'"]').click();
    await click('#copy-preset'); await loaded();
    assert.equal(await page.evaluate(()=>CardLibraryPanel.getEditingId()),null);
    assert.match(await page.locator('#editor-title').textContent(),/コピー \(2\)/);
    await click('#tab-media');
    await click('#open-batch');
    await checkFits(320,360); await shot('source-small');
    await checkFits(420,560); await shot('source');
    const pick = i=>page.getByRole('button',{name:files[i].name,exact:true}).click();
    await page.evaluate(()=>{
      CardBridge.checkMediaFiles=async()=>{throw Error('元ファイルが見つかりません');};
    });
    await pick(2); await click('#batch-apply');
    assert.match(await page.locator('#batch-error').textContent(),/見つかりません/);
    assert.ok(await page.isDisabled('#batch-apply'));
    await page.selectOption('#batch-rule','empty');
    assert.match(await page.locator('#batch-error').textContent(),/見つかりません/);
    assert.deepEqual(await paths(),original);
    await click('#batch-back');
    await page.evaluate(()=>CardBridge.checkMediaFiles=()=>new Promise(resolve=>{window.finishCheck=resolve;}));
    await click('#batch-apply');
    assert.ok(await page.isDisabled('#batch-apply'));
    await click('#batch-back');
    await pick(2);
    await page.evaluate(()=>{window.finishCheck();delete CardBridge.checkMediaFiles;});
    assert.ok(await page.isDisabled('#batch-apply'),'a cancelled check must not change the new selection');
    await pick(2);
    await page.fill('#batch-search','動画');assert.equal(await page.locator('[data-pick]').count(),1);
    await page.fill('#batch-search','未分類');assert.equal(await page.locator('[data-pick]').count(),6);
    await page.fill('#batch-search','mp4');assert.equal(await page.locator('[data-pick]').count(),1);
    await pick(1);
    await page.fill('#batch-search',''); await pick(3);
    await click('#batch-apply');
    assert.deepEqual(await names(),[2,1,3].map(i=>files[i].name));
    await click('#batch-back'); assert.equal(await page.locator('[data-pick][aria-pressed=true]').count(),3);
    await click('#batch-apply'); await click('#batch-apply'); await loaded();
    assert.deepEqual(await paths(),[locations[2],locations[1],locations[3],...original.slice(3)]);
    assert.deepEqual(await saved(),second);
    await click('#close-editor'); await click('#discard-editor');

    // The browser fallback must retain blob URLs through undo/redo, releasing abandoned reviews.
    await click('#toggle-template-panel'); await click('#template-cards');
    const before = await project();
    await click('#open-batch'); await click('#batch-browse');
    assert.equal(await page.evaluate(()=>window.wantedMultiple),true);
    await page.selectOption('#batch-rule','append');
    assert.deepEqual(await targets(),[3,4,5]);
    await page.selectOption('#batch-rule','slots');
    assert.deepEqual(await targets(),[0,1,2]);
    await page.selectOption('#batch-rule','append');
    await page.uncheck('#batch-grid');
    await click('#batch-apply');await loaded();
    assert.deepEqual((await project()).cards.slice(0,3),before.cards);
    assert.deepEqual((await paths()).slice(3),locations.slice(0,3));
    assert.ok(await page.evaluate(()=>{
      const p=CardPanel.getProject();
      return p.cards.every(c=>c.flipAt+p.flipDuration<=CardPanel.getTime()+1e-8);
    }));
    await page.keyboard.press('Control+z'); assert.deepEqual(await project(),before);
    await page.evaluate(()=>{
      CardBridge.hasHost=false;
      const revoke=URL.revokeObjectURL.bind(URL);
      window.released=[];URL.revokeObjectURL=url=>{released.push(url);revoke(url);};
    });
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'),thumbs.first().click()]);
    assert.ok(chooser.isMultiple());
    await chooser.setFiles(locations);
    assert.equal(await page.isChecked('#batch-grid'),true);
    await checkFits(320,360); await shot('grid-small');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(()=>released.length),6);
    assert.deepEqual(await project(),before);
    await click('#open-batch');
    await drop(page.locator('#batch-browse'),locations);
    await click('#batch-apply'); await loaded();
    assert.equal((await project()).cards.length,6);
    assert.equal(await page.locator('[data-thumb] img').count(),5);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await project(),before);
    await page.keyboard.press('Control+y'); await loaded();
    assert.equal((await project()).cards.length,6);
    assert.equal(await page.evaluate(()=>released.length),6);
    assert.equal(await page.locator('[data-thumb] img').count(),5);
    await page.keyboard.press('Control+z');
    await click('#close-editor');
    await page.evaluate(()=>{
      CardBridge.hasHost=true;
      const p=CardModel.createProject('highlight');
      Object.assign(p.cards[0],{mediaScale:175,mediaX:-12,mediaY:40});
      Object.assign(p.highlight,{width:480,height:280});
      CardLibraryPanel.commit(s=>CardLibrary.savePreset(s,{name:'外周',groupId:'main',project:p}));
    });
    const high=page.getByRole('button',{name:'外周を編集',exact:true});
    await drop(high,[locations[0]]);
    await click('#batch-apply');await loaded();
    const highlighted = await project();
    assert.deepEqual([highlighted.cards[0].mediaScale,highlighted.cards[0].mediaX,highlighted.cards[0].mediaY],[175,-12,40]);
    assert.deepEqual([highlighted.highlight.width,highlighted.highlight.height],[480,280]);
    await click('#tab-media');
    await click('#open-batch');
    await click('#batch-browse');
    assert.equal(await page.evaluate(()=>window.wantedMultiple),false);
    assert.equal(await page.locator('.batch-target').count(),1);
    assert.ok(await page.locator('.batch-target').isDisabled());
    await click('#batch-close');
    assert.deepEqual(errors,[]);
    console.log('Batch UI passed. Native and browser file selection, template and preset drops, ordering and swaps, copy isolation, library search, undo/redo, URL cleanup and small windows.');
  } finally {
    await browser.close();
    await fs.rm(temp,{force:true,recursive:true});
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
