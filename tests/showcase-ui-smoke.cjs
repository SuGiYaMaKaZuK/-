'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('playwright');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',args:['--no-sandbox']});
 try {
  const page=await browser.newPage({viewport:{width:360,height:640}}),ui=s=>page.locator(s),errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  const base='http://127.0.0.1:8282';
  await page.route(base+'/**',route=>{
    const file=path.resolve(root,'.'+new URL(route.request().url()).pathname);
    return file.startsWith(root+path.sep)?route.fulfill({path:file}):route.abort();
  });
  await page.goto(base+'/index.html');await ui('#empty-open-templates').click();
  assert.equal(await ui('#channel-template-count').textContent(),String(await ui('[data-template-mode]').count()));
  await ui('#template-showcase').click();assert.equal(await ui('[data-media]').count(),1);
  await ui('[data-media]').click();await ui('#media-input').setInputFiles(path.join(root,'examples/media/quest.png'));
  await page.waitForFunction(()=>document.querySelector('[data-thumb] img') && !CardPanel.isMediaPending());
  await ui('#tab-settings').click();
  const settings={name:'星の結晶',nameFont:'Yu Mincho',rarity:'伝説',rarityFont:'Meiryo'};
  for(const [key,value] of Object.entries(settings))await ui('[data-showcase="'+key+'"]').fill(value);
  for(let i=0;i<3;i++){
    await ui('[data-showcase-row="'+i+'"][data-row-field=text]').fill(i===1?'':'説明'+(i+1));
    await ui('[data-showcase-row="'+i+'"][data-row-field=font]').fill(i===2?'Yu Mincho':'Meiryo');
  }
  const detail=ui('[data-showcase-row="0"][data-row-field=text]');
  await detail.focus();await detail.press('End');await detail.press('Enter');await detail.press('Enter');
  await page.keyboard.insertText('次の段落');
  assert.equal(await detail.inputValue(),'説明1\n\n次の段落');
  await page.keyboard.press('Control+s');await ui('#preset-name').fill('結晶の紹介');await ui('#save-dialog [type=submit]').click();
  await page.reload();await ui('[data-open-preset]').first().click();await ui('#tab-settings').click();
  for(const [key,value] of Object.entries(settings))assert.equal(await ui('[data-showcase="'+key+'"]').inputValue(),value);
  assert.equal(await detail.inputValue(),'説明1\n\n次の段落');
  assert.equal(await ui('[data-showcase-row="1"][data-row-field=text]').inputValue(),'');
  assert.equal(await ui('[data-showcase-row="2"][data-row-field=font]').inputValue(),'Yu Mincho');
  assert.deepEqual(errors,[]);console.log('Showcase compact panel: template count, media selection, text, fonts, save and reopen checked.');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
