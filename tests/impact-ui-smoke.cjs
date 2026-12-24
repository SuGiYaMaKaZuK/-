'use strict';
// Test the actual CEP HTML and scripts. Only the native file picker, media paths,
// and Premiere import call are substituted. Exercise FFmpeg in impact-render-smoke.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',args:['--no-sandbox']});
  try {
    const page=await browser.newPage({viewport:{width:1230,height:790}});
    const errors=[],base='http://127.0.0.1:8397';
    const ui=s=>page.locator(s),field=k=>ui('[data-impact="'+k+'"]');
    const state=()=>page.evaluate(()=>CardPanel.getProject());
    const jump=async id=>{
      await ui('[data-impact-jump="'+id+'"]').click();
      assert.equal(await ui('#impact-scene').inputValue(),id);
      assert.equal(await ui('[data-impact-jump="'+id+'"]').getAttribute('aria-pressed'),'true');
    };
    const change=async (el,value)=>{await el.fill(value);await el.press('Tab');};
    const capture=async name=>{
      if(!process.env.IMPACT_SHOTS)return;
      fs.mkdirSync(process.env.IMPACT_SHOTS,{recursive:true});
      await page.mouse.move(0,0);
      await page.evaluate(()=>document.fonts.ready.then(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(true)))));
      await page.screenshot({path:path.join(process.env.IMPACT_SHOTS,name+'.png')});
    };
    page.on('pageerror',e=>errors.push(e.stack));
    await page.route(base+'/**',route=>{
      const file=path.resolve(root,'.'+new URL(route.request().url()).pathname);
      if(file===path.join(root,'js','bridge.js')){
        const shim=()=>{
          const a=document.createElement('canvas');a.width=180;a.height=90;
          const c=a.getContext('2d');c.fillStyle='#1db357';c.fillRect(0,0,a.width,a.height);
          const url=a.toDataURL();
          CardBridge.hasHost=true;
          CardBridge.mediaURL=()=>url;
          CardBridge.droppedMedia=()=>({type:'image',path:'D:/art/新作.png',name:'新作.png',url});
          CardBridge.pickMedia=async()=>({type:'image',path:'D:/art/背景.png',name:'背景.png',url});
          CardBridge.render=(project,progress)=>new Promise(done=>{
            window.rendered=JSON.parse(JSON.stringify(project));progress(.61);
            window.finishMovie=()=>done({outputPath:'intro.mov',imported:true});
          });
        };
        return route.fulfill({contentType:'application/javascript',body:fs.readFileSync(file,'utf8')+'\n('+shim+')();'});
      }
      return file.startsWith(root+path.sep)?route.fulfill({path:file}):route.abort();
    });
    await page.goto(base+'/index.html',{timeout:60000});
    assert.equal(await ui('#channel-template-count').innerText(),'14');
    await ui('#empty-open-templates').click();
    await page.waitForFunction(()=>{
      const thumb=document.getElementById('impact-thumbnail');
      return thumb.getContext('2d').getImageData(10,10,1,1).data[3]>200;
    });
    await ui('#template-impact').click();
    assert.deepEqual(errors,[]);
    assert.equal((await state()).mode,'impact');
    await page.waitForFunction(()=>CardBridge.impactFontReady);
    const builtin='851チカラヅヨク-かなA';
    assert.equal((await state()).impact.titleFont,builtin);
    assert.equal(await ui('#impact-font').inputValue(),builtin);
    const glyphs=await page.evaluate(()=>{
      const c=document.createElement('canvas').getContext('2d');
      c.font=CardImpact.titleFace('',194);
      return [document.fonts.check(c.font,'パ'),c.measureText('人の編集を').width,
        c.measureText('丸パクリしたい!!').width,c.measureText('髙').actualBoundingBoxRight];
    });
    assert.ok(glyphs[0] && Math.abs(glyphs[1]-894.79)<1 && Math.abs(glyphs[2]-1248.12)<1);
    assert.ok(glyphs[3]>100,'unmapped kanji must use another font, not an empty glyph');
    assert.equal(await ui('#impact-parts button').count(),6);
    assert.equal(await ui('#cards-list article').count(),5);
    assert.equal(await ui('#impact-scene').inputValue(),'title');
    assert.equal(await ui('#total-time').innerText(),'19.15');
    assert.ok(await ui('#render').isEnabled());
    await capture('impact-panel');
    // A transparent title must not flash the frame corners white above footage.
    const corners=await page.evaluate(()=>{
      const make=(w,h)=>{const el=document.createElement('canvas');el.width=w;el.height=h;return el;};
      const p=CardModel.createProject('impact');p.width=320;p.height=180;p.backgroundMode='transparent';
      p.impact.burst=false;
      const art=CardImpactArt.create(make),c=make(320,180).getContext('2d');
      const checks=[1,4,100,193].map(f=>{
        c.clearRect(0,0,320,180);art.draw(c,p,f/60);return c.getImageData(0,0,1,1).data[3];
      });
      art.clear();return checks;
    });
    assert.deepEqual(corners,[0,0,0,0]);
    await jump('board');await capture('impact-board');
    await jump('title');
    await field('upper').fill('ついに登場');
    await field('lower').fill('新作の紹介!!');
    await ui('#impact-settings .font-field button').click();
    assert.equal(await ui('#font-families').inputValue(),builtin);
    assert.ok((await ui('#font-sample').innerText()).includes('新作の紹介'));
    await ui('#font-search').fill('Meiryo');await ui('#font-apply').click();
    assert.equal((await state()).impact.titleFont,'Meiryo');
    const picture=()=>ui('#preview').evaluate(c=>c.toDataURL());
    const customized=await picture();
    await ui('#impact-settings .font-field button').click();
    await ui('#font-search').fill('851');
    assert.equal(await ui('#font-families').inputValue(),builtin);
    await ui('#font-apply').click();
    const printed=await picture();
    assert.notEqual(printed,customized);
    assert.equal((await state()).impact.titleFont,builtin);
    await ui('#impact-font').fill('');
    assert.equal((await state()).impact.titleFont,'');
    assert.equal(await picture(),printed);
    await ui('#impact-settings .font-field button').click();
    await ui('#font-search').fill('ちからづよく');
    await ui('#font-apply').click();
    assert.equal((await state()).impact.titleFont,builtin);
    await ui('#impact-settings summary').click();
    await field('depth').focus();await field('depth').press('ArrowRight');
    assert.equal((await state()).impact.depth,101);
    await ui('#impact-settings summary').click();
    await ui('#cards-list .media-button').first().click();
    assert.equal((await state()).cards[0].mediaType,'image');
    await ui('#detach-card-media').click();
    assert.equal((await state()).cards[0].mediaPath,'');
    await jump('ask');
    assert.equal(await ui('#impact-font').inputValue(),'');
    assert.equal(await ui('#impact-font').getAttribute('placeholder'),'標準');
    await field('lead').fill('皆さんへ');
    assert.equal(await page.evaluate(()=>CardImpact.at(CardPanel.getProject(),CardPanel.getTime()).index),236);
    await field('question').fill('編集は好きですか？');
    await ui('#impact-only').click();
    assert.equal((await state()).impact.part,'ask');
    assert.equal(await ui('#pane-media').isVisible(),false);
    await change(ui('#impact-duration'),'4');
    assert.equal((await state()).duration,4);
    await jump('board');
    assert.equal((await state()).impact.part,'board');
    assert.ok(await ui('#pane-media').isVisible());
    assert.equal(await ui('#cards-list article').count(),4);
    await ui('[data-order=reverse]').click();
    assert.deepEqual((await state()).impact.motionOrder,[3,2,1,0]);
    await field('se').fill('右下の作例');
    const canvas=ui('#preview');
    await canvas.evaluate(el=>{
      const r=el.getBoundingClientRect(),dt=new DataTransfer();
      dt.setData('text/uri-list','file:///D:/art/preview.png');
      for (const name of ['dragenter','dragover','drop']) {
        el.dispatchEvent(new DragEvent(name,{bubbles:true,cancelable:true,dataTransfer:dt,clientX:r.left+.68*r.width,clientY:r.top+.78*r.height}));
      }
    });
    assert.equal((await state()).cards[4].mediaPath,'D:/art/新作.png');
    assert.ok(await ui('#detach-card-media').isVisible());
    const bounds=await canvas.boundingBox(),x=bounds.x+bounds.width*.68,y=bounds.y+bounds.height*.78;
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+18,y+10,{steps:3});await page.mouse.up();
    const afterDrag=(await state()).cards[4];
    assert.ok(afterDrag.mediaX>20 && afterDrag.mediaY>10);
    await ui('#undo-edit').click();assert.equal((await state()).cards[4].mediaX,0);
    await ui('#redo-edit').click();assert.equal((await state()).cards[4].mediaX,afterDrag.mediaX);
    await ui('#output-preset').selectOption('landscape4k');
    assert.equal((await state()).width,3840);
    assert.equal((await state()).cards[4].mediaX,afterDrag.mediaX*2);
    await ui('#output-preset').selectOption('landscape');
    await ui('#background-mode').selectOption('transparent');
    assert.equal(await field('grid').isVisible(),false);
    assert.equal(await canvas.evaluate(el=>el.getContext('2d').getImageData(0,0,1,1).data[3]),0);
    await ui('#render').click();
    assert.ok(await field('summary').isDisabled());
    assert.ok(await ui('[data-impact-jump=title]').isDisabled());
    assert.deepEqual(await page.evaluate(()=>window.rendered),await state());
    await page.evaluate(()=>window.finishMovie());
    await page.waitForFunction(()=>!CardPanel.isBusy());
    await ui('#impact-only').click();assert.equal((await state()).duration,1172/60);
    await jump('aside');await field('note').fill('ひと言だけ');
    await jump('columns');await field('columns').fill('最初の列\n二列目\nおわり');
    await jump('end');await field('tag').fill('速報');
    await change(ui('#impact-hold'),'1.5');
    assert.equal((await state()).duration,1262/60);
    assert.equal((await state()).impact.tailHold,90);
    await page.setViewportSize({width:320,height:620});
    await ui('#tab-settings').click();
    await ui('#impact-scene').selectOption('columns');
    assert.equal(await field('columns').inputValue(),'最初の列\n二列目\nおわり');
    await ui('#impact-only').click();
    assert.equal(await ui('#tab-media').isVisible(),false);
    for(const id of ['title','ask','board','aside','end','columns']){
      await ui('#impact-scene').selectOption(id);
      assert.ok(await ui('#impact-settings').evaluate(el=>el.scrollWidth<=el.clientWidth+1),id);
    }
    await ui('#impact-play').click();
    await page.waitForFunction(()=>CardPanel.getTime()>.06);
    await ui('#play').click();assert.ok(await ui('#pane-preview').isVisible());
    await ui('#restart').click();assert.equal(await ui('#current-time').innerText(),'0.00');
    await jump('board');assert.ok(await ui('#tab-media').isVisible());
    await ui('#tab-settings').click();await ui('#impact-only').click();
    assert.equal((await state()).impact.part,'all');
    const stored=await state();
    await ui('#save-to-group').click();await ui('#preset-name').fill('新作オープニング');
    await ui('#save-dialog [type=submit]').click();
    await ui('[data-open-preset]').first().click();
    assert.deepEqual((await state()).impact,stored.impact);
    assert.equal((await state()).cards[4].mediaPath,stored.cards[4].mediaPath);
    assert.equal((await state()).backgroundMode,'transparent');
    await page.setViewportSize({width:982,height:565});
    await ui('#close-editor').click();await ui('#toggle-template-panel').click();
    await ui('#template-cards').click();
    assert.equal(await ui('#impact-parts').isVisible(),false);
    assert.ok(await ui('#pane-media').isVisible());
    assert.deepEqual(errors,[]);
    console.log('Impact panel passed: six scenes, solo export, hold, order, drop, movement, undo/redo, font, 4K, alpha, narrow layout, saved preset.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
