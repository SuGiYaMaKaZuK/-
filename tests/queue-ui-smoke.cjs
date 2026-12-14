'use strict';
const path=require('node:path'),fs=require('node:fs/promises'),os=require('node:os');
const assert=require('node:assert/strict');
require('./studio-browser.cjs')(async({page,root,shot})=>{
  const queue=require(path.join(root,'js/movie-queue'));
  const jobs=[],parent=await fs.mkdtemp(path.join(os.tmpdir(),'一括テスト-'));
  let ac,scenario='';
  try {
    await page.exposeFunction('startBatch',async(items,importAfter)=>{
      ac=new AbortController();
      const events=[];
      jobs.push({items,events,importAfter});
      if(scenario==='dialog')return null;
      const result=await queue.run(items,parent,async(p,output,progress)=>{
        progress(.46);
        await Promise.all(events);
        if(p.mode==='cards' && scenario==='fail')throw new Error('元の画像がありません。');
        if(p.mode==='timer' && scenario==='stop'){
          if(!ac.signal.aborted)await new Promise(resolve=>ac.signal.addEventListener('abort',resolve,{once:true}));
          throw new Error('cancel');
        }
        await fs.writeFile(output,p.mode);
        return {outputPath:output,imported:importAfter};
      },{signal:ac.signal,importAfter,onUpdate:e=>events.push(page.evaluate(data=>window.batchUpdate(data),e))});
      await Promise.all(events);return result;
    });
    await page.exposeFunction('stopBatch',()=>ac.abort());
    const second=await page.evaluate(()=>{
      CardBridge.renderBatch=(records,options)=>{
        window.batchUpdate=options.onUpdate;
        return window.startBatch(records,options.importAfter);
      };
      CardBridge.cancelRender=()=>window.stopBatch();
      CardBridge.openOutputFolder=file=>{window.revealed=file;};
      let other;
      CardLibraryPanel.commit(state=>{
        other=CardLibrary.addGroup(state,'A').id;
        CardLibrary.savePreset(state,{groupId:other,name:'本編',project:CardModel.createProject('ranking')});
        ['cards','timer','stinger','captions'].forEach((mode,i)=>CardLibrary.savePreset(state,{
          groupId:'main',name:['カード演出','残り5秒','次の試合へ','解説字幕'][i],project:CardModel.createProject(mode)
        }));
      });
      return other;
    });
    const selected=()=>page.locator('.queue-row input:checked').count();
    const run=async kind=>{
      scenario=kind;
      await page.click('#queue-start');
      if(kind!=='stop')await page.waitForSelector('#queue-cancel',{state:'hidden'});
    };
    await page.fill('#main-search','字幕');await page.click('#queue-open');
    assert.equal(await selected(),1);
    await page.selectOption('#queue-group',second);
    assert.equal(await page.locator('.queue-row').count(),1);
    await page.selectOption('#queue-group','main');
    assert.equal(await selected(),4);
    for(const [width,height] of [[320,360],[420,540],[940,580]]){
      await page.setViewportSize({width,height});
      const overflow=await page.locator('#queue-dialog').evaluate(e=>[e.scrollWidth-e.clientWidth,e.scrollHeight-e.clientHeight]);
      assert.deepEqual(overflow,[0,0]);
      await shot('queue-'+width);
    }
    await page.click('#queue-all');assert.equal(await selected(),0);
    assert.ok(await page.isDisabled('#queue-start'));
    await page.click('#queue-all');await run('dialog');assert.equal(await selected(),4);
    await page.uncheck('#queue-import');await run('fail');
    assert.equal(jobs.at(-1).importAfter,false);
    assert.equal(await selected(),1);
    assert.equal(await page.locator('.queue-row[data-state=done]').count(),3);
    assert.match(await page.innerText('#queue-items'),/元の画像/);
    await shot('queue-issue');
    await page.click('#queue-folder');assert.match(await page.evaluate(()=>window.revealed),/\.mov$/);
    await run('success');assert.equal(jobs.at(-1).items.length,1);assert.equal(await selected(),0);
    await page.check('#queue-all');await run('stop');
    await page.waitForFunction(()=>document.getElementById('queue-note').textContent.includes('2 / 4'));
    await page.keyboard.press('Escape');assert.ok(await page.isVisible('#queue-dialog'));
    await page.click('#queue-cancel');await page.waitForSelector('#queue-cancel',{state:'hidden'});
    assert.equal(await selected(),3);assert.match(await page.innerText('#queue-note'),/中止.*1件保存/);
    await page.click('#queue-close');
    await page.setViewportSize({width:320,height:360});await shot('queue-toolbar');
    assert.ok(await page.locator('#queue-open').isVisible());
    assert.equal(await page.locator('.gallery-heading').evaluate(e=>e.scrollWidth-e.clientWidth),0);
    console.log('Queue UI, real queue runner, filtered selection, group, import toggle, error/retry, cancel and compact layout passed');
  } finally {if(ac)ac.abort();await fs.rm(parent,{recursive:true,force:true});}
}).catch(e=>{console.error(e);process.exitCode=1;});
