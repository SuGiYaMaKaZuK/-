'use strict';
// Exercise the real Chromium panel including the bundled face, with only the
// Premiere bridge mocked. An optional argv[2] selects an extracted ZIP root.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
const base='http://127.0.0.1:8398';
function movie(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nolab-ui-'));
  try{
    const filename=path.join(dir,'clip.mp4');
    execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=240x136:rate=30:duration=5','-an',
      '-g','30','-threads','1','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart',filename]);
    return fs.readFileSync(filename);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
(async()=>{
  const clip=movie();
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:1240,height:810}}),errors=[];
  const ui=s=>page.locator(s),state=()=>page.evaluate(()=>CardPanel.getProject());
  const field=k=>ui('[data-score="'+k+'"]'),cell=(i,k)=>ui('[data-row="'+i+'"][data-column="'+k+'"]');
  const set=(el,value)=>el.evaluate((node,v)=>{node.value=v;node.dispatchEvent(new Event('input',{bubbles:true}));},value);
  const canvas=ui('#preview'),loaded=()=>page.waitForFunction(()=>!CardPanel.isMediaPending());
  const corner=()=>canvas.evaluate(el=>[...el.getContext('2d').getImageData(2,2,1,1).data]);
  page.on('pageerror',err=>errors.push(err.stack));
  page.setDefaultTimeout(20000);
  try{
    await page.route(base+'/**',route=>{
      const file=path.resolve(root,'.'+new URL(route.request().url()).pathname);
      if(file===path.join(root,'clip.mp4')){
        const start=Number((/bytes=(\d+)/.exec(route.request().headers().range)||[0,0])[1]);
        return route.fulfill({status:206,headers:{'Accept-Ranges':'bytes','Content-Type':'video/mp4',
          'Content-Range':'bytes '+start+'-'+(clip.length-1)+'/'+clip.length},body:clip.subarray(start)});
      }
      if(file===path.join(root,'other.mov'))return route.fulfill({contentType:'video/quicktime',body:'unsupported'});
      if(file===path.join(root,'js','bridge.js')){
        const shim=()=>{
          CardBridge.hasHost=true;
          CardBridge.mediaURL=file=>file.endsWith('.mov')?'/other.mov':'/clip.mp4';
          const info=name=>({name,type:'video',path:'D:/撮影/'+name,url:CardBridge.mediaURL(name)});
          CardBridge.pickMedia=async()=>info(window.pickName || '試合.mp4');
          CardBridge.droppedMedia=()=>info('2試合目.mp4');
          CardBridge.render=(project,progress)=>new Promise(done=>{
            window.rendered=JSON.parse(JSON.stringify(project));progress(.5);
            window.finishMovie=()=>done({outputPath:'試合.mov',imported:true});
          });
          window.requested=[];
          CardBridge.playheadInfo=async()=>({width:160,height:90,duration:9});
          CardBridge.playheadFrame=async(path,info,t)=>{
            window.requested.push(t);
            const bytes=new Uint8ClampedArray(info.width*info.height*4);
            for(let i=0;i<bytes.length;i+=4){bytes[i]=t>=.5?196:82;bytes[i+3]=255;}
            return bytes;
          };
        };
        return route.fulfill({contentType:'application/javascript',body:fs.readFileSync(file,'utf8')+'\n('+shim+')();'});
      }
      return file.startsWith(root+path.sep)&&fs.existsSync(file)?route.fulfill({path:file}):route.abort();
    });
    await page.goto(base+'/index.html',{timeout:60000});
    await ui('#empty-open-templates').click();
    assert.equal(await ui('#channel-template-count').textContent(),'15');
    await page.waitForFunction(()=>CardBridge.scoreFontReady);
    await ui('#template-score').click();
    const fresh=await state();
    assert.equal(fresh.mode,'score');assert.equal(fresh.cards.length,1);
    assert.deepEqual(await corner(),[0,0,0,255]);
    assert.equal(await ui('#score-rows input').count(),8);
    assert.equal(await ui('#score-duration').isVisible(),false);
    assert.equal(await ui('#card-details').isVisible(),false);
    assert.equal(await ui('#missing-media-warning').isVisible(),false);
    let r=await canvas.boundingBox();
    await page.mouse.click(r.x+r.width*.3,r.y+r.height*.42);
    await page.waitForFunction(()=>!document.getElementById('score-duration').hidden);
    await loaded();
    assert.ok((await state()).cards[0].mediaPath.endsWith('.mp4'));
    for(const [i,[label,value]] of [['総試合数','342戦'],['勝利数','221勝'],['敗北数','121敗'],['勝率','64.6%']].entries()){
      await cell(i,'label').fill(label);await cell(i,'value').fill(value);
    }
    await set(ui('#scrub'),1.5);
    await page.waitForFunction(()=>{
      const el=document.getElementById('preview'),c=el.getContext('2d');
      const data=c.getImageData(Math.floor(el.width*.3),Math.floor(el.height*.4),8,8).data;
      return data.some((v,i)=>i%4!==3 && v>20);
    });
    r=await canvas.boundingBox();
    await page.mouse.click(r.x+r.width*.93,r.y+r.height*.435);
    assert.ok(await cell(2,'value').evaluate(el=>el===document.activeElement && el.selectionEnd===el.value.length));
    const edited=await state();
    await cell(3,'value').press('Enter');assert.equal((await state()).score.rows.length,5);
    await cell(4,'label').fill('引分');await cell(4,'label').press('Enter');
    assert.equal(await cell(4,'value').evaluate(el=>document.activeElement===el),true);
    await cell(4,'value').fill('1');await cell(4,'value').press('Alt+ArrowUp');
    assert.equal((await state()).score.rows[3].label,'引分');
    await ui('[data-remove-row="3"]').click();assert.deepEqual((await state()).score,edited.score);
    await ui('#undo-edit').click();assert.equal((await state()).score.rows.length,5);
    await ui('#redo-edit').click();assert.equal((await state()).score.rows.length,4);
    for(let i=4;i<10;i++)await ui('#score-add').click();
    assert.ok(await ui('#score-add').isDisabled());
    for(let i=9;i>=4;i--)await ui('[data-remove-row="'+i+'"]').click();
    await field('delimiter').fill('');assert.equal((await state()).score.delimiter,'');
    await ui('[data-score-mode="text"]').click();
    const message='夕暮れの湾岸線\n\n自己ベストを\n0.03秒更新！';
    await field('message').fill(message);
    await ui('[data-score-align="center"]').click();
    await set(field('size'),78);await set(field('spacing'),125);
    assert.equal((await state()).score.align,'center');
    await ui('#score-settings .font-field button').click();
    await ui('#font-search').fill('Meiryo');await ui('#font-apply').click();
    assert.equal((await state()).score.font,'Meiryo');
    await set(field('color'),'#fe7080');
    await ui('[data-score-mode="table"]').click();
    await set(field('valueColor'),'#ffec81');await set(field('textY'),110);
    assert.deepEqual((await state()).score.rows,edited.score.rows);
    assert.equal((await state()).score.valueColor,'#ffec81');
    await ui('#score-reset').click();
    assert.equal((await state()).score.message,message);
    assert.equal((await state()).score.size,72);assert.equal((await state()).score.font,'');
    assert.equal((await state()).score.color,'#ebebeb');
    await ui('[data-score-fit="contain"]').click();
    await set(field('width'),930);await set(field('left'),65);await set(field('shift'),-12);
    assert.equal((await state()).score.fit,'contain');assert.equal((await state()).score.width,930);
    await ui('#score-reset-frame').click();assert.equal((await state()).score.width,1080);
    await loaded();
    await ui('#cards-list [data-playhead]').click();
    await page.waitForFunction(()=>document.querySelector('#source-playhead video')?.readyState>=2);
    await ui('#playhead-seconds').fill('1.25');await ui('#playhead-apply').click();
    assert.equal((await state()).cards[0].mediaOffset,1.25);
    await ui('#score-duration').click();assert.equal((await state()).duration,3.75);
    r=await canvas.boundingBox();
    const x=r.x+r.width*.35,y=r.y+r.height*.43;
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+22,y+18,{steps:3});await page.mouse.up();
    const pan=(await state()).cards[0];
    assert.ok(pan.mediaX>20 && pan.mediaY>10);
    await canvas.press('Shift+ArrowRight');
    assert.equal((await state()).cards[0].mediaX,pan.mediaX+10);
    await ui('#output-preset').selectOption('landscape4k');
    assert.equal((await state()).cards[0].mediaX,2*(pan.mediaX+10));
    await ui('#output-preset').selectOption('landscape');
    await ui('#background-mode').selectOption('transparent');
    assert.equal((await corner())[3],0);
    await ui('#background-mode').selectOption('solid');
    await canvas.evaluate(el=>{
      const bounds=el.getBoundingClientRect(),dt=new DataTransfer();
      dt.setData('text/uri-list','file:///D:/test.mp4');
      for(const event of ['dragenter','dragover','drop'])el.dispatchEvent(new DragEvent(event,{
        bubbles:true,cancelable:true,dataTransfer:dt,clientX:bounds.left+bounds.width*.3,clientY:bounds.top+bounds.height*.4}));
    });
    await loaded();
    assert.equal((await state()).cards[0].mediaPath,'D:/撮影/2試合目.mp4');
    assert.equal((await state()).cards[0].mediaOffset,0);
    assert.equal((await state()).cards[0].mediaX,pan.mediaX+10);
    await ui('#render').click();
    assert.ok(await field('size').isDisabled());assert.ok(await field('width').isDisabled());
    assert.deepEqual(await page.evaluate(()=>window.rendered),await state());
    await page.evaluate(()=>window.finishMovie());await page.waitForFunction(()=>!CardPanel.isBusy());
    const stored=await state();
    await ui('#save-to-group').click();await ui('#preset-name').fill('戦績まとめ');
    await ui('#save-dialog [type=submit]').click();
    await ui('[data-open-preset]').first().click();await loaded();
    assert.deepEqual(await state(),stored);
    await page.setViewportSize({width:320,height:360});
    await ui('#tab-media').click();assert.equal(await ui('#tab-media').innerText(),'動画');
    for(const selector of ['#score-frame','#pane-media','#cards-list']){
      assert.ok(await ui(selector).evaluate(el=>el.scrollWidth<=el.clientWidth+1),selector);
    }
    await ui('#tab-preview').click();
    r=await canvas.boundingBox();
    await page.mouse.click(r.x+r.width*.7,r.y+r.height*.273);
    assert.ok(await cell(0,'label').isVisible());
    assert.ok(await cell(0,'label').evaluate(el=>el===document.activeElement));
    assert.ok(await ui('#pane-settings').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await ui('[data-score-mode="text"]').click();
    assert.equal(await field('message').inputValue(),stored.score.message);
    await page.setViewportSize({width:1240,height:810});
    await page.evaluate(()=>{window.pickName='非対応.mov';});
    await ui('#cards-list .media-button').click();
    await page.waitForFunction(()=>window.requested.length>0);
    await ui('#score-duration').click();assert.equal((await state()).duration,9);
    await set(ui('#scrub'),2.5);await page.waitForFunction(()=>window.requested.at(-1)===2.5);
    const sample=await canvas.evaluate(el=>el.getContext('2d').getImageData(el.width*.33,el.height*.44,1,1).data[0]);
    assert.equal(sample,196);
    await ui('#detach-card-media').click();
    assert.equal((await state()).cards[0].mediaPath,'');
    assert.equal(await ui('#score-duration').isVisible(),false);
    assert.equal((await state()).score.message,stored.score.message);
    assert.deepEqual(errors,[]);
    console.log('Score panel passed: movie, drop, typography, history, playhead, reframe, export, save, compact and fallback.');
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
