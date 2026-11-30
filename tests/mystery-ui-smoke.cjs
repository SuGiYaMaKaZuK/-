'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');
const root = path.resolve(process.argv[2] || path.join(__dirname,'..'));
(async () => {
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',args:['--no-sandbox']});
  try {
    const page=await browser.newPage({viewport:{width:360,height:640}});
    const errors=[]; page.on('pageerror',e=>errors.push(e.message));
    const ui=s=>page.locator(s);
    const state=()=>page.evaluate(()=>CardPanel.getProject());
    const base='http://127.0.0.1:8199';
    await page.route(base+'/**',route=>{
      const file=path.resolve(root,'.'+new URL(route.request().url()).pathname);
      return file.startsWith(root+path.sep) ? route.fulfill({path:file}) : route.abort();
    });
    await page.goto(base+'/index.html');
    await ui('#empty-open-templates').click(); await ui('#template-mystery').click();
    assert.equal(await ui('[data-select]').count(),5);
    await ui('[aria-controls="pane-settings"]').click();
    await ui('[data-mystery=itemIndex]').selectOption('4');
    await ui('[data-mystery=title]').fill('風の石');
    await ui('[data-mystery=description]').fill('昨日の風を\n閉じ込めた石。');
    await ui('[data-mystery=revealAt]').fill('4.2'); await ui('[data-mystery=revealAt]').press('Tab');
    await ui('#preview-mystery-item').click();
    assert.ok(await ui('#pane-preview').isVisible());
    const item=await ui('#preview').evaluate(el=>el.toDataURL());
    assert.equal((await state()).mystery.revealAt,4.2);
    await ui('#scrub').evaluate(el=>{el.value=2;el.dispatchEvent(new Event('input'));});
    assert.notEqual(await ui('#preview').evaluate(el=>el.toDataURL()),item);
    await page.keyboard.press('Control+s'); await ui('#preset-name').fill('オープニング');
    await ui('#save-dialog [type=submit]').click();
    await ui('[data-open-preset]').first().click();
    const saved=(await state()).mystery;
    assert.equal(saved.title,'風の石'); assert.equal(saved.itemIndex,4);
    assert.equal(saved.description,'昨日の風を\n閉じ込めた石。'); assert.equal(saved.revealAt,4.2);
    await ui('[aria-controls="pane-media"]').click();
    await ui('[data-media]').last().click();
    await ui('#media-input').setInputFiles(path.join(root,'examples/media/boss.png'));
    await page.waitForFunction(()=>document.querySelectorAll('[data-thumb] img').length===1 && !CardPanel.isMediaPending());
    await ui('[aria-controls="pane-settings"]').click();
    await ui('#preview-mystery-item').click();
    assert.notEqual(await ui('#preview').evaluate(el=>el.toDataURL()),item);
    assert.deepEqual(errors,[]);
    console.log('360px panel: five slots, settings, jump, seek, save and reopen OK');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
