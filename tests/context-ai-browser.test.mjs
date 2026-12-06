import {openSections} from './work-hub-fixture-nav.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';

test('contextual drafts for minutes and reports require consent and do not modify the record before manual apply and save',{timeout:55000},async()=>{
 const user={id:'usr_context_draft_fixture',name:'حساب اختبار',loginIdentifier:'fixture@example.invalid'};
 const requests=[],writes=[];
 const committee={source_table:'committees',source_record_id:'committee-fixture',kind:'لجنة التوجيه الطلابي',title:'محضر لجنة تجريبي',status:'مسودة',fields:{'القرارات والتوصيات':'النص الأصلي للقرارات','أعضاء اللجنة':'اسم لا يدخل في الطلب'}};
 const server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'https://docs.athat.app'),path=url.pathname;
   if(path.startsWith('/api/')){
    let payload=path==='/api/auth/me'?{ok:true,user}:{ok:true,students:[],records:[],rows:[],peers:[],index:[],categories:[],hasMore:false};
    if(path==='/api/guidance/records'){const {fields,...index}=committee;payload={ok:true,records:[index]};}
    if(path==='/api/guidance/record'&&req.method==='GET')payload={ok:true,record:committee};
    if((path==='/api/guidance/record'&&req.method==='POST')||path==='/api/ai/deepseek'){
     let raw='';for await(const chunk of req)raw+=chunk;const data=JSON.parse(raw);
     if(path==='/api/ai/deepseek'){
      requests.push(data);payload={ok:true,draft:data.mode==='committee-tasks'?'متابعة الخطة\nالمسؤول: غير محدد · الموعد: غير محدد':'عُقد لقاءان إرشاديان.'};
     }else{writes.push(data);payload={ok:true};}
    }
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
  const page=await browser.newPage({viewport:{width:390,height:900},serviceWorkers:'block'});
  page.setDefaultTimeout(6000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.locator('#appMain').waitFor({state:'visible'});
  await openSections(page);await page.locator('#docsEditorialHome [data-editorial=works]').click();
  const card=page.locator('#docs article').filter({hasText:'محضر لجنة تجريبي'});
  await card.getByRole('button',{name:'قراءة المستند',exact:true}).click();
  await page.locator('#docsWorkArticle [data-edit]').click();
  const cloud=page.locator('#docsGuidanceModal');
  const start=cloud.getByRole('button',{name:'حوّل القرارات إلى مهام'});
  const review=page.getByRole('dialog',{name:'راجع النص قبل الإرسال'});
  const send=review.getByRole('button',{name:'أوافق، أرسل النص الظاهر'});
  await start.click();await review.waitFor();
  assert.equal(await review.locator('textarea').first().inputValue(),'');
  assert.deepEqual(requests,[]);
  await review.getByRole('button',{name:'إلغاء'}).click();await review.waitFor({state:'hidden'});
  assert.deepEqual(requests,[]);assert.deepEqual(writes,[]);
  await start.click();await review.locator('textarea').first().fill('قررت اللجنة متابعة الخطة.');
  await send.click();
  const minutes=page.getByRole('dialog',{name:'مسودة متابعة القرارات'});
  await minutes.waitFor();
  assert.deepEqual(requests,[{mode:'committee-tasks',brief:'قررت اللجنة متابعة الخطة.'}]);
  assert.equal(await cloud.locator('[data-field="مسودة متابعة القرارات"]').count(),0);
  await minutes.getByRole('button',{name:'إضافة المسودة إلى السجل'}).click();
  assert.deepEqual(writes,[]);
  assert.equal(await cloud.locator('[data-field="القرارات والتوصيات"]').inputValue(),'النص الأصلي للقرارات');
  await cloud.getByRole('button',{name:'حفظ التعديلات'}).click();
  await page.waitForFunction(()=>!document.querySelector('#docsGuidanceSave').disabled);
  assert.equal(writes.length,1);assert.equal(writes[0].type,'committees');assert.equal(writes[0].id,'committee-fixture');assert.equal(writes[0].status,'مسودة');
  assert.match(writes[0].fields['مسودة متابعة القرارات'],/الموعد: غير محدد/);
  if(await cloud.isVisible())await cloud.getByRole('button',{name:'إغلاق',exact:true}).click();
  if(await page.locator('#docsWorkArticle').isVisible())await page.locator('#docsWorkArticle [data-close]').click();

  await openSections(page);
  await page.locator('#docsEditorialHome [data-editorial="forms"]').click();
  await page.locator('#groups button').filter({hasText:'سجل التقارير الإرشادية في نور'}).click();
  await page.locator('#templates button').getByText('تقرير الإنجاز الأسبوعي',{exact:true}).click();
  const editor=page.locator('#editor.visible');
  await editor.getByRole('button',{name:'صِغ ملخص التقرير'}).click();
  await review.locator('textarea').first().fill('عقد لقاءان إرشاديان.');
  await review.getByLabel(/قياس الأثر المؤكد/).fill('استبانة عامة بعد اللقاء.');
  await send.click();
  const report=page.getByRole('dialog',{name:'مسودة ملخص التقرير'});
  await report.waitFor();
  assert.deepEqual(requests.at(-1),{mode:'report-summary',brief:'عقد لقاءان إرشاديان.'});
  assert.match(await report.getByLabel('مسودة قابلة للتعديل').inputValue(),/استبانة عامة بعد اللقاء/);
  await report.getByRole('button',{name:'إضافة المسودة إلى السجل'}).click();
  await editor.locator('[data-field="مسودة ملخص التقرير"]').waitFor();
  assert.equal(await page.locator('#docStatus').inputValue(),'مسودة');
  assert.equal(await page.locator('#docsEditorSaveStatus').getAttribute('data-state'),'pending');
  assert.equal(writes.length,1);
  await editor.locator('[data-jump=saveDoc]').click();
  await editor.locator('#saveDoc').click();
  await editor.locator('#docsEditorSaveStatus[data-state=saved]').waitFor();
  assert.equal(writes.length,1);
  assert.deepEqual(errors,[]);
  await page.close();
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
