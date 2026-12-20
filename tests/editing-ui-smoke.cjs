/* Optional browser check: node tests/ui-smoke.cjs.
   Requires Playwright + Chromium; the Premiere extension itself has no npm dependencies. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),scratch=fs.mkdtempSync(path.join(os.tmpdir(),'card-reveal-ui-'));
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.mp4':'video/mp4'};
const server=http.createServer((request,response)=>{
  const raw=request.url.split('?')[0],filename=path.resolve(root,'.'+decodeURIComponent(raw==='/'?'/index.html':raw));
  if(!filename.startsWith(root+path.sep)){response.writeHead(403).end();return;}
  fs.readFile(filename,(error,body)=>{if(error){response.writeHead(404).end();return;}response.setHeader('Content-Type',mime[path.extname(filename)] || 'application/octet-stream');response.end(body);});
});
// A red/blue PNG with known pixels verifies actual preview movement, not just field values.
function fixturePNG(){
  const zlib=require('node:zlib'),width=64,height=64;
  function crc(buffer){let value=0xffffffff;for(const byte of buffer){value^=byte;for(let i=0;i<8;i++)value=(value>>>1)^((value&1)?0xedb88320:0);}return (value^0xffffffff)>>>0;}
  function chunk(type,bytes){const kind=Buffer.from(type),length=Buffer.alloc(4),checksum=Buffer.alloc(4);length.writeUInt32BE(bytes.length);checksum.writeUInt32BE(crc(Buffer.concat([kind,bytes])));return Buffer.concat([length,kind,bytes,checksum]);}
  const header=Buffer.alloc(13);header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);header[8]=8;header[9]=6;
  const rows=Buffer.alloc(height*(1+width*4));for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=y*(1+width*4)+1+x*4;rows[i]=x<32?240:20;rows[i+1]=20;rows[i+2]=x<32?20:240;rows[i+3]=255;}
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);
}
const Model=require('../js/model'),Lib=require('../js/library');

let browser;
async function fill(page,selector,value){await page.locator(selector).fill(String(value));await page.locator(selector).blur();}
async function project(page){return page.evaluate(()=>JSON.parse(JSON.stringify(CardPanel.getProject())));}
async function library(page){return page.evaluate(()=>CardLibraryPanel.getState());}
async function save(page,name,groupId,copy=false){await page.locator(copy?'#save-copy':'#save-to-group').click();await page.locator('#preset-name').fill(name);if(groupId)await page.locator('#save-group').selectOption(groupId);await page.locator('#save-preset').click();await page.waitForFunction(()=>!document.getElementById('editor-dialog').open);}
async function openPreset(page,name){await page.getByRole('button',{name:name+'を編集',exact:true}).click();await page.waitForFunction(()=>document.getElementById('editor-dialog').open);}
async function closeEditor(page){await page.locator('#close-editor').click();if(await page.locator('#close-editor-dialog').isVisible())await page.locator('#discard-editor').click();await page.waitForFunction(()=>!document.getElementById('editor-dialog').open);}
async function openAssets(page){if(await page.locator('#assets-library-dialog').isVisible())return;if(!await page.locator('#open-assets-library').isVisible())await page.locator('#toggle-channel-sidebar').click();await page.locator('#open-assets-library').click();}
async function openTemplate(page,selector){if(!await page.locator(selector).isVisible()){await page.locator('#library-home-button').click();if(!await page.locator(selector).isVisible()){if(!await page.locator('#toggle-template-panel').isVisible())await page.locator('#toggle-channel-sidebar').click();await page.locator('#toggle-template-panel').click();}}await page.locator(selector).click();}

async function closeAssets(page){if(await page.locator('#assets-library-dialog').isVisible())await page.locator('[data-close-dialog="assets-library-dialog"]').click();}
async function pickFixture(page,index=0){await page.locator('[data-media]').nth(index).click();await page.locator('#media-input').setInputFiles({name:'position-test.png',mimeType:'image/png',buffer:fixturePNG()});await page.waitForFunction(()=>Array.from(document.querySelectorAll('[data-thumb] img')).some(img=>img.complete&&img.naturalWidth));}

(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const url='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1120,height:780}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.addInitScript(()=>{window.revokedURLs=[];var revoke=URL.revokeObjectURL;URL.revokeObjectURL=function(url){window.revokedURLs.push(url);return revoke.call(URL,url);};});
 await page.goto(url);await openTemplate(page,'#template-cards');assert.equal(await page.locator('#undo-edit').isDisabled(),true);
 const initial=await project(page);
 // Continuous source scaling is one undo step; centering keeps the chosen scale.
 await page.locator('#media-scale-slider').evaluate(el=>{for(const value of [120,150,180]){el.value=String(value);el.dispatchEvent(new Event('input',{bubbles:true}));}el.dispatchEvent(new Event('change',{bubbles:true}));});
 assert.equal((await project(page)).cards[0].mediaScale,180);await page.locator('#undo-edit').click();assert.deepEqual(await project(page),initial);await page.locator('#redo-edit').click();assert.equal((await project(page)).cards[0].mediaScale,180);
 await fill(page,'#media-x',33);await fill(page,'#media-y',-20);await page.locator('#center-media').click();assert.equal((await project(page)).cards[0].mediaScale,180);assert.equal((await project(page)).cards[0].mediaX,0);await page.locator('#undo-edit').click();assert.equal((await project(page)).cards[0].mediaX,33);assert.equal((await project(page)).cards[0].mediaY,-20);await page.locator('#redo-edit').click();
 // A drag consists of many pointer events but exactly one reversible operation. Shift holds one axis.
 const beforeDrag=await project(page),second=beforeDrag.cards[1],box=await page.locator('#preview').boundingBox(),cx=box.x+second.x/beforeDrag.width*box.width,cy=box.y+second.y/beforeDrag.height*box.height;
 await page.mouse.move(cx,cy);await page.keyboard.down('Shift');await page.mouse.down();await page.mouse.move(cx+35,cy+17,{steps:6});await page.mouse.up();await page.keyboard.up('Shift');
 assert.notEqual((await project(page)).cards[1].x,second.x);assert.equal((await project(page)).cards[1].y,second.y);await page.locator('#undo-edit').click();assert.deepEqual(await project(page),beforeDrag);
 // Nudge selected cards in output pixels, not preview pixels. Repeat keys merge; Space only changes playback.
 await page.locator('#preview').focus();await page.keyboard.press('ArrowRight');await page.keyboard.press('Shift+ArrowRight');assert.equal((await project(page)).cards[1].x,second.x+11);await page.keyboard.press('Control+z');assert.deepEqual(await project(page),beforeDrag);await page.keyboard.press('Control+y');assert.equal((await project(page)).cards[1].x,second.x+11);
 const beforePlay=await project(page);await page.keyboard.press('Space');assert.equal(await page.locator('#play').getAttribute('aria-label'),'一時停止');await page.keyboard.press('Space');assert.deepEqual(await project(page),beforePlay);
 // Text fields retain the browser's own text undo instead of stepping project history.
 await page.locator('#media-x').focus();await page.locator('#media-x').press('Control+a');await page.locator('#media-x').pressSequentially('123');await page.evaluate(()=>document.getElementById('status-text').textContent='入力欄を編集中');await page.locator('#media-x').press('Control+z');assert.equal(await page.locator('#status-text').textContent(),'入力欄を編集中');await page.locator('#media-x').blur();
 // Resizing cards and mode changes undo with their full settings and stable selection.
 const beforeCount=await project(page);await fill(page,'#card-count',5);assert.equal((await project(page)).cards.length,5);await page.locator('#undo-edit').click();assert.deepEqual(await project(page),beforeCount);await page.locator('#redo-edit').click();assert.equal((await project(page)).cards.length,5);
 await closeEditor(page);await openTemplate(page,'#template-trapezoid');const splitBefore=await project(page);await page.locator('#preview').focus();await page.keyboard.press('Shift+ArrowDown');assert.equal((await project(page)).cards[0].mediaY,splitBefore.cards[0].mediaY+10);await page.keyboard.press('Control+z');assert.deepEqual(await project(page),splitBefore);await page.keyboard.press('Control+Shift+z');assert.equal((await project(page)).cards[0].mediaY,splitBefore.cards[0].mediaY+10);await closeEditor(page);
 // History owns browser blob references until both undo and redo no longer need them.
 await openTemplate(page,'#template-cards');for(const name of ['first.png','second.png']){await page.locator('[data-media]').first().click();await page.locator('#media-input').setInputFiles({name,mimeType:'image/png',buffer:fixturePNG()});await page.waitForFunction(()=>document.querySelector('[data-thumb] img')?.complete);}
 const secondURL=await page.locator('[data-thumb] img').first().getAttribute('src');await page.locator('#undo-edit').click();await page.waitForFunction(()=>document.querySelector('[data-thumb] img')?.complete);assert.equal((await project(page)).cards[0].name,'first.png');const firstURL=await page.locator('[data-thumb] img').first().getAttribute('src');assert.notEqual(firstURL,secondURL);assert.equal(await page.evaluate(url=>revokedURLs.includes(url),secondURL),false,'redo source stays available');await page.locator('#redo-edit').click();await page.waitForFunction(()=>document.querySelector('[data-thumb] img')?.complete);assert.equal((await project(page)).cards[0].name,'second.png');await page.locator('#undo-edit').click();
 await page.locator('[data-media]').first().click();await page.locator('#media-input').setInputFiles({name:'third.png',mimeType:'image/png',buffer:fixturePNG()});await page.waitForFunction(()=>document.querySelector('[data-thumb] img')?.complete);assert.equal(await page.locator('#redo-edit').isDisabled(),true);assert.equal(await page.evaluate(url=>revokedURLs.includes(url),secondURL),true,'discarded redo source is released');assert.equal(await page.evaluate(url=>revokedURLs.includes(url),firstURL),false,'remaining undo source stays alive');await closeEditor(page);await openTemplate(page,'#template-highlight');assert.equal(await page.evaluate(url=>revokedURLs.includes(url),firstURL),true,'opening another draft clears its media history');assert.equal(await page.locator('#undo-edit').isDisabled(),true);
 // Async image auto-fit merges with source selection; undo restores shape/style and the previous media together.
 const emptyHighlight=await project(page);await pickFixture(page);const fitted=await project(page);assert.equal(fitted.highlight.width,864);await page.locator('#undo-edit').click();assert.deepEqual(await project(page),emptyHighlight);await page.locator('#redo-edit').click();await page.waitForFunction(()=>document.querySelector('[data-thumb] img')?.complete);assert.deepEqual(await project(page),fitted);
 const beforeLayer=await project(page);await page.locator('#add-layer').click();assert.equal((await project(page)).highlight.layers.length,beforeLayer.highlight.layers.length+1);await page.locator('#undo-edit').click();assert.deepEqual(await project(page),beforeLayer);await page.locator('#redo-edit').click();
 await page.locator('#highlight-shape').selectOption('polygon');await page.locator('#edit-polygon').click();await page.locator('#preview').focus();const poly=await project(page);await page.keyboard.press('ArrowRight');assert.ok((await project(page)).highlight.points[0].x>poly.highlight.points[0].x);await page.keyboard.press('Control+z');assert.deepEqual(await project(page),poly);
 // Saving does not erase undo; undoing to the saved baseline updates the visible save state.
 // Library status is painted on the next animation frame after an undo.
 await save(page,'戻せる保存','main');
 await openPreset(page,'戻せる保存');
 assert.equal(await page.locator('#undo-edit').isDisabled(),true);
 await fill(page,'#media-scale',145);
 await page.locator('#save-to-group').click();
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
 assert.equal(await page.locator('#editor-dirty').textContent(),'保存済み');
 await fill(page,'#media-scale',170);
 await page.locator('#undo-edit').click();
 assert.equal((await project(page)).cards[0].mediaScale,145);
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
 assert.equal(await page.locator('#editor-dirty').textContent(),'保存済み');
 await page.locator('#undo-edit').click();
 assert.equal((await project(page)).cards[0].mediaScale,100);
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
 assert.equal(await page.locator('#editor-dirty').textContent(),'未保存の変更');
 assert.equal((await library(page)).presets[0].project.cards[0].mediaScale,145);
 await closeEditor(page);
 // SABU explicitly offers keep/discard/save when closing a changed draft.
 const image='data:image/png;base64,'+fixturePNG().toString('base64');await page.evaluate(image=>{CardBridge.hasHost=true;CardBridge.mediaURL=()=>image;CardBridge.pickMedia=async()=>({path:'C:/素材/配置.png',type:'image',name:'配置.png',url:image});},image);
 await openAssets(page);await page.locator('#add-sabu').click();await page.locator('#choose-sabu-media').click();await page.waitForFunction(()=>!document.getElementById('save-sabu').disabled);await page.locator('#sabu-name').fill('配置の保存');await fill(page,'#sabu-scale',145);await fill(page,'#sabu-x',20);await page.locator('#save-sabu').click();await page.waitForFunction(()=>!document.getElementById('sabu-dialog').open);
 await page.locator('[data-sabu-edit]').click();await page.waitForFunction(()=>!document.getElementById('save-sabu').disabled);await fill(page,'#sabu-x',50);await page.locator('[data-close-dialog="sabu-dialog"]').click();assert.equal(await page.locator('#close-sabu-dialog').isVisible(),true);await page.locator('#keep-sabu-editing').click();assert.equal(await page.locator('#sabu-x').inputValue(),'50');await page.keyboard.press('Escape');await page.locator('#discard-sabu').click();assert.equal((await library(page)).assets[0].mediaX,20);
 await page.locator('[data-sabu-edit]').click();await page.waitForFunction(()=>!document.getElementById('save-sabu').disabled);await fill(page,'#sabu-x',60);await page.keyboard.press('Escape');await page.locator('#save-and-close-sabu').click();await page.waitForFunction(()=>!document.getElementById('sabu-dialog').open);assert.equal((await library(page)).assets[0].mediaX,60);
 await page.locator('[data-sabu-edit]').click();await page.waitForFunction(()=>!document.getElementById('save-sabu').disabled);await page.locator('#sabu-name').fill('');await page.keyboard.press('Escape');await page.locator('#save-and-close-sabu').click();assert.equal(await page.locator('#sabu-dialog').isVisible(),true);assert.equal(await page.locator('#close-sabu-dialog').isVisible(),false);assert.equal((await library(page)).assets[0].name,'配置の保存');await page.keyboard.press('Escape');await page.locator('#discard-sabu').click();
 // Concurrent changes cannot silently overwrite another saved placement.
 await page.locator('[data-sabu-edit]').click();await page.waitForFunction(()=>!document.getElementById('save-sabu').disabled);await fill(page,'#sabu-x',75);await page.evaluate(()=>{var state=JSON.parse(localStorage.getItem(CardLibrary.key));state.assets[0].mediaX=99;localStorage.setItem(CardLibrary.key,JSON.stringify(state));});await page.locator('#save-sabu').click();assert.match(await page.locator('#sabu-error').textContent(),/別の画面/);assert.equal(await page.locator('#sabu-x').inputValue(),'75');assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem(CardLibrary.key)).assets[0].mediaX),99);await page.keyboard.press('Escape');await page.locator('#discard-sabu').click();
 await closeAssets(page);
 // A captured but not yet saved placement is protected even if its fields were not edited.
 await openTemplate(page,'#template-cards');await page.locator('[data-media]').first().click();await page.waitForFunction(()=>CardPanel.getProject().cards[0].mediaPath==='C:/素材/配置.png');await page.locator('#open-sabu-picker').click();await page.locator('#capture-sabu').click();await page.waitForFunction(()=>!document.getElementById('save-sabu').disabled);await page.locator('[data-close-dialog="sabu-dialog"]').click();assert.equal(await page.locator('#close-sabu-dialog').isVisible(),true);await page.locator('#discard-sabu').click();await page.locator('[data-close-dialog="sabu-picker-dialog"]').click();await closeEditor(page);
 await openAssets(page);await page.locator('#add-sabu').click();await page.locator('[data-close-dialog="sabu-dialog"]').click();assert.equal(await page.locator('#sabu-dialog').isVisible(),false);assert.equal(await page.locator('#close-sabu-dialog').isVisible(),false,'an untouched empty form needs no discard prompt');
 await closeAssets(page);
 // Responsive controls and render locking remain reachable; Undo never touches the Premiere timeline.
 for(const width of [1120,420,384]){await page.setViewportSize({width,height:780});await openTemplate(page,'#template-cards');if(await page.locator('#editor-panes').isVisible())await page.locator('#tab-settings').click();await fill(page,'#media-scale',125);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);if(await page.locator('#editor-panes').isVisible())await page.locator('#tab-preview').click();const visible=await page.locator('#undo-edit').boundingBox();assert.ok(visible.x>=0&&visible.x+visible.width<=width);await page.locator('#undo-edit').click();assert.equal((await project(page)).cards[0].mediaScale,100);await closeEditor(page);}
 await openTemplate(page,'#template-cards');await page.locator('#tab-settings').click();await fill(page,'#media-scale',120);await page.evaluate(()=>{document.getElementById('render').disabled=false;CardBridge.render=async()=>new Promise(resolve=>window.completeRender=resolve);});await page.locator('#render').click();assert.equal(await page.locator('#undo-edit').isDisabled(),true);const locked=await project(page);await page.locator('#tab-preview').click();await page.locator('#preview').press('Control+z');assert.deepEqual(await project(page),locked);await page.evaluate(()=>window.completeRender(null));await page.waitForFunction(()=>!document.getElementById('undo-edit').disabled);await page.locator('#undo-edit').click();assert.equal((await project(page)).cards[0].mediaScale,100);
 assert.deepEqual(errors,[]);console.log('Editing UI passed: grouped undo/redo, drag/axis lock, exact-pixel keyboard movement/playback, source/blob lifecycle and async fit, mode/layers/cards, save baseline, SABU close/validation/concurrency, responsive layout and rendering locks.');
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{if(browser)await browser.close();server.close();fs.rmSync(scratch,{recursive:true,force:true});});
