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
    assert.ok(await ui('#channel-template-count').isVisible());
    assert.equal(Number(await ui('#channel-template-count').innerText()),await ui('[data-template-mode]').count());
    await ui('#empty-open-templates').click();await ui('#template-pips').click();
    assert.ok(await ui('#pane-preview').isVisible());assert.equal(await ui('#tab-media').isVisible(),false);
    await ui('[aria-controls="pane-settings"]').click();
    await ui('[data-pip=titleFont]').fill('DejaVu Serif');
    await ui('[data-pip=subtitleFont]').fill('DejaVu Sans Mono');
    await ui('#pip-label-slot').selectOption('5');
    await ui('#pip-label-text').fill('決勝');
    await ui('[data-pip-label=font]').fill('Meiryo');
    await ui('[data-pip=title]').fill('進捗');await ui('[data-pip=count]').fill('4');await ui('[data-pip=count]').press('Tab');
    await ui('[data-pip=interval]').fill('.8');await ui('[data-pip=interval]').press('Tab');
    await page.keyboard.press('Control+s');await ui('#preset-name').fill('進捗');await ui('#save-dialog [type=submit]').click();
    await ui('[data-open-preset]').first().click();
    const p=await state();assert.equal(p.mode,'pips');assert.equal(p.pips.title,'進捗');assert.equal(p.pips.count,4);assert.equal(p.pips.interval,.8);
    assert.equal(p.pips.titleFont,'DejaVu Serif');assert.equal(p.pips.subtitleFont,'DejaVu Sans Mono');
    await ui('[aria-controls="pane-settings"]').click();
    await ui('[data-pip=count]').fill('6');await ui('[data-pip=count]').press('Tab');
    await ui('#pip-label-slot').selectOption('5');
    assert.equal(await ui('#pip-label-text').inputValue(),'決勝');assert.equal(await ui('[data-pip-label=font]').inputValue(),'Meiryo');
    await ui('#pip-label-slot').selectOption('0');assert.equal(await ui('#pip-label-text').inputValue(),'P1');
    assert.deepEqual(errors,[]);console.log('Tracker template opens, edits and persists in compact panel.');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
