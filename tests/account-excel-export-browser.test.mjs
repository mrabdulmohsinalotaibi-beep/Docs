import {openSections} from './work-hub-fixture-nav.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import worker from '../worker.js';
test('account storage downloads a private or redacted Excel workbook without changing records', {timeout:45000},async()=>{
 const owner='usr_aaaaaaaaaaaaaaaaaaaa';
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path.startsWith('/api/')){
   const user={id:owner,name:'حساب اختبار',loginIdentifier:'test@example.invalid'};
   const result=path==='/api/auth/me'?{ok:true,user}:{ok:true,peers:[],students:[],records:[],rows:[],index:[],categories:[],hasMore:false};
   res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(result));return;
  }
  const response=await worker.fetch(new Request('https://docs.athat.app'+path),{});
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:768,height:1024},acceptDownloads:true}), failures=[];
  page.on('pageerror',e=>failures.push(e.message));
  page.on('dialog',d=>d.accept());
  const origin='http://127.0.0.1:'+server.address().port;
  await page.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  await page.goto(origin);
  await page.locator('#authGate').waitFor({state:'hidden'});
  await page.evaluate(async owner=>{
   const database=await new Promise((resolve,reject)=>{const r=indexedDB.open('athat-docs-unified-v2-'+owner);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
   try{await new Promise((resolve,reject)=>{const tx=database.transaction('documents','readwrite');tx.objectStore('documents').put({id:'mock-excel-001',title:'TEST_PRIVATE_STUDENT_MARKER',kind:'عمل',status:'مسودة',fields:{note:'=1+1'}});tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});}finally{database.close();}
  },owner);
  await openSections(page);await page.locator('#docsCompactHomeGrid').getByRole('button',{name:/الإعدادات/}).click();
  await page.getByRole('button',{name:/الحفظ والاستعادة.*النسخ الاحتياطية/}).click({timeout:7000});
  await page.locator('#dsPanelStorage details').filter({hasText:'خيارات متقدمة'}).locator('summary').click();
  const download=async id=>{
   const [saved]=await Promise.all([page.waitForEvent('download'),page.locator(id).click()]);
   assert.match(saved.suggestedFilename(),/\.xlsx$/);
   return (await readFile(await saved.path())).toString('utf8');
  };
  assert.match(await download('#dsExcelPrivate'),/TEST_PRIVATE_STUDENT_MARKER/);
  assert.doesNotMatch(await download('#dsExcelReview'),/TEST_PRIVATE_STUDENT_MARKER|mock-excel-001/);
  assert.match(await page.locator('#dsExcelStatus').textContent(),/المستندات المحلية: 1/);
  const ids=await page.evaluate(async owner=>{
   const database=await new Promise((resolve,reject)=>{const r=indexedDB.open('athat-docs-unified-v2-'+owner);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
   try{return await new Promise((resolve,reject)=>{const r=database.transaction('documents').objectStore('documents').getAllKeys();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});}finally{database.close();}
  },owner);
  assert.deepEqual(ids,['mock-excel-001']);
  assert.deepEqual(failures,[]);
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
