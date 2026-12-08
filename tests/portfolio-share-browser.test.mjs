import {openSections} from './work-hub-fixture-nav.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';

test('the actual portfolio preview and A4 print carry aggregates, not private records', {timeout:45000},async()=>{
 const user={id:'usr_portfolio_privacy_fixture',name:'PRIVATE_USER_MARK',loginIdentifier:'fixture@example.invalid'};
 const server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'https://docs.athat.app');
   if(url.pathname.startsWith('/api/')){
    const reply=url.pathname==='/api/auth/me'?{ok:true,user}:{ok:true,students:[],peers:[],records:[],rows:[],index:[],categories:[],insights:{},hasMore:false};
    res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify(reply));return;
   }
   const response=await worker.fetch(new Request(url),{});
   const body=url.searchParams.has('fixture-redraw')?(await response.text()).replace(
    'function docsRenderProfessionalPortfolio(rows){',
    'window.testPortfolioRedraw=()=>draw();function docsRenderProfessionalPortfolio(rows){'
   ):Buffer.from(await response.arrayBuffer());
   res.writeHead(response.status,Object.fromEntries(response.headers)).end(body);
  }catch{res.writeHead(500).end();}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const origin='http://127.0.0.1:'+server.address().port;
  for(const viewport of [{width:390,height:820},{width:820,height:1180}]){
   const page=await browser.newPage({viewport,serviceWorkers:'block'});
   try{
    await page.goto(origin+'/?fixture-redraw=1');await page.locator('#appMain').waitFor({state:'visible'});
    await page.evaluate(async id=>{
     const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('athat-docs-unified-v2-'+id);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
     try{await new Promise((resolve,reject)=>{
      const t=db.transaction('documents','readwrite');
      t.objectStore('documents').put({id:'PRIVATE_ID_MARK',title:'PRIVATE_TITLE_MARK',studentName:'PRIVATE_STUDENT_MARK',body:'PRIVATE_BODY_MARK',kind:'البرامج والأعمال',hijriDate:'1448/05/09',status:'مكتمل',created:new Date().toISOString(),fields:{'الهدف':'PRIVATE_GOAL_MARK'},photos:['data:image/png;base64,PRIVATE_PHOTO_MARK']});
      t.oncomplete=resolve;t.onabort=()=>reject(t.error);
     });}finally{db.close();}
    },user.id);
    await page.reload();await page.locator('#appMain').waitFor({state:'visible'});
    await openSections(page);await page.locator('#docsCompactHomeGrid [data-home-group="documentation"]').click();
    await page.locator('#workspace-section [data-subsection="portfolio"]').click();
    await page.locator('#workspace-section [data-section-action="main"]').click();
    await page.getByLabel('فترة ملف الإنجاز').selectOption('custom');
    await page.getByLabel('بداية الفترة').fill('1448/05/08');
    await page.evaluate(()=>window.testPortfolioRedraw());
    assert.equal(await page.getByLabel('فترة ملف الإنجاز').inputValue(),'custom');
    assert.equal(await page.getByLabel('بداية الفترة').inputValue(),'1448/05/08');
    await page.getByLabel('نهاية الفترة').fill('1448/05/10');
    await page.getByRole('button',{name:'عرض الفترة',exact:true}).click();
    // The fixture record also exists in the default term; its presence alone cannot prove application.
    await page.locator('#docs [data-period-summary]').getByText('فترة مخصصة · 1448/05/08 إلى 1448/05/10 هـ',{exact:true}).waitFor();
    await page.locator('#docs').getByText('PRIVATE_TITLE_MARK',{exact:true}).waitFor();
    await page.locator('#printPortfolio').click();
    const share=page.locator('#docsPortfolioShare');
    await share.waitFor();
    assert.match(await share.textContent(),/فترة مخصصة/);
    assert.match(await share.textContent(),/أقل من 5/);
    assert.doesNotMatch(await share.innerHTML(),/PRIVATE_|1448\/05\/0[89]|1448\/05\/10/);
    assert.equal(await share.locator('img,video,iframe,audio,object').count(),0);
    assert.ok(await share.evaluate(el=>el.getBoundingClientRect().width<=innerWidth));
    // Native print UI cannot reliably be dismissed by headless WebKit.
    if(process.env.DOCS_BROWSER_ENGINE!=='webkit'){
     const opened=page.waitForEvent('popup');
     await share.getByRole('button',{name:'طباعة أو حفظ PDF بحجم A4',exact:true}).click();
     const print=await opened;
     await print.getByRole('heading',{name:'ملف الإنجاز المهني',exact:true}).waitFor();
     const html=await print.content();
     assert.match(html,/@page\{size:A4/);
     assert.doesNotMatch(html,/PRIVATE_|1448\/05\/0[89]|1448\/05\/10|<img|<iframe/);
     await print.close();
    }
   }finally{await page.close();}
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
