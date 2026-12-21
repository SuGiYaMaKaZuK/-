'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {execFileSync} = require('node:child_process');
const {chromium} = require('playwright');
const root = path.resolve(process.argv[2] || path.join(__dirname,'..'));

(async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'source-ui-'));
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',args:['--no-sandbox']});
  try {
    const name = path.join(temp,'source.mp4');
    const raw = Buffer.concat(Array.from({length:30},(_,i)=>Buffer.alloc(96*64*3,10+i*8)));
    execFileSync(process.env.FFMPEG_PATH || 'ffmpeg',['-v','error','-f','rawvideo','-pixel_format','rgb24',
      '-video_size','96x64','-framerate','10','-i','pipe:0','-c:v','libx264','-crf','10','-pix_fmt','yuv420p',
      '-g','10','-movflags','+faststart',name],{input:raw});
    const clip = fs.readFileSync(name);
    const page = await browser.newPage({viewport:{width:1240,height:780}});
    const errors = [];
    page.setDefaultTimeout(12000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('dialog',d=>d.accept());
    const base = 'http://127.0.0.1:8139';
    await page.route(base+'/**',route=>{
      const req = route.request(), pathname = new URL(req.url()).pathname;
      if (pathname === '/source.mp4') {
        const offset = Number((/bytes=(\d+)/.exec(req.headers().range)||[0,0])[1]);
        return route.fulfill({status:206,headers:{'Accept-Ranges':'bytes',
          'Content-Range':'bytes '+offset+'-'+(clip.length-1)+'/'+clip.length,
          'Content-Type':'video/mp4'},body:clip.subarray(offset)});
      }
      const f = path.resolve(root,'.'+pathname);
      if(!f.startsWith(root+path.sep) || !fs.existsSync(f))return route.abort();
      return route.fulfill({path:f});
    });
    const ui = s=>page.locator(s), buttons=ui('#pane-media [data-playhead]');
    const offsets=()=>page.evaluate(()=>CardPanel.getProject().cards.map(c=>c.mediaOffset));
    const visible=()=>ui('#source-playhead').isVisible();
    const number=async()=>Number(await ui('#playhead-seconds').inputValue());
    const seek=async t=>ui('#scrub').evaluate((el,t)=>{el.value=t;el.dispatchEvent(new Event('input'));},t);
    const ready=()=>page.waitForFunction(()=>{
      const v = document.querySelector('#source-playhead video');
      return v && !v.seeking && v.readyState>=2 && !document.getElementById('playhead-play').disabled;
    });
    const frame=async time=>{
      await page.waitForFunction(time=>{
        const v = document.querySelector('#source-playhead video');
        if(!v || Math.abs(v.currentTime-time)>.0006 || v.seeking || v.readyState<2)return false;
        const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
        ctx.drawImage(v,0,0);
        const value=ctx.getImageData(24,24,1,1).data[0];
        return Math.abs(value-(10+8*Math.min(29,Math.floor(time*10+1e-7))))<4;
      },time);
    };
    await page.goto(base+'/index.html');
    await ui('#toggle-template-panel').click();
    await ui('[data-template-mode=quad]').click();
    await ui('#quad-count').selectOption('5');
    assert.equal(await buttons.count(),0);
    await page.evaluate(base=>{
      const p=CardPanel.getProject();
      Object.assign(p,{fps:20,width:640,height:360});
      p.cards.forEach((c,i)=>Object.assign(c,{x:320,y:180}, i===1
        ? {name:'参考画像.png',mediaPath:base+'/examples/media/portal.png',mediaType:'image'}
        : {name:'撮影'+(i+1)+'.mp4',mediaPath:base+'/source.mp4',mediaType:'video',mediaOffset:i*.25}));
      CardPanel.setProject(p);
    },base);
    await page.waitForFunction(()=>!CardPanel.isMediaPending());
    assert.equal(await buttons.count(),4);
    assert.equal(await ui('#pane-media [data-thumb] canvas').count(),4);
    assert.equal(await ui('#selected-fields [data-playhead]').isVisible(),true);
    const before=[0,0,.5,.75,1];
    const fifthPicture=frameNumber=>page.waitForFunction(frameNumber=>{
      const canvas=document.getElementById('preview');
      const pixel=canvas.getContext('2d').getImageData(canvas.width*.9,canvas.height/2,1,1).data;
      return pixel[3]>245 && Math.abs(pixel[0]-(10+8*frameNumber))<4;
    },frameNumber);
    await seek(1.75);
    await fifthPicture(17);
    await buttons.last().click();await ready();
    await frame(1);
    assert.match(await ui('#playhead-file').textContent(),/5 .*撮影5/);
    assert.equal(await ui('#playhead-duration').textContent(),'0:03.000');
    await ui('#playhead-current').click();
    assert.equal(await number(),1.75);
    await frame(1.75);
    await ui('#playhead-next').click();assert.equal(await number(),1.8);
    await page.keyboard.press('ArrowLeft');assert.equal(await number(),1.75);
    await ui('#playhead-range').focus();await page.keyboard.press('Shift+ArrowLeft');
    assert.equal(await number(),.75);
    // Pause on the clip's own clock. A second Playwright round trip on a
    // loaded machine can arrive after EOF, where the button correctly replays.
    await frame(.75);
    await page.evaluate(()=>{
      const v=document.querySelector('#source-playhead video');
      v.addEventListener('timeupdate',function pauseWhenPlaying(){
        if(v.currentTime<=.84 || v.paused)return;
        v.removeEventListener('timeupdate',pauseWhenPlaying);
        document.getElementById('playhead-play').click();
      });
    });
    await ui('#playhead-play').click();
    await page.waitForFunction(()=>{
      const v=document.querySelector('#source-playhead video');
      return v.paused && v.muted && v.currentTime>.84 && !v.ended;
    });
    assert.equal(await page.evaluate(()=>CardPanel.getTime()),1.75);
    assert.ok(await number()>.84 && await number()<3);
    await ui('#playhead-start').click();
    assert.equal(await number(),0);
    const box=await ui('#playhead-range').boundingBox();
    await page.mouse.move(box.x+8,box.y+box.height/2);
    await page.mouse.down();
    await page.mouse.move(box.x+box.width*.55,box.y+box.height/2,{steps:6});
    await page.mouse.up();
    assert.ok(Math.abs(await number()-1.65)<.04);
    await ui('#playhead-seconds').fill('1.234');await frame(1.234);
    assert.deepEqual(await offsets(),before);
    await page.keyboard.press('Escape');
    assert.equal(await visible(),false);
    assert.equal(await ui('#editor-dialog').isVisible(),true);
    assert.equal(await ui('#undo-edit').isDisabled(),true);
    assert.deepEqual(await offsets(),before);
    assert.equal(await ui('#playhead-picture video').count(),0);

    await buttons.last().click();await ready();
    await ui('#playhead-seconds').fill('42');
    assert.equal(await ui('#playhead-apply').isDisabled(),true);
    await ui('#playhead-seconds').fill('3');
    await frame(2.999);
    await ui('#playhead-apply').click();
    const changed=[0,0,.5,.75,2.999];
    assert.deepEqual(await offsets(),changed);
    await fifthPicture(29);
    assert.match(await buttons.last().innerText(),/0:02.999/);
    assert.match(await ui('#selected-fields .clip-start').innerText(),/0:02.999/);
    await ui('#undo-edit').click();assert.deepEqual(await offsets(),before);
    await ui('#redo-edit').click();assert.deepEqual(await offsets(),changed);
    await ui('#quad-count').selectOption('4');assert.equal(await buttons.count(),3);
    await ui('#quad-count').selectOption('5');assert.deepEqual(await offsets(),changed);
    await ui('#save-to-group').click();
    await ui('#preset-name').fill('途中から5分割');
    await ui('#save-preset').click();
    await page.waitForFunction(()=>!document.getElementById('editor-dialog').open);
    await page.reload();await ui('[data-open-preset]').click();
    assert.deepEqual(await offsets(),changed);
    await seek(0);
    await page.setViewportSize({width:320,height:360});
    await ui('#tab-media').click();await buttons.last().click();await ready();
    assert.equal(await ui('#playhead-current').isDisabled(),true);
    assert.ok(await ui('#source-playhead').evaluate(d=>d.scrollWidth<=d.clientWidth+1 && d.scrollHeight<=d.clientHeight+1));
    await ui('#playhead-start').click();
    await ui('#playhead-close').click();assert.deepEqual(await offsets(),changed);
    await buttons.first().click();await ready();
    await ui('#playhead-seconds').fill('0.642');
    await page.keyboard.press('Enter');
    assert.equal((await offsets())[0],.642);
    await ui('#tab-settings').click();await ui('#selected-fields [data-playhead]').click();
    await frame(.642);await ui('#playhead-close').click();
    await ui('#tab-media').click();
    const chooser=page.waitForEvent('filechooser');
    await ui('[data-thumb]').first().click();
    await (await chooser).setFiles(name);
    await page.waitForFunction(()=>CardPanel.getProject().cards[0].name==='source.mp4' && !CardPanel.isMediaPending());
    assert.equal((await offsets())[0],0);
    await buttons.first().click();await ready();
    await ui('#playhead-seconds').fill('1.204');
    await frame(1.204);
    await ui('#playhead-apply').click();
    assert.equal((await offsets())[0],1.204);

    // Unsupported browser codec: emulate only CEP transport, checking that
    // rapid scrubs leave the latest still visible and close aborts the reader.
    await page.evaluate(base=>{
      window.CardBridge.playheadInfo=async()=>({width:48,height:32,duration:5});
      window.CardBridge.playheadFrame=async(file,size,time,signal)=>{
        const pixels=new Uint8Array(size.width*size.height*4);
        for(let i=0;i<pixels.length;i+=4){pixels[i]=Math.round(time*50);pixels[i+3]=255;}
        return pixels;
      };
      const p=CardPanel.getProject();
      p.cards[0].mediaPath=base+'/unavailable.mov';p.cards[0].mediaOffset=0;
      CardPanel.setProject(p);
    },base);
    await ui('#tab-media').click();
    await buttons.first().click();
    await ui('#playhead-picture canvas').waitFor();
    await ui('#playhead-seconds').fill('1.5');await ui('#playhead-seconds').fill('3.5');
    await page.waitForFunction(()=>document.querySelector('#playhead-picture canvas').getContext('2d').getImageData(0,0,1,1).data[0]===175);
    assert.equal(await ui('#playhead-play').isDisabled(),true);
    await ui('#playhead-apply').click();
    assert.equal((await offsets())[0],3.5);
    await page.evaluate(()=>{
      CardBridge.playheadFrame=(file,size,time,signal)=>new Promise((_,reject)=>{
        window.readingStill=true;
        signal.addEventListener('abort',()=>{window.readingStill=false;reject(new Error('cancelled'));},{once:true});
      });
    });
    await buttons.first().click();
    await page.waitForFunction(()=>window.readingStill);
    await ui('#playhead-close').click();
    assert.equal(await page.evaluate(()=>window.readingStill),false);
    assert.equal((await offsets())[0],3.5);
    await page.evaluate(()=>{delete window.CardBridge.playheadInfo;});
    await buttons.first().click();
    await page.waitForFunction(()=>document.getElementById('playhead-message').textContent.includes('秒数'));
    await ui('#playhead-seconds').fill('1.5');await ui('#playhead-apply').click();
    assert.equal((await offsets())[0],1.5);
    assert.deepEqual(errors,[]);
    console.log('Source video seek, playback, frame steps, isolated edits, reopen, narrow layout, replacement and codec fallback passed.');
  } finally {await browser.close();fs.rmSync(temp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
