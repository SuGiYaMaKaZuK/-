'use strict';
const {chromium} = require('playwright');
const path = require('node:path'), os=require('node:os'), fs=require('node:fs/promises');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const root = path.resolve(process.argv[2] || path.join(__dirname,'..'));
const Lib = require(path.join(root,'js/library')), Model = require(path.join(root,'js/model'));
const Media = require(path.join(root,'js/media-library'));
const transfer = require(path.join(root,'js/transfer'))(Lib,Model,require(path.join(root,'js/media-groups')),f=>f.endsWith('.mp4')?'video':'image');

(async()=>{
  const work=await fs.mkdtemp(path.join(os.tmpdir(),'nolab-ui-'));
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',args:['--no-sandbox']});
  try {
    const file=path.join(work,'配信.nolab'), source=path.join(work,'元データ'), dest=path.join(work,'移行先');
    await fs.mkdir(source);
    const video=path.join(source,'動画.mp4'),image=path.join(source,'画像.png');
    execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=c=blue:s=200x150:d=0.4','-pix_fmt','yuv420p',video]);
    await fs.copyFile(path.join(root,'examples/media/boss.png'),image);
    const state=Lib.create(), project=Model.createProject('half');
    Object.assign(project.cards[0],{mediaPath:image,mediaType:'image',mediaScale:150,mediaX:-36});
    Object.assign(project.cards[1],{mediaPath:video,mediaType:'video'});
    Lib.savePreset(state,{name:'テスト動画',groupId:'main',project});
    const group=Lib.addGroup(state,'A');
    const other=Model.createProject('highlight');
    Object.assign(other.cards[0],{mediaPath:image,mediaType:'image'});
    Lib.savePreset(state,{name:'画像を強調',groupId:group.id,project:other});
    Lib.savePreset(state,{name:'進行トラッカー',groupId:'main',project:Model.createProject('pips')});
    const hiddenProject=Model.createProject('quad');
    Model.setQuadCount(hiddenProject,5);
    Object.assign(hiddenProject.cards[4],{mediaPath:video,mediaType:'video'});
    Model.setQuadCount(hiddenProject,4);
    Lib.savePreset(state,{name:'4分割',groupId:'main',project:hiddenProject});
    const errors=[]; let actualScope,legacy,references;
    async function screenshot(page,name){
      if(process.env.SHARE_SHOTS)await page.screenshot({path:path.join(process.env.SHARE_SHOTS,name+'.png')});
    }
    async function fits(page,width,height) {
      await page.setViewportSize({width,height});
      const overflow=await page.evaluate(()=>{
        const failures=[];
        for(const el of document.querySelectorAll('#share-dialog,#share-mode,#share-scope,#share-export,#share-import,#share-summary,#share-compression')) {
          const b=el.getBoundingClientRect();if(!b.width)continue;
          if(b.x<0 || b.right>innerWidth || b.y<0 || b.bottom>innerHeight || el.scrollWidth>el.clientWidth+1)failures.push(el.id);
        }
        return failures;
      });
      assert.deepEqual(overflow,[],width+'x'+height);
    }
    async function panel(saved) {
      const page=await browser.newPage({viewport:{width:320,height:360}});
      page.setDefaultTimeout(6000);
      page.on('pageerror',e=>errors.push(e.message));
      const base='http://localhost:8732';
      await page.route(base+'/**',r=>r.fulfill({path:path.join(root,new URL(r.request().url()).pathname)}));
      await page.route(base+'/shared/**',r=>r.fulfill({path:path.join(dest, new URL(r.request().url()).pathname.slice(8))}));
      if(saved)await page.addInitScript(([key,value])=>localStorage.setItem(key,value),[Lib.key,JSON.stringify(saved)]);
      // Substitute the two native file dialogs. The real archive is read on a fresh profile.
      await page.exposeFunction('estimateRecords',(scope,library)=>transfer.describe(library,scope));
      await page.exposeFunction('moveRecords',async(scope,library,compat,links)=>{
        actualScope=scope;legacy=compat;references=links;
        if (scope) return transfer.pack(library,scope,file,{legacy:compat,references:links});
        const result=await transfer.unpack(file,dest,fn=>fn(library),{
          candidates:()=>Media.collect(library).map(item=>item.mediaPath),
          pickMissing:(count,names)=>page.evaluate(args=>window.pickMissing(...args),[count,names])
        });
        return {...result,library};
      });
      await page.addInitScript(([base,dest])=>window.addEventListener('DOMContentLoaded',()=>{
        CardBridge.describeShare=(scope,options)=>window.estimateRecords(scope,options.state);
        CardBridge.transferLibrary=async(scope,options)=>{
          options.progress(30);
          if (window.pauseShare) return new Promise((resolve,reject)=>{
            options.signal.addEventListener('abort',()=>reject(Error('abort')));
          });
          window.pickMissing=options.pickMissing;
          const result=await window.moveRecords(scope,CardLibraryPanel.getState(),options.legacy,options.references);
          if (!scope) CardLibraryPanel.commit(next=>Object.assign(next,result.library));
          return result;
        };
        CardBridge.mediaURL=file=>file.replace(dest,base+'/shared').replaceAll('\\','/');
      }),[base,dest]);
      await page.goto(base+'/index.html');
      return page;
    }
    const send=await panel(state);
    await send.click('#open-share');
    const main=send.getByRole('checkbox',{name:'Main',exact:true});
    const side=send.getByRole('checkbox',{name:'A',exact:true});
    assert.equal(await send.locator('.share-group').count(),2);
    assert.ok(await send.isDisabled('#share-export'));
    await send.locator('.share-group .share-name').last().click();
    assert.ok(await side.isChecked());
    assert.ok(!await main.isChecked());
    await send.waitForFunction(()=>document.getElementById('share-size').textContent.includes('素材 1点'));
    await main.check();
    await send.waitForFunction(()=>document.getElementById('share-size').textContent.includes('素材 2点'));
    assert.equal(await send.textContent('#share-note'),'2グループ · 演出 4件');
    await fits(send,320,360);
    await screenshot(send,'small');
    await fits(send,414,590);
    await send.mouse.move(2,4);
    if(process.env.SHARE_SCREEN)await send.screenshot({path:process.env.SHARE_SCREEN});
    await screenshot(send,'groups');
    await send.getByRole('button',{name:'Main の演出を表示'}).click();
    await send.getByRole('checkbox',{name:'進行トラッカー'}).uncheck();
    assert.ok(await main.evaluate(el=>el.indeterminate));
    assert.equal(await send.textContent('#share-note'),'2グループ · 演出 3件');
    await send.waitForFunction(()=>document.getElementById('share-size').textContent.includes('素材 2点'));
    await send.mouse.move(0,0);await screenshot(send,'expanded');
    await send.click('#share-all');
    assert.equal(await send.textContent('#share-note'),'2グループ · 演出 4件');
    assert.ok(await send.locator('#share-scope').isHidden());
    await send.click('#share-groups');
    assert.ok(await main.evaluate(el=>el.indeterminate));
    await fits(send,320,360);
    await send.getByRole('checkbox',{name:'4分割'}).uncheck();
    await send.evaluate(()=>window.pauseShare=true);
    await send.click('#share-export');
    await send.waitForSelector('#share-stop');
    await send.keyboard.press('Escape');
    assert.ok(await send.isVisible('#share-progress'));
    await send.click('#share-stop');
    await send.waitForFunction(()=>document.getElementById('share-message').textContent==='中止しました。');
    await send.evaluate(()=>window.pauseShare=false);
    await send.click('#share-export');
    await send.waitForFunction(()=>document.getElementById('share-message').textContent.includes('保存しました'));
    assert.deepEqual(actualScope,{groupIds:[group.id],presetIds:[state.presets[0].id]});
    assert.equal(legacy,false);
    assert.match(await send.textContent('#share-message'),/→.*削減/);
    assert.equal((await fs.readFile(file)).subarray(0,6).toString(),'NOLAB2');
    await fs.rename(file,file+'.active');
    // The compatibility switch creates a legacy archive, without changing the next share.
    await send.click('#share-close'); await send.click('#open-share');
    await send.click('#share-all');
    assert.ok(await send.locator('#share-format [value=references]').isDisabled());
    await send.selectOption('#share-format','legacy');
    assert.match(await send.textContent('#share-format-hint'),/v0.37/);
    await send.click('#share-export');
    await send.waitForFunction(()=>document.getElementById('share-message').textContent.includes('保存しました'));
    assert.equal(actualScope,'all');
    assert.equal(legacy,true);
    assert.equal((await fs.readFile(file)).subarray(0,6).toString(),'NOLAB1');
    await fs.unlink(file); await fs.rename(file+'.active',file);
    await send.click('#share-close'); await send.click('#open-share');
    assert.equal(await send.inputValue('#share-format'),'lossless');
    await send.selectOption('#share-format','references');
    await send.click('#share-all');assert.equal(await send.inputValue('#share-format'),'lossless');
    await send.click('#share-groups');assert.equal(await send.inputValue('#share-format'),'references');
    await main.check();
    await send.waitForFunction(()=>document.getElementById('share-size').textContent==='照合対象 2点');
    await fits(send,320,360);
    await screenshot(send,'links');
    await fs.rename(file,file+'.with-media');
    await send.click('#share-export');
    await send.waitForFunction(()=>document.getElementById('share-message').textContent.includes('設定のみを保存しました'));
    assert.equal(references,true);
    assert.ok((await fs.stat(file)).size < (await fs.stat(file+'.with-media')).size);
    await fs.rename(file,file+'.settings');await fs.rename(file+'.with-media',file);
    await send.keyboard.press('Escape');
    assert.deepEqual(await send.evaluate(()=>CardLibraryPanel.getState()),state);
    await send.close();
    await fs.rm(source,{recursive:true});
    const receive=await panel();
    await receive.click('#open-share');
    assert.ok(await receive.isDisabled('#share-export'));
    await receive.click('#share-import');
    await receive.waitForFunction(()=>document.getElementById('share-message').textContent.includes('追加しました'));
    await receive.click('#share-close');
    await fs.unlink(file);
    const imported=await receive.evaluate(()=>CardLibraryPanel.getState());
    assert.deepEqual(imported.groups.map(g=>g.name),['Main','A']);
    assert.deepEqual(imported.presets.map(p=>p.name),['テスト動画','画像を強調']);
    assert.equal(imported.presets[1].groupId,imported.groups[1].id);
    assert.equal(imported.presets[0].project.cards[0].mediaPath,imported.presets[1].project.cards[0].mediaPath);
    await receive.click('[data-open-preset]');
    await receive.waitForFunction(()=>!CardPanel.isMediaPending() && document.querySelector('[data-thumb] img')?.naturalWidth);
    const cards=await receive.evaluate(()=>CardPanel.getProject().cards);
    assert.equal(cards[0].mediaX,-36);
    assert.equal(cards[0].mediaScale,150);
    assert.ok(cards.every(c=>c.mediaPath.startsWith(dest)));
    assert.equal(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width','-of','csv=p=0',cards[1].mediaPath],{encoding:'utf8'}).trim(),'200');
    await receive.reload();
    assert.equal(await receive.locator('[data-open-preset]').count(),1);
    // Import settings by matching previously transferred originals, with no new copies.
    await fs.rename(file+'.settings',file);
    const folders=await fs.readdir(dest);
    await receive.click('#open-share');
    await receive.click('#share-import');
    await receive.waitForFunction(()=>document.getElementById('share-message').textContent.includes('受信側の素材 2点'));
    const linked=await receive.evaluate(()=>CardLibraryPanel.getState());
    assert.deepEqual(linked.presets.slice(-3).map(p=>p.name),['テスト動画 (2)','進行トラッカー','4分割']);
    assert.equal(linked.presets[2].project.cards[1].mediaPath,cards[1].mediaPath);
    await receive.close();
    // A new panel has no matching library. Cancel the first selection, then choose in two passes.
    const clean=await panel();
    await clean.click('#open-share');
    await clean.evaluate(paths=>{
      window.paths=paths;
      window.prompts=[];
      window.confirm=text=>{window.prompts.push(text);return window.prompts.length!==1;};
      CardBridge.pickMedia=async multi=>multi && [{path:window.paths.shift()}];
    },cards.map(c=>c.mediaPath));
    await clean.click('#share-import');
    await clean.waitForFunction(()=>document.getElementById('share-message').textContent.includes('中止'));
    assert.deepEqual(await clean.evaluate(()=>CardLibraryPanel.getState()),Lib.create());
    await clean.click('#share-import');
    await clean.waitForFunction(()=>document.getElementById('share-message').textContent.includes('受信側の素材 2点'));
    const prompts=await clean.evaluate(()=>window.prompts);
    assert.equal(prompts.length,3);
    assert.match(prompts[1],/画像.png/);
    assert.match(prompts[2],/動画.mp4/);
    assert.deepEqual((await clean.evaluate(()=>CardLibraryPanel.getState())).presets[0].project.cards,cards);
    assert.deepEqual(await fs.readdir(dest),folders);
    await clean.close();
    const full=Lib.create();
    for(let i=0;i<25;i++){
      const g=Lib.addGroup(full,'とても長い名前のグループ'.repeat(3)+i);
      Lib.savePreset(full,{groupId:g.id,name:'紹介'.repeat(18),project:Model.createProject('pips')});
    }
    const many=await panel(full);
    await many.click('#open-share');
    await many.locator('.share-group').last().click();
    await many.locator('.share-expand').last().click();
    assert.ok(await many.locator('.share-item').evaluate(item=>{
      const row=item.getBoundingClientRect(), list=document.querySelector('#share-scope').getBoundingClientRect();
      return row.top>=list.top && row.bottom<=list.bottom+1;
    }));
    await many.locator('.share-item').click();
    assert.ok(await many.isDisabled('#share-export'));
    await fits(many,320,360);
    await fits(many,480,720);
    await many.close();
    const placements=Lib.create();
    Media.register(placements,[{type:'image',path:cards[0].mediaPath,name:'画像.png'}]);
    const assets=await panel(placements);
    await assets.click('#open-share');
    assert.ok(await assets.isHidden('#share-mode'));
    assert.ok(await assets.isEnabled('#share-export'));
    assert.ok(await assets.locator('#share-format [value=references]').isDisabled());
    await assets.waitForFunction(()=>document.getElementById('share-size').textContent.includes('素材 1点'));
    await fits(assets,320,360);
    await assets.close();
    Lib.savePreset(placements,{groupId:'main',name:'案内',project:Model.createProject('pips')});
    const single=await panel(placements);
    await single.click('#open-share');
    const only=single.getByRole('checkbox',{name:'Main',exact:true});
    assert.ok(await only.isChecked());
    await only.press('Space');
    assert.ok(await single.isDisabled('#share-export'));
    await single.keyboard.press('Escape');
    assert.ok(await single.isHidden('#share-dialog'));
    assert.deepEqual(errors,[]);
    console.log('Group checkboxes, 25 groups, partial selection, byte estimates, cancel, v1 export, v2 restore, verified local reuse, PNG/MP4 and placement on independent 320px panels passed.');
  } finally {
    await browser.close();
    await fs.rm(work,{recursive:true,force:true});
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
