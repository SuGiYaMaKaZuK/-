'use strict';
// Real panel scripts and Canvas. Substitute the CEP picker and Premiere import
// in Chromium. The companion render smoke test exercises the native encoder.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',args:['--no-sandbox']});
  try {
    const page=await browser.newPage({viewport:{width:1230,height:790}});
    page.setDefaultTimeout(15000);
    const errors=[],base='http://127.0.0.1:8397';
    const ui=s=>page.locator(s),field=k=>ui('[data-time="'+k+'"]');
    const state=()=>page.evaluate(()=>CardPanel.getProject());
    const set=async (key,value)=>field(key).evaluate((el,v)=>{
      el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));
    },value);
    const canvas=ui('#preview');
    const corner=()=>canvas.evaluate(el=>Array.from(el.getContext('2d').getImageData(1,1,1,1).data));
    const loaded=()=>page.waitForFunction(()=>!CardPanel.isMediaPending());
    const capture=async name=>{
      if(!process.env.TIME_SHOTS)return;
      fs.mkdirSync(process.env.TIME_SHOTS,{recursive:true});
      await page.mouse.move(0,0);
      await page.evaluate(()=>document.fonts.ready.then(()=>new Promise(done=>requestAnimationFrame(()=>done(true)))));
      await page.screenshot({path:path.join(process.env.TIME_SHOTS,name+'.png')});
    };
    page.on('pageerror',e=>errors.push(e.stack));
    await page.route(base+'/**',route=>{
      const file=path.resolve(root,'.'+new URL(route.request().url()).pathname);
      if(file===path.join(root,'js','bridge.js')) {
        const shim=()=>{
          const a=document.createElement('canvas');a.width=180;a.height=90;
          const c=a.getContext('2d');c.fillStyle='#1db357';c.fillRect(0,0,180,90);
          const url=a.toDataURL();
          CardBridge.hasHost=true;
          CardBridge.mediaURL=()=>url;
          CardBridge.droppedMedia=()=>({type:'image',path:'D:/art/写真.png',name:'写真.png',url});
          CardBridge.pickMedia=async()=>window.cancelPick?null:{type:'image',path:'D:/art/背景.png',name:'背景.png',url};
          CardBridge.render=(project,progress)=>new Promise(done=>{
            window.rendered=JSON.parse(JSON.stringify(project));progress(.61);
            window.finishMovie=()=>done({outputPath:'date.mov',imported:true});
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
      const thumb=document.getElementById('time-thumbnail');
      return thumb.getContext('2d').getImageData(10,10,1,1).data[3]>200;
    });
    await ui('#template-time').click();
    assert.equal((await state()).mode,'time');
    assert.equal(await field('upper').inputValue(),'12月1日');
    assert.equal(await field('lower').inputValue(),'AM9:00');
    assert.equal((await corner())[3],0);
    assert.equal(await ui('#time-transparent').getAttribute('aria-pressed'),'true');
    assert.equal(await ui('.selected-editor').isVisible(),false);
    assert.equal(await ui('#missing-media-warning').isVisible(),false);
    await ui('#time-copy summary').click();
    await capture('time-clear');
    await ui('#time-pattern').click();
    assert.equal((await state()).time.pattern,true);
    assert.equal(await ui('#time-pattern').getAttribute('aria-pressed'),'true');
    assert.ok((await corner())[0]>200 && (await corner())[3]===255);
    await capture('time-panel');
    await ui('#time-transparent').click();
    assert.equal((await corner())[3],0);
    assert.equal((await state()).time.pattern,false);

    // Assert the actual browser pixels of all 12 entrance samples, not only
    // the animation clock. Text may not cross the center line in either direction.
    const frames=await page.evaluate(()=>{
      function make(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c;}
      const p=CardPanel.getProject(),art=CardTimeTitle.create(make);
      const c=make(p.width,p.height).getContext('2d',{willReadFrequently:true});
      return Array.from({length:12},(_,i)=>{
        c.clearRect(0,0,p.width,p.height);art.draw(c,p,i/60);
        const w=1000,h=480,data=c.getImageData(460,300,w,h).data;
        let upper=0,lower=0,whiteTop=Infinity,whiteBottom=0,bar=0;
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){
          const k=(y*w+x)*4;if(data[k+3]<210)continue;
          if(y===240)bar++;
          if(data[k]<240)continue;
          if(y<226){upper++;whiteTop=Math.min(whiteTop,y+300);}
          else if(y>=254){lower++;whiteBottom=Math.max(whiteBottom,y+300);}
          else throw Error('the divider must cover the text');
        }
        return {bar,upper,lower,whiteTop,whiteBottom};
      });
    });
    for(let n=0;n<12;n++){
      assert.ok(Math.abs(frames[n].bar-894*Math.min(n/5,1))<2);
      if(n<8)assert.equal(frames[n].upper+frames[n].lower,0);
      if(n>=8) {
        assert.ok(frames[n].upper && frames[n].lower);
        assert.ok(Math.abs(frames[n].whiteTop-(341+36*(11-n)))<3);
        assert.ok(Math.abs(frames[n].whiteBottom-(723-52*(11-n)))<3);
      }
    }
    await field('upper').fill('集合は何時？');await field('lower').fill('よる 8時');
    await set('upperColor','#c2aaff');await set('lowerColor','#ffcc88');
    await set('upperSize','110');await set('lowerSize','72');
    await ui('#time-copy .font-field button').first().click();
    await ui('#font-search').fill('Meiryo');await ui('#font-apply').click();
    await field('lowerFont').fill('Georgia');
    assert.equal((await state()).time.upperFont,'Meiryo');
    const before=(await state()).time;
    await ui('#time-swap').click();
    const swapped=(await state()).time;
    for(const key of ['','Color','Font','Size']){
      assert.equal(swapped['upper'+key],before['lower'+key]);
      assert.equal(swapped['lower'+key],before['upper'+key]);
    }
    await ui('#undo-edit').click();assert.deepEqual((await state()).time,before);
    await field('lower').fill('');
    assert.equal((await state()).time.lower,'');
    await field('lower').fill('よる 8時');
    await set('speed','150');await set('scale','125');await set('gap','40');await set('thickness','17');
    await field('shadow').uncheck();
    await ui('#time-reset').click();assert.deepEqual((await state()).time,before);
    await field('speed').press('ArrowRight');assert.equal((await state()).time.speed,105);
    await ui('#time-copy summary').click();

    await ui('#time-pattern').click();
    await ui('#cards-list .media-button').click();await loaded();
    assert.equal((await state()).time.pattern,false);
    assert.equal((await state()).cards[0].mediaPath,'D:/art/背景.png');
    assert.equal(await ui('#time-transparent').getAttribute('aria-pressed'),'false');
    assert.deepEqual(await corner(),[29,179,87,255]);
    assert.equal(await ui('.selected-editor').isVisible(),true);
    assert.equal(await ui('#card-details').isVisible(),false);
    await page.evaluate(()=>{window.cancelPick=true;});
    await ui('#cards-list .media-button').click();
    assert.equal((await state()).cards[0].mediaPath,'D:/art/背景.png');
    await ui('#time-transparent').click();
    assert.equal((await state()).cards[0].mediaPath,'');
    assert.equal((await corner())[3],0);
    await ui('#undo-edit').click();await loaded();
    assert.deepEqual(await corner(),[29,179,87,255]);
    await ui('#redo-edit').click();assert.equal((await corner())[3],0);
    await ui('#time-pattern').click();
    await canvas.evaluate(el=>{
      const r=el.getBoundingClientRect(),dt=new DataTransfer();
      dt.setData('text/uri-list','file:///D:/art/photo.png');
      for(const name of ['dragenter','dragover','drop'])el.dispatchEvent(new DragEvent(name,
        {bubbles:true,cancelable:true,dataTransfer:dt,clientX:r.left+20,clientY:r.top+20}));
    });
    await loaded();
    assert.equal((await state()).cards[0].mediaPath,'D:/art/写真.png');
    assert.equal((await state()).time.pattern,false);
    await ui('#time-pattern').click();
    assert.equal((await state()).cards[0].mediaPath,'');
    await ui('#undo-edit').click();await loaded();
    assert.equal((await state()).cards[0].mediaPath,'D:/art/写真.png');
    assert.equal((await state()).time.pattern,false);
    const bounds=await canvas.boundingBox(),x=bounds.x+45,y=bounds.y+44;
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+18,y+10,{steps:3});await page.mouse.up();
    const moved=(await state()).cards[0];
    assert.ok(moved.mediaX>20 && moved.mediaY>10);
    await canvas.press('Shift+ArrowRight');
    assert.equal((await state()).cards[0].mediaX,moved.mediaX+10);
    await ui('#output-preset').selectOption('landscape4k');
    assert.equal((await state()).cards[0].mediaX,2*(moved.mediaX+10));
    await ui('#output-preset').selectOption('portrait4k');
    assert.equal((await state()).height,3840);
    await ui('#output-preset').selectOption('landscape');
    await ui('[data-setting=duration]').fill('2.75');await ui('[data-setting=duration]').press('Tab');
    assert.equal((await state()).duration,2.75);

    await ui('#render').click();
    assert.ok(await field('upper').isDisabled());
    assert.ok(await ui('#time-transparent').isDisabled());
    assert.ok(await ui('#time-pattern').isDisabled());
    assert.deepEqual(await page.evaluate(()=>window.rendered),await state());
    await page.evaluate(()=>window.finishMovie());
    await page.waitForFunction(()=>!CardPanel.isBusy());
    const stored=await state();
    await ui('#save-to-group').click();await ui('#preset-name').fill('放送予定');
    await ui('#save-dialog [type=submit]').click();
    await ui('[data-open-preset]').first().click();await loaded();
    assert.deepEqual(await state(),stored);
    await page.setViewportSize({width:320,height:360});
    await ui('#tab-media').click();
    assert.equal(await ui('#tab-media').innerText(),'文字・背景');
    for(const el of [field('upper'),field('lower'),ui('#time-play'),ui('#time-transparent'),ui('#time-pattern'),ui('#cards-list .media-button')]) {
      const r=await el.boundingBox();
      assert.ok(r && r.x>=0 && r.y>=0 && r.x+r.width<=320 && r.y+r.height<=360,JSON.stringify(r));
    }
    await ui('#time-copy summary').click();
    assert.ok(await ui('#pane-media').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await ui('#time-play').click();
    await page.waitForFunction(()=>CardPanel.getTime()>.04);
    assert.ok(await ui('#pane-preview').isVisible());await ui('#play').click();
    await ui('#tab-settings').click();
    assert.ok(await ui('#pane-settings').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await page.setViewportSize({width:982,height:565});
    await ui('#close-editor').click();await ui('#toggle-template-panel').click();
    await ui('#template-cards').click();
    assert.equal(await ui('#time-settings').isVisible(),false);
    assert.equal(await ui('#time-copy').isVisible(),false);
    assert.ok(await ui('#pane-media').isVisible());
    assert.deepEqual(errors,[]);
    console.log('Date title panel verified: 12 key frames, type, swap, alpha, pick, drop, drag, undo, save, 4K, export, compact layout.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
