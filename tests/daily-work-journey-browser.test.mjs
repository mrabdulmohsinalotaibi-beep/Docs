import {openSections} from './work-hub-fixture-nav.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import worker from '../worker.js';

async function verifyExecutionDraft(page,entry,field,requests){
 const dialog=page.getByRole('dialog',{name:'صِغ توثيق التنفيذ'});
 const notes=dialog.getByLabel('نقاط التنفيذ');
 const initial=await field.inputValue();
 const originalRequests=requests.length;
 const button=entry.getByRole('button',{name:'صِغ توثيق التنفيذ',exact:true});
 await button.click();await dialog.waitFor();
 assert.equal(await notes.inputValue(),'');
 await notes.fill('رقم خاص ٠٥٥١٢٣٤٥٦٧');
 await dialog.getByRole('button',{name:'معاينة ما سيُرسل'}).click();
 await dialog.getByRole('status').getByText(/احذف البريد/).waitFor();
 const text='نفذنا لقاءً إرشاديًا، ثم ناقشنا أمثلة عامة مع المجموعة.';
 await notes.fill(text);
 await dialog.getByRole('button',{name:'معاينة ما سيُرسل'}).click();
 assert.equal(await dialog.locator('[data-draft-payload]').innerText(),text);
 assert.equal(requests.length,originalRequests);
 await notes.fill(text+' وراجعنا الخطوات.');
 assert.equal(await dialog.getByRole('button',{name:'أوافق، أرسل النص الظاهر'}).isVisible(),false);
 await dialog.getByRole('button',{name:'معاينة ما سيُرسل'}).click();
 await dialog.getByRole('button',{name:'أوافق، أرسل النص الظاهر'}).click();
 const output=dialog.getByLabel(/المسودة المقترحة/);
 await output.waitFor();
 assert.deepEqual(requests.slice(originalRequests),[{mode:'execution-draft',notes:text+' وراجعنا الخطوات.'}]);
 assert.equal(await field.inputValue(),initial);
 const approved='نُفّذ لقاء إرشادي، ونوقشت أمثلة عامة، ثم روجعت الخطوات.';
 await output.fill(approved);
 await dialog.locator('[data-draft-apply]').click();await dialog.waitFor({state:'hidden'});
 assert.equal(await field.inputValue(),approved);
 return approved;
}


