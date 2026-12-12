'use strict';
const {chromium} = require('playwright');
const path = require('node:path'), os=require('node:os'), fs=require('node:fs/promises');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const root = path.resolve(process.argv[2] || path.join(__dirname,'..'));
const Lib = require(path.join(root,'js/library')), Model = require(path.join(root,'js/model'));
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
    const errors=[];
    async function panel(saved) {
      const page=await browser.newPage({viewport:{width:320,height:360}});
      page.setDefaultTimeout(6000);
      page.on('pageerror',e=>errors.push(e.message));
      const base='http://localhost:8732';
      await page.route(base+'/**',r=>r.fulfill({path:path.join(root,new URL(r.request().url()).pathname)}));
      await page.route(base+'/shared/**',r=>r.fulfill({path:path.join(dest, new URL(r.request().url()).pathname.slice(8))}));
      if(saved)await page.addInitScript(([key,value])=>localStorage.setItem(key,value),[Lib.key,JSON.stringify(saved)]);
      await page.goto(base+'/index.html');
      // Substitute the two native file dialogs. The real archive is read on a fresh profile.
      await page.exposeFunction('moveRecords',async(scope,library)=>{
        if (scope) return transfer.pack(library,scope,file);
        const result=await transfer.unpack(file,dest,fn=>fn(library));
        return {...result,library};
      });
      await page.evaluate(([base,dest])=>{
        CardBridge.transferLibrary=async(scope,options)=>{
          options.progress(30);
          const result=await window.moveRecords(scope,CardLibraryPanel.getState());
          if (!scope) CardLibraryPanel.commit(next=>Object.assign(next,result.library));
          return result;
        };
        CardBridge.mediaURL=file=>file.replace(dest,base+'/shared').replaceAll('\\','/');
      },[base,dest]);
      return page;
    }
    const send=await panel(state);
    await send.click('#open-share');
    assert.equal(await send.locator('#share-scope option').count(),3);
    const box=await send.locator('#share-import').boundingBox();
    assert.ok(box.x>=0 && box.x+box.width<=320 && box.y+box.height<=360);
    if(process.env.SHARE_SCREEN) await send.screenshot({path:process.env.SHARE_SCREEN});
    await send.selectOption('#share-scope','preset:'+state.presets[0].id);
    await send.click('#share-export');
    await send.waitForFunction(()=>document.getElementById('share-message').textContent.includes('保存しました'));
    await send.close();
    await fs.rm(source,{recursive:true});
    const receive=await panel();
    await receive.click('#open-share');
    assert.ok(await receive.isDisabled('#share-export'));
    await receive.click('#share-import');
    await receive.waitForFunction(()=>document.getElementById('share-message').textContent.includes('追加しました'));
    await receive.click('#share-close');
    await fs.unlink(file);
    await receive.click('[data-open-preset]');
    await receive.waitForFunction(()=>!CardPanel.isMediaPending() && document.querySelector('[data-thumb] img')?.naturalWidth);
    const cards=await receive.evaluate(()=>CardPanel.getProject().cards);
    assert.equal(cards[0].mediaX,-36);
    assert.equal(cards[0].mediaScale,150);
    assert.ok(cards.every(c=>c.mediaPath.startsWith(dest)));
    assert.equal(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width','-of','csv=p=0',cards[1].mediaPath],{encoding:'utf8'}).trim(),'200');
    await receive.reload();
    assert.equal(await receive.locator('[data-open-preset]').count(),1);
    assert.deepEqual(errors,[]);
    console.log('Shared PNG and MP4, restored media and saved placement across independent 320px panels.');
  } finally {
    await browser.close();
    await fs.rm(work,{recursive:true,force:true});
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
