'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('playwright');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',args:['--no-sandbox']});
  try{
    const page=await browser.newPage({viewport:{width:360,height:640}}),ui=s=>page.locator(s),errors=[];
    page.on('pageerror',error=>errors.push(error.message));page.setDefaultTimeout(7000);
    const base='http://127.0.0.1:8282';
    await page.route(base+'/**',route=>{
      const file=path.resolve(root,'.'+new URL(route.request().url()).pathname);
      return file.startsWith(root+path.sep)?route.fulfill({path:file}):route.abort();
    });
    // Use real images with a stable Windows-like location in the simulated CEP picker.
    async function connect(){await page.evaluate(()=>{
      CardBridge.mediaURL=p=>location.origin+'/examples/media/'+p.split('/').pop();
      CardBridge.hasHost=true;
      CardBridge.pickMedia=async()=>({path:'C:/素材/'+window.nextPicture+'.png',type:'image',name:window.nextPicture});
    });}
    await page.goto(base+'/index.html');await connect();await ui('#empty-open-templates').click();
    assert.equal(await ui('#channel-template-count').textContent(),String(await ui('[data-template-mode]').count()));
    await ui('#template-gallery').click();assert.equal(await ui('[data-media]').count(),3);
    async function pick(i,name){
      await page.evaluate(value=>{window.nextPicture=value;},name);await ui('[data-media]').nth(i).click();
      await page.waitForFunction(()=>!CardPanel.isMediaPending());
    }
    for(const [i,name] of ['boss','treasure','quest'].entries())await pick(i,name);
    await ui('#tab-settings').click();
    for(let i=0;i<3;i++){
      await ui('#gallery-caption-'+i).fill(['最初の説明','中央の画像\n二行目',''][i]);
      await ui('#gallery-font-'+i).fill(['Meiryo','Yu Mincho','Arial'][i]);
    }
    await ui('#gallery-footer').fill('全体の説明');await ui('#gallery-footer-font').fill('Meiryo');
    await ui('#tab-media').click();await pick(1,'portal');
    await page.keyboard.press('Control+s');await ui('#preset-name').fill('手順紹介');await ui('#save-dialog [type=submit]').click();
    await page.reload();await connect();await ui('[data-open-preset]').first().click();await ui('#tab-settings').click();
    assert.deepEqual(await ui('[data-gallery-field=description]').evaluateAll(inputs=>inputs.map(x=>x.value)),['最初の説明','中央の画像\n二行目','']);
    assert.deepEqual(await ui('[data-gallery-field=descriptionFont]').evaluateAll(inputs=>inputs.map(x=>x.value)),['Meiryo','Yu Mincho','Arial']);
    assert.equal(await ui('#gallery-footer').inputValue(),'全体の説明');assert.equal(await ui('#gallery-footer-font').inputValue(),'Meiryo');
    assert.deepEqual(await page.evaluate(()=>CardPanel.getProject().cards.map(c=>c.mediaPath)),['C:/素材/boss.png','C:/素材/portal.png','C:/素材/quest.png']);
    assert.deepEqual(errors,[]);console.log('Three real images, replacement, independent captions/fonts and reopening the saved gallery verified in the compact panel.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