const user={id:'usr_daily_work_journey_fixture',name:'حساب تجريبي معزول',schoolName:'مدرسة تجريبية',loginIdentifier:'fixture@example.invalid'};
const secret='only-synthetic-key-79';
const title='برنامج تجريبي: مهارات الاستعداد للاختبارات';
const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jTDUAAAAASUVORK5CYII=','base64');
test('daily user journey from creating a program and witness to print and verified encrypted backup',{timeout:85000},async()=>{
 const draftRequests=[];
 const server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'https://docs.athat.app');
   if(url.pathname==='/api/ai/deepseek'){
    let raw='';for await(const chunk of req)raw+=chunk;
    draftRequests.push(JSON.parse(raw));
    res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({ok:true,draft:'نُفذ لقاء إرشادي ونوقشت أمثلة عامة.'}));return;
   }
   if(url.pathname.startsWith('/api/')){
    const reply=url.pathname==='/api/auth/me'?{ok:true,user}:
      {ok:true,verified:true,students:[],peers:[],records:[],rows:[],index:[],categories:[],messages:[],insights:{},hasMore:false};
    res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify(reply));return;
   }
   const r=await worker.fetch(new Request(url),{});
   res.writeHead(r.status,Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
  }catch(error){res.writeHead(500).end(String(error));}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const origin='http://127.0.0.1:'+server.address().port;
  for(const width of [390,820]){
   const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
   try{
    page.setDefaultTimeout(8000);
    page.on('dialog',d=>d.type()==='prompt'?d.accept(secret):d.accept());
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    const four=process.env.DOCS_JOURNEY_LAYOUT==='four';
    await page.goto(origin+(four?'/?layout=four':'/?layout=classic'));
    const go=async()=>{
     if(four){await page.locator('#docsFourNav [data-destination=programs]').click();await page.locator('#workspace-section [data-subsection=schedule]').click();return;}
     if(!await page.locator('#docsCompactHomeGrid').isVisible())await openSections(page);
     await openSections(page);await page.locator('#docsCompactHomeGrid [data-home-group=management]').click();await page.locator('[data-readiness-schedule]').click();
    };
    const saved=()=>page.locator('#docsEditorSaveStatus[data-state=saved]').waitFor();
    const save=async()=>{
     const step=page.locator('#editor [data-jump=saveDoc]');
     if(await step.isVisible())await step.click();
     await page.locator('#saveDoc').click();
     await saved();
    };
    const card=page.locator('#docsWorkdayBoard article').filter({has:page.getByRole('heading',{name:title,exact:true})});
    const board=page.locator('#docsWorkdayBoard');
    const choose=async key=>board.locator('[data-workday-filter='+key+']').click();
    await page.locator('#appMain').waitFor({state:'visible'});
    await go();
    await board.getByRole('button',{name:'برنامج جديد',exact:true}).click();
    await page.locator('#editor.visible').waitFor();
    await page.locator('#docTitle').fill(title);
    assert.equal(await page.locator('#hijriDate').inputValue(),'');
    await page.locator('#docsProgramExecution').getByText(/احفظ البرنامج أولًا/).waitFor();
    assert.equal(await page.locator('#docsProgramExecution').getByRole('button',{name:'إنشاء منشور مرتبط',exact:true}).count(),0);
    assert.equal(await page.getByLabel('تاريخ التنفيذ الفعلي (هجري)',{exact:true}).count(),1);
    await save();
    await page.locator('#docsProgramExecution').getByRole('button',{name:'إنشاء منشور مرتبط',exact:true}).waitFor();
    await page.locator('#closeEditor').click();
    await go();await choose('unscheduled');await card.waitFor();
    assert.equal(await card.count(),1);
    await card.getByRole('button',{name:'الأسبوع والموعد',exact:true}).click();
    const date=await page.evaluate(()=>{
     const d=new Date(Date.now()+6*86400000);
     const parts=new Intl.DateTimeFormat('en-US-u-ca-islamic-umalqura-nu-latn',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Riyadh'}).formatToParts(d);
     return ['year','month','day'].map(k=>parts.find(p=>p.type===k).value).join('/');
    });
    const schedule=page.locator('#docsWorkdaySchedule');
    await schedule.getByLabel('رقم الأسبوع').fill('10');
    await schedule.getByLabel('موعد العمل (هجري)').fill(date);
    await schedule.getByRole('button',{name:'حفظ الموعد',exact:true}).click();
    await schedule.waitFor({state:'hidden'});
    await choose('upcoming');await card.waitFor();
    assert.match(await card.innerText(),/الأسبوع 10/);
    await card.getByRole('button',{name:'بدء تنفيذ البرنامج',exact:true}).click();
    const execution=page.locator('#docsProgramExecution');
    await execution.waitFor();
    assert.equal(await page.locator('#docStatus').inputValue(),'مسودة');
    await execution.getByRole('button',{name:'بدء التنفيذ',exact:true}).click();
    await execution.getByRole('status').getByText(/تم بدء التنفيذ/).waitFor();
    assert.equal(await page.locator('#docStatus').inputValue(),'قيد التنفيذ');
    await execution.getByRole('button',{name:'إكمال البرنامج',exact:true}).click();
    await execution.getByRole('status').getByText(/لم يُغيّر وضع البرنامج/).waitFor();
    assert.equal(await page.locator('#docStatus').inputValue(),'قيد التنفيذ');
    assert.doesNotMatch(await execution.getByRole('status').innerText(),/أدخل تاريخ السجل/);
    assert.match(await execution.getByRole('status').innerText(),/موعد العمل لا يكفي/);
    await execution.getByRole('button',{name:'حدد التاريخ الآن',exact:true}).click();
    const calendar=page.getByRole('dialog',{name:'اختيار تاريخ هجري'});
    await calendar.locator('.docs-hijri-grid button').first().click();
    assert.equal(await page.locator('#schoolName').inputValue(),'مدرسة تجريبية');
    await execution.getByRole('button',{name:'أكمل وصف التنفيذ',exact:true}).click();
    const documentation=page.locator('#officialFields [data-field="ما تم تنفيذه"]');
    assert.ok(await documentation.evaluate(el=>document.activeElement===el));
    await verifyExecutionDraft(page,execution,documentation,draftRequests);
    assert.equal(await page.locator('#docStatus').inputValue(),'قيد التنفيذ');
    await execution.getByRole('button',{name:'إضافة شاهد',exact:true}).click();
    const input=page.locator('#photoInput');await input.waitFor({state:'visible'});
    await input.setInputFiles({name:'synthetic-witness.png',mimeType:'image/png',buffer:image});
    await page.locator('#evidencePreview img').first().waitFor({state:'attached'});
    await execution.getByRole('button',{name:'إكمال البرنامج',exact:true}).click();
    await execution.getByRole('status').getByText(/حُفظ البرنامج مكتملًا/).waitFor();
    const openPoster=execution.getByRole('button',{name:'إنشاء منشور مرتبط',exact:true});
    await openPoster.click();
    const poster=page.locator('#docsPosterStudio'),savePoster=poster.getByRole('button',{name:'حفظ المنشور',exact:true}),previewPoster=poster.getByRole('button',{name:'معاينة المنشور',exact:true});
    await poster.locator('canvas[data-orientation]').waitFor();
    assert.equal(await poster.locator('[name=programId] option:checked').textContent(),title);
    const persistedProgramId=await poster.locator('[name=programId]').inputValue();assert.ok(persistedProgramId);
    assert.ok(await savePoster.evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight}));
    await poster.locator('[name=title]').fill('منشور تجريبي مرتبط بالبرنامج');
    await poster.locator('[name=body]').fill('إرشادات عامة للتجربة: ابدأ التحضير مبكرًا ودوّن مهامك في ورقة.');
    await poster.locator('[name=evidence]').check();
    await previewPoster.click();assert.ok(await poster.locator('.docs-poster-preview').evaluate(el=>document.activeElement===el));
    assert.ok(await savePoster.evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight}));
    await savePoster.click();await poster.getByRole('status').getByText(/وأُضيف إلى شواهد البرنامج/).waitFor();
    await poster.getByRole('button',{name:'إغلاق',exact:true}).click();
    const linked=execution.getByRole('button',{name:'شاهد: منشور تجريبي مرتبط بالبرنامج',exact:true});
    await linked.click();assert.equal(await poster.locator('[name=programId]').inputValue(),persistedProgramId);
    await savePoster.click();await poster.getByRole('status').getByText(/وأُضيف إلى شواهد البرنامج/).waitFor();
    await poster.getByRole('button',{name:'إغلاق',exact:true}).click();
    assert.equal(await linked.count(),1);
    assert.equal(await page.evaluate(async uid=>{
     const db=await new Promise((ok,no)=>{const r=indexedDB.open('athat-docs-unified-v2-'+uid);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
     try{return await new Promise((ok,no)=>{const r=db.transaction('documents').objectStore('documents').count();r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})}finally{db.close()}
    },user.id),2,'one program and one linked poster only');
    await execution.getByRole('button',{name:'العودة إلى أعمالي اليوم',exact:true}).click();
    await choose('all');await card.waitFor();
    assert.equal(await card.count(),1);
    assert.match(await card.innerText(),/مكتمل/);
    await card.getByText('خيارات البرنامج الأخرى',{exact:true}).click();
    await card.getByRole('button',{name:'عرض الشواهد',exact:true}).click();
    const article=page.locator('#docsWorkArticle');
    const attachments=article.locator('.doc-attachments img');
    await attachments.first().waitFor({state:'attached'});
    assert.equal(await attachments.count(),1);
    assert.equal(await attachments.first().evaluate(img=>img.decode().then(()=>img.naturalWidth)),1);
    const opened=page.waitForEvent('popup');opened.catch(()=>{});
    await article.locator('[data-print]').click();
    const preview=await opened;
    try{
     await preview.getByRole('button',{name:'طباعة / حفظ PDF',exact:true}).waitFor();
     assert.match(await preview.locator('.original-print-queue .doc-a4:not([aria-hidden] *)').innerText(),/مهارات الاستعداد للاختبارات/);
     const pdf=await preview.pdf({preferCSSPageSize:true,printBackground:true});
     assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
     assert.ok(pdf.length>1000);
    }finally{await preview.close();}
    await article.locator('[data-close]').click();
    await page.locator('#docsFixedMenu>summary').click();
    await page.locator('#workspaceSettingsLink').click();
    await page.locator('#docsSettingsHub [data-ds-tab=storage]').click();
    const downloaded=page.waitForEvent('download');downloaded.catch(()=>{});
    await page.locator('#dsBackup').click();
    const backup=await readFile(await (await downloaded).path());
    const envelope=JSON.parse(backup);
    assert.equal(envelope.algorithm,'AES-256-GCM');assert.ok(!backup.toString().includes(title)&&envelope.ciphertext.length>0);
    await page.locator('#dsBackupCheckFile').setInputFiles({name:'journey-backup.json',mimeType:'application/json',buffer:backup});
    await page.locator('#dsBackupSecret').fill(secret);
    await page.locator('#dsBackupPasswordDialog button[value=check]').click();
    await page.locator('#dsBackupFileStatus').filter({hasText:'لم تُستعد أو تتغير بيانات'}).waitFor();
    // Reopen through the same visible entry and ensure there is still exactly one original.
    await page.reload();await page.locator('#appMain').waitFor({state:'visible'});
    await go();await choose('all');await card.waitFor();
    assert.equal(await card.count(),1);
    assert.match(await card.innerText(),/مكتمل/);
    assert.match(await card.innerText(),/الأسبوع 10/);
    assert.deepEqual(errors,[]);
    console.log('PASS daily flow at '+width+' px');
   }finally{await page.close();}
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
