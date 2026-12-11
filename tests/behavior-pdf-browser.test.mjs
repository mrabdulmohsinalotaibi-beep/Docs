import {openSections} from './work-hub-fixture-nav.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';
import {unlockCaseCipher} from '../src/fieldwork-case-crypto.mjs';

for(const partial of [false,true])test((partial?'Partial: ':'')+'borderless behavior PDF from the actual menu creates only local encrypted drafts; ruled replay is a no-op',{timeout:90000},async()=>{
 const borderless=await readFile(new URL('./fixtures/behavior/synthetic-borderless.pdf',import.meta.url));
 const fixture=await readFile(new URL('./fixtures/behavior/synthetic-report.pdf',import.meta.url));
 const user={id:'usr_behavior_pdf_fixture',name:'حساب تجريبي',schoolName:'مدرسة تجريبية',loginIdentifier:'fixture@example.invalid'};
 const students=[
  {key:'alpha',name:'طالب تجريبي ألف',grade:'الأول المتوسط',classroom:'1',student_no:'test01'},
  {key:'beta-2',name:'طالب تجريبي باء',grade:'الثاني المتوسط',classroom:'2',student_no:'test02'},
  {key:'beta-3',name:'طالب تجريبي باء',grade:'الثاني المتوسط',classroom:'3',student_no:'test03'}
 ];
 if(partial)students.pop();
 const writes=[], assets=new Set();
 const server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'https://docs.athat.app'),path=url.pathname;
   if(req.method==='POST'){let payload='';for await(const part of req)payload+=part;writes.push({path,payload});}
   if(path.startsWith('/behavior-pdf-'))assets.add(path);
   if(path.startsWith('/api/')){
    res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify({ok:true,user,students:path==='/api/students'?students:[],peers:[],records:[],rows:[],index:[],categories:[],messages:[],insights:{},hasMore:false}));return;
   }
   const r=await worker.fetch(new Request(url),{});
   res.writeHead(r.status,Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
  }catch(e){res.writeHead(500).end(String(e));}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const origin='http://127.0.0.1:'+server.address().port;
  const page=await browser.newPage({viewport:{width:partial?820:390,height:830},serviceWorkers:'block'});
  page.setDefaultTimeout(8000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const password='only-synthetic-42';
  const external=new Set();page.on('request',r=>{if(!r.url().startsWith(origin))external.add(r.url())});
  await page.goto(origin);
  const dialog=page.getByRole('dialog',{name:'استيراد كشف السلوك والمواظبة'});
  const open=async()=>{
   await page.locator('#appMain').waitFor({state:'visible'});
   await openSections(page);await page.locator('#docsCompactHomeGrid [data-home-group="student-affairs"]').click();
   await page.locator('#workspace-section [data-subsection="behavior"]').click();
   await page.getByRole('button',{name:/استيراد كشف السلوك PDF/}).click();
   await dialog.waitFor();
  };
  const snapshot=()=>page.evaluate(uid=>new Promise((resolve,reject)=>{
   const r=indexedDB.open('athat-docs-unified-v2-'+uid);
   r.onerror=()=>reject(r.error);r.onsuccess=()=>{const d=r.result,q=d.transaction('cloudSnapshots').objectStore('cloudSnapshots').getAll();q.onerror=()=>{d.close();reject(q.error)};q.onsuccess=()=>{d.close();resolve(q.result)};};
  }),user.id);
  const localRows=async()=>(await snapshot()).filter(x=>x.caseId?.startsWith('behavior-pdf-'));
  const linkedDraft=async()=>{
   await dialog.getByRole('button',{name:'إغلاق',exact:true}).click();
   await openSections(page);await page.locator('#docsCompactHomeGrid [data-home-group=student-affairs]').click();
   await page.locator('#workspace-section [data-subsection=students]').click();
   await page.locator('#workspace-section [data-section-action=main]').click();
   await page.locator('#studentRoster button').filter({hasText:students[0].name}).click();
   await page.locator('#student360Detail').getByRole('button',{name:'مسودات سلوك الطالب',exact:true}).click();
   const linked=page.getByRole('dialog',{name:'مسودات سلوك الطالب'});
   await linked.getByRole('button',{name:'فتح المسودة',exact:true}).click();
   await linked.getByRole('heading',{name:'مسودة · '+students[0].name}).waitFor();
   assert.match(await linked.getByLabel('ملاحظات',{exact:true}).inputValue(),/مراجعة اصطناعية للأولى فقط/);
   await linked.getByRole('button',{name:'إغلاق',exact:true}).click();
  };
  await page.goto(origin+'/works');
  await page.locator('#docsWorksTable').getByRole('button',{name:'استيراد كشف السلوك PDF',exact:true}).click();await dialog.waitFor();
  await dialog.getByLabel('كلمة مرور تشفير الحالات').fill(password);
  await dialog.getByRole('button',{name:'فتح التشفير',exact:true}).click();
  const upload=dialog.getByLabel('اختيار كشف PDF');
  await upload.setInputFiles({name:'synthetic-borderless.pdf',mimeType:'application/pdf',buffer:borderless});
  await dialog.getByRole('heading',{name:'معاينة الصفوف'}).waitFor({timeout:20000});
  assert.equal(await dialog.locator('details').count(),3);
  assert.equal(await dialog.getByText(/ · مطابق$/).count(),partial?2:3);
  assert.equal((await localRows()).length,0,'preview must never write');
  const create=dialog.getByRole('button',{name:'إنشاء المسودات وفتح الأولى'});
  if(partial){
   const acceptance=dialog.getByRole('checkbox',{name:/أفهم أن الصفوف/});
   const preview=dialog.locator('#docsBehaviorPdfSummary');
   assert.match(await preview.textContent(),/صفوف مطابقة أو محددة: 2 .* ستبقى خارج الحفظ: 1/);
   assert.equal(await create.isDisabled(),true);
   assert.equal((await localRows()).length,0);
   await dialog.getByRole('button',{name:'إلغاء المعاينة',exact:true}).click();
   assert.equal((await localRows()).length,0,'cancelling partial import must not write');
   await upload.setInputFiles({name:'partial-review.pdf',mimeType:'application/pdf',buffer:borderless});
   await preview.waitFor();
   await acceptance.check();
   assert.equal(await create.isEnabled(),true);
   await create.click();
   await dialog.getByText(/تم إنشاء 2 مسودة · مكرر 0 · لم يُستورد 1 · الإجمالي 3/).waitFor();
  }else await create.click();
  await dialog.getByRole('heading',{name:'مسودة · طالب تجريبي ألف'}).waitFor();
  assert.equal(await dialog.getByLabel('التاريخ',{exact:true}).inputValue(),'١٤٤٨/٠٦/٢٠');
  assert.match(await dialog.getByLabel('الوصف',{exact:true}).inputValue(),/شارك في ترتيب ركن القراءة/);
  await dialog.getByLabel('ملاحظات',{exact:true}).fill('مراجعة اصطناعية للأولى فقط');
  await dialog.getByRole('button',{name:'حفظ والمراجعة التالية'}).click();
  await dialog.getByText(/الفصل: ٢ · صف الكشف: ٢/).waitFor();
  assert.equal(await dialog.getByLabel('درجة المخالفة',{exact:true}).inputValue(),'الأولى');
  assert.equal(await dialog.getByLabel('الحسم',{exact:true}).inputValue(),'١');
  assert.equal(await dialog.getByLabel('ملاحظات',{exact:true}).inputValue(),'');
  if(partial){
   await dialog.getByRole('button',{name:'العودة إلى المسودات'}).click();
   await upload.setInputFiles({name:'same-report.pdf',mimeType:'application/pdf',buffer:fixture});
   await dialog.getByRole('heading',{name:'معاينة الصفوف'}).waitFor({timeout:20000});
   assert.match(await dialog.locator('#docsBehaviorPdfSummary').textContent(),/مكررة لن تُنشأ: 2/);
   await dialog.getByRole('checkbox',{name:/أفهم أن الصفوف/}).check();
   await create.click();
   await dialog.getByText(/لم تُنشأ مسودات جديدة · مكرر 2 · لم يُستورد 1 · الإجمالي 3/).waitFor();
   assert.equal((await localRows()).length,2);
   await linkedDraft();
   assert.deepEqual(errors,[]);
   return;
  }
  await dialog.getByRole('button',{name:'حفظ والمراجعة التالية'}).click();
  await dialog.getByText(/الفصل: ٣ · صف الكشف: ٣/).waitFor();
  assert.equal(await dialog.getByLabel('التاريخ',{exact:true}).inputValue(),'١٤٤٨/٠٦/٢٢');
  await dialog.getByRole('button',{name:'العودة إلى المسودات'}).click();
  await upload.setInputFiles({name:'same-report.pdf',mimeType:'application/pdf',buffer:fixture});
  await dialog.getByRole('heading',{name:'معاينة الصفوف'}).waitFor({timeout:20000});
  await dialog.getByRole('button',{name:'إنشاء المسودات وفتح الأولى'}).click();
  await dialog.getByText(/لم تُنشأ مسودات جديدة · مكرر 3 · لم يُستورد 0 · الإجمالي 3/).waitFor();
  await upload.setInputFiles({name:'broken.pdf',mimeType:'application/pdf',buffer:Buffer.from('not a pdf file')});
  await dialog.getByText(/ليس PDF صالحًا/).waitFor();
  const all=await snapshot(),config=all.find(x=>x.id==='fieldwork-cipher-config'),saved=await localRows();
  assert.equal(saved.length,3);
  assert.doesNotMatch(JSON.stringify(saved),/طالب تجريبي|مراجعة اصطناعية/);
  const cipher=await unlockCaseCipher(password,config.salt);
  const rows=(await Promise.all(saved.map(x=>cipher.open(user.id,x)))).sort((a,b)=>a.index-b.index);
  assert.deepEqual(rows.map(x=>[x.studentId,x.status,x.reviewed]),[['alpha','draft',true],['beta-2','draft',true],['beta-3','draft',false]]);
  assert.equal(rows[0].row.notes,'مراجعة اصطناعية للأولى فقط');
  assert.equal(rows[0].row.description.includes('النشاط.'),true);
  assert.match(rows[2].row.notes,/اسم مكرر/);
  // Isolated real IndexedDB: a roster change during asynchronous encryption must abort the whole write.
  const identityCheck=await page.evaluate(async ({password,salt,row})=>{
   const api=window.docsFieldwork;
   const db=await new Promise((resolve,reject)=>{const request=indexedDB.open('synthetic-behavior-identity-regression',1);request.onupgradeneeded=()=>request.result.createObjectStore('cloudSnapshots',{keyPath:'id'});request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)});
   const owner='synthetic-account',cipher=await api.unlockCaseCipher(password,salt);
   let matches=true;
   const session={accountId:owner,database:db,caseCipher:{open:(...args)=>cipher.open(...args),seal:async(...args)=>{const result=await cipher.seal(...args);matches=false;return result}}};
   const repo=api.behaviorPdfRepository({database:db,session,currentSession:()=>session,studentIds:()=>new Set(['alpha']),studentMatches:()=>matches,validDate:v=>api.behaviorPdfDate(v,api.attendanceHijri)});
   const count=()=>new Promise((resolve,reject)=>{const q=db.transaction('cloudSnapshots').objectStore('cloudSnapshots').count();q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)});
   try{
    let rejected=false;
    try{await repo.create([{studentId:'alpha',row}],{confirmed:true})}catch(e){rejected=/مطابقة الهوية/.test(e.message)}
    const afterChanged=await count();
    matches=true;session.caseCipher=cipher;
    const first=await repo.create([{studentId:'alpha',row}],{confirmed:true});
    const repeated=await repo.create([{studentId:'alpha',row}],{confirmed:true});
    return {rejected,afterChanged,added:first.added.length,skipped:repeated.skipped,total:await count()};
   }finally{db.close();indexedDB.deleteDatabase('synthetic-behavior-identity-regression')}
  },{password,salt:config.salt,row:rows[0].row});
  assert.deepEqual(identityCheck,{rejected:true,afterChanged:0,added:1,skipped:1,total:1});
  assert.equal(assets.size,2);
  for(const write of writes){
   assert.equal(write.path,'/api/device-sync'); // unrelated startup signaling
   const payload=JSON.parse(write.payload);
   assert.ok(Object.keys(payload).every(key=>['action','device','heartbeat'].includes(key)));
   assert.equal(payload.action,'poll');
   assert.doesNotMatch(write.payload,/طالب تجريبي|behavior-pdf|synthetic\.pdf/);
  }
  assert.deepEqual([...external],[]);
  await linkedDraft();
  assert.deepEqual(errors,[]);
  await page.setViewportSize({width:820,height:1100});await page.reload();await open();
  await dialog.getByLabel('كلمة مرور تشفير الحالات').fill(password);
  await dialog.getByRole('button',{name:'فتح التشفير',exact:true}).click();
  await dialog.getByRole('button',{name:'متابعة أول مسودة'}).click();
  await dialog.getByText(/الفصل: ٣ · صف الكشف: ٣/).waitFor();
  await linkedDraft();
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await new Promise(ok=>server.close(ok));}
});
