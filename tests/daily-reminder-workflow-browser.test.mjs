import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
import worker from '../worker.js';

test('daily backup reminder yields to an editing or modal task, then returns without re-prompting after dismissal',{timeout:40000},async()=>{
 const uid='usr_reminder_editor_fixture';
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path.startsWith('/api/')){
   const reply=path==='/api/auth/me'?{ok:true,user:{id:uid,name:'الموجّه التجريبي',loginIdentifier:'test-reminder@example.invalid'}}:{ok:true,students:[],peers:[],records:[],rows:[],index:[],hasMore:false};
   res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify(reply));return;
  }
  const result=await worker.fetch(new Request('https://docs.athat.app'+path),{});
  res.writeHead(result.status,Object.fromEntries(result.headers)).end(Buffer.from(await result.arrayBuffer()));
 });
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 let browser;
 try{
  const opts={headless:true,executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']};
  browser=await chromium.launch(opts);
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  const base='http://127.0.0.1:'+server.address().port;
  await context.route('**/*',route=>route.request().url().startsWith(base+'/')?route.continue():route.abort());
  const page=await context.newPage();page.setDefaultTimeout(11000);
  await page.goto(base+'/works');
  const notice=page.locator('#docsDailyReminderNotice'),table=page.locator('#docsWorksTable');
  const button=table.getByRole('button',{name:'＋ عمل جديد',exact:true}),dialog=page.locator('#docsNewWorkDialog');
  await notice.waitFor({state:'visible'});
  await button.click();
  await notice.waitFor({state:'hidden'});
  await dialog.getByRole('button',{name:'مهمة أو عمل يومي',exact:true}).click();
  await page.locator('#editor.visible').waitFor();
  await notice.waitFor({state:'hidden'});
  await page.locator('#closeEditor').click();
  await notice.waitFor({state:'visible'});
  await notice.getByRole('button',{name:'لا، ليس الآن',exact:true}).click();
  await notice.waitFor({state:'detached'});
  assert.ok((await page.evaluate(id=>localStorage.getItem('docs-daily-reminder-v1-'+id),uid))?.length);
  await page.reload();await button.waitFor();await page.waitForTimeout(3800);
  assert.equal(await notice.count(),0);
 }finally{await browser?.close();await new Promise(ok=>server.close(ok));}
});
