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
    await ui('[data-mystery=ratio]').selectOption('2:3');
    for(let i=0;i<4;i++){
      await ui('[data-mystery=itemIndex]').selectOption(String(i));
      await ui('[data-mystery=title]').fill('素材'+(i+1));
      await ui('[data-mystery=description]').fill('カード'+(i+1)+'の説明');
    }
    await ui('[data-mystery=itemIndex]').selectOption('4');
    await ui('[data-mystery=title]').fill('風の石');
    await ui('[data-mystery=titleFont]').fill('DejaVu Serif');
    await ui('[data-mystery=descriptionFont]').fill('DejaVu Sans Mono');
    await ui('[data-mystery=description]').fill('昨日の風を\n閉じ込めた石。');
    const cues=[3.5,.75,2.25,.75,0];
    for (let i=0;i<5;i++) {
      const input=ui('[data-open-slot="'+i+'"]');
      await input.fill(String(cues[i]));await input.press('Tab');
    }
    await ui('[data-mystery=revealAt]').fill('6.7'); await ui('[data-mystery=revealAt]').press('Tab');
    await ui('#preview-mystery-item').click();
    assert.ok(await ui('#pane-preview').isVisible());
    const item=await ui('#preview').evaluate(el=>el.toDataURL());
    assert.equal((await state()).mystery.revealAt,6.7);
    await ui('#scrub').evaluate(el=>{el.value=2;el.dispatchEvent(new Event('input'));});
    assert.notEqual(await ui('#preview').evaluate(el=>el.toDataURL()),item);
    await ui('[aria-controls="pane-settings"]').click();
    await ui('#flip-now').click();
    assert.equal((await state()).mystery.openAt[0],2.5);
    await ui('[data-open-slot="1"]').fill('11.35');await ui('[data-open-slot="1"]').press('Tab');
    assert.equal((await state()).mystery.revealAt,14.55);
    assert.equal((await state()).duration,15.05);
    await ui('[data-setting="duration"]').fill('2');await ui('[data-setting="duration"]').press('Tab');
    assert.equal((await state()).duration,15.05);
    await page.keyboard.press('Control+s'); await ui('#preset-name').fill('オープニング');
    await ui('#save-dialog [type=submit]').click();
    await ui('[data-open-preset]').first().click();
    const saved=(await state()).mystery;
    assert.equal(saved.ratio,'2:3'); assert.equal(saved.intros[4].title,'風の石'); assert.equal(saved.itemIndex,4);
    assert.equal(saved.intros[4].description,'昨日の風を\n閉じ込めた石。'); assert.equal(saved.revealAt,14.55);assert.deepEqual(saved.openAt,[2.5,13.85,4.75,3.25,2.5]);
    await ui('[aria-controls="pane-settings"]').click();
    for(let i=0;i<5;i++){
      await ui('[data-mystery=itemIndex]').selectOption(String(i));
      assert.equal(await ui('#mystery-intro-label').textContent(),(i+1)+'枚目の紹介文');
      assert.equal(await ui('[data-mystery=titleFont]').inputValue(),i===4?'DejaVu Serif':'');
      assert.equal(await ui('[data-mystery=descriptionFont]').inputValue(),i===4?'DejaVu Sans Mono':'');
      assert.equal(await ui('[data-mystery=description]').inputValue(),i===4?'昨日の風を\n閉じ込めた石。':'カード'+(i+1)+'の説明');
    }
    await ui('[aria-controls="pane-media"]').click();
    await ui('[data-media]').last().click();
    await ui('#media-input').setInputFiles(path.join(root,'examples/media/boss.png'));
    await page.waitForFunction(()=>document.querySelectorAll('[data-thumb] img').length===1 && !CardPanel.isMediaPending());
    await ui('[aria-controls="pane-settings"]').click();
    await ui('#preview-mystery-item').click();
    assert.notEqual(await ui('#preview').evaluate(el=>el.toDataURL()),item);
    assert.deepEqual(errors,[]);
    console.log('360px panel: independent/simultaneous cues, playhead capture, timing extension, seek, media, save and reopen OK');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
