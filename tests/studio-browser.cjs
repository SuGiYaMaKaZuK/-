'use strict';
const path=require('node:path');
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const root=path.resolve(process.argv[2] || path.join(__dirname,'..'));
module.exports=async function smoke(run) {
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',args:['--no-sandbox']});
  const base='http://localhost:8872';
  const errors=[];
  try {
    const page=await browser.newPage({viewport:{width:420,height:540}});
    page.setDefaultTimeout(6500);
    page.on('pageerror',error=>errors.push(error.stack));
    await page.route('**/*',route=>{
      const url=new URL(route.request().url()),file=path.resolve(root,'.'+decodeURIComponent(url.pathname));
      if(url.origin!==base || !file.startsWith(root+path.sep))return route.abort();
      return route.fulfill({path:file});
    });
    await page.goto(base+'/index.html');
    await run({page,root,async shot(name) {
      if(process.env.STUDIO_SHOTS)await page.screenshot({path:path.join(process.env.STUDIO_SHOTS,name+'.png')});
    }});
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
};
