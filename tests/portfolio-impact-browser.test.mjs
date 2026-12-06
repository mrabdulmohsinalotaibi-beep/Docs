import {openSections} from './work-hub-fixture-nav.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';

test('private impact cards use actual measurements and the public PDF includes only reviewed general evidence', {timeout:55000},async()=>{
 const user={id:'usr_portfolio_impact_fixture',name:'PRIVATE_USER_IMPACT',loginIdentifier:'impact@example.invalid'};
 const server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'https://docs.athat.app');
   if(url.pathname.startsWith('/api/')){
    const payload=url.pathname==='/api/auth/me'?{ok:true,user}:{ok:true,students:[],peers:[],records:[],rows:[],index:[],categories:[],insights:{},hasMore:false};
    res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify(payload));return;
   }
   const response=await worker.fetch(new Request(url),{});
   res.writeHead(response.status,Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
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
    await page.goto(origin);await page.locator('#appMain').waitFor({state:'visible'});
    const original=await page.evaluate(async id=>{
     const canvas=document.createElement('canvas');canvas.width=120;canvas.height=48;
     const ctx=canvas.getContext('2d');ctx.fillStyle='#cec8aa';ctx.fillRect(0,0,120,48);
     const all=canvas.toDataURL('image/png');ctx.fillStyle='#111';ctx.fillRect(0,0,120,48);
     const personal=canvas.toDataURL('image/png');
     const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('athat-docs-unified-v2-'+id);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
     try{await new Promise((resolve,reject)=>{
      const t=db.transaction(['documents','cloudSnapshots'],'readwrite'),docs=t.objectStore('documents'),plans=t.objectStore('cloudSnapshots');
      const base={kind:'البرامج والأعمال',status:'مكتمل',hijriDate:'1448/05/09',created:new Date().toISOString()};
      docs.put({...base,id:'PRIVATE_MEASURED_ID',title:'PRIVATE_MEASURED_TITLE',photos:[all,all],fields:{'الملاحظة':'PRIVATE_OBSERVATION','ما تم تنفيذه':'PRIVATE_ACTION'}});
      docs.put({...base,id:'PRIVATE_LINKED_ID',title:'PRIVATE_STUDENT_TITLE',studentKey:'PRIVATE_STUDENT_KEY',studentName:'PRIVATE_STUDENT_NAME',photos:[personal]});
      docs.put({...base,id:'PRIVATE_UNMEASURED_ID',title:'PRIVATE_UNMEASURED_TITLE',fields:{'النتائج':'PRIVATE_RESULT_NOT_MEASURED'}});
      docs.put({...base,id:'PRIVATE_DRAFT_ID',title:'PRIVATE_DRAFT_TITLE',status:'مسودة'});
      const key='followup:local:PRIVATE_MEASURED_ID';
      plans.put({id:key,kind:'local-followup',plan:{id:key,type:'local',sourceId:'PRIVATE_MEASURED_ID',metric:'PRIVATE_METRIC',before:5,after:2,status:'approved'}});
      t.oncomplete=resolve;t.onabort=()=>reject(t.error);
     });}finally{db.close();}
     return {all,personal};
    },user.id);
    await page.waitForLoadState('networkidle');await page.reload();await page.locator('#appMain').waitFor({state:'visible'});
    await openSections(page);await page.locator('#docsCompactHomeGrid [data-home-group="documentation"]').click();
    await page.locator('#workspace-section [data-subsection="portfolio"]').click();
    await page.locator('#workspace-section [data-section-action="main"]').click();
    await page.getByLabel('فترة ملف الإنجاز').selectOption('all');
    const privateCards=page.locator('#docs .portfolio-highlights article');
    await privateCards.first().getByRole('heading',{name:'PRIVATE_MEASURED_TITLE',exact:true}).waitFor();
    assert.equal(await privateCards.count(),3);
    assert.match(await privateCards.first().textContent(),/PRIVATE_OBSERVATION.*PRIVATE_ACTION.*قبلي 5 · بعدي 2 · التغير المسجّل -3/u);
    assert.match(await privateCards.filter({hasText:'PRIVATE_UNMEASURED_TITLE'}).textContent(),/الأثر لم يُقَس بعد/);
    assert.equal(await privateCards.filter({hasText:'PRIVATE_DRAFT_TITLE'}).count(),0);
    await page.locator('#printPortfolio').click();
    const share=page.locator('#docsPortfolioShare'),publicPreview=share.locator('[data-preview]');
    await share.waitFor();
    assert.equal(await publicPreview.locator('img').count(),0);
    assert.doesNotMatch(await publicPreview.innerHTML(),/PRIVATE_/);
    await share.getByText('مراجعة الشواهد لنسخة العرض (اختياري)',{exact:true}).click();
    const review=share.locator('[data-select-proof]');
    await review.locator('img').waitFor();
    assert.equal(await review.locator('img').count(),1,'duplicates and the linked record photo are not offered');
    assert.equal(await review.locator('img').getAttribute('src'),original.all);
    assert.equal(await review.getByRole('button',{name:'إضافة الشاهد لنسخة العرض'}).isDisabled(),true);
    assert.equal(await publicPreview.locator('img').count(),0);
    await review.getByRole('checkbox',{name:'راجعت هذا الشاهد وهو خالٍ من البيانات المعرّفة'}).check();
    await review.getByRole('button',{name:'إضافة الشاهد لنسخة العرض'}).click();
    await publicPreview.locator('img').waitFor();
    assert.match(await publicPreview.locator('img').getAttribute('src'),/^data:image\/jpeg;base64,/);
    assert.doesNotMatch(await publicPreview.innerHTML(),/PRIVATE_/);
    assert.ok(!(await publicPreview.innerHTML()).includes(original.personal));
    if(process.env.DOCS_BROWSER_ENGINE!=='webkit'){
     const opened=page.waitForEvent('popup');opened.catch(()=>{});
     await share.getByRole('button',{name:'طباعة أو حفظ PDF بحجم A4'}).click();
     const popup=await opened;
     await popup.locator('.portfolio-approved-image').waitFor();
     const html=await popup.content();assert.match(html,/@page\{size:A4/);assert.doesNotMatch(html,/PRIVATE_/);
     assert.equal(await popup.locator('.portfolio-approved-image').count(),1);
     await popup.close();
    }
    await review.getByRole('button',{name:'إزالة الشاهد من نسخة العرض'}).click();
    assert.equal(await publicPreview.locator('img').count(),0);
    await share.getByRole('button',{name:'إغلاق',exact:true}).click();
    await page.locator('#printPortfolio').click();
    await share.waitFor();assert.equal(await share.locator('[data-preview] img').count(),0);
   }finally{await page.close();}
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
