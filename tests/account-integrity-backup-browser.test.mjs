// The browser uses only a synthetic account and loopback HTTP. Never use a live backup here.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';

const owner='usr_integrity_browser_fixture',secret='synthetic-password-123';
const evidenceId='95af95ab-9bec-4867-91df-ce9fa6a3b411';
const missingEvidenceId='95af95ab-9bec-4867-91df-ce9fa6a3b412';
const getFixture=(accountId=owner)=>({
 app:'ATHAT-DOCS-LOCAL-FULL',version:3,accountId,createdAt:new Date().toISOString(),
 documents:[{id:'existing',title:'لا تستبدل الأصل',kind:'مهام الخطة'},{id:'recover-me',title:'اختبار الاستعادة',kind:'مهام الخطة'}],
 snapshots:[{id:'guidance:programs:p1',kind:'guidance',record:{source_table:'programs',source_record_id:'p1'}}],deletions:[{id:'existing',deletedAt:new Date().toISOString()}],
 messages:[],planFiles:[],mirrorResponses:[],mirrorFiles:[{id:'/api/account/evidence-export?id='+missingEvidenceId,name:'شاهد تجريبي',
 blob:{__docsBlob:true,base64:'c3ludGhldGlj',type:'text/plain'}}],localSettings:{}
});
async function encryptedFile(data,keyPhrase=secret){
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),iterations=250000;
 const root=await crypto.subtle.importKey('raw',new TextEncoder().encode(keyPhrase),'PBKDF2',false,['deriveKey']);
 const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations,hash:'SHA-256'},root,{name:'AES-GCM',length:256},false,['encrypt']);
 const enc=bytes=>Buffer.from(bytes).toString('base64');
 const ciphertext=enc(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify(data))));
 return {name:'synthetic-backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
  format:'ATHAT-DOCS-ENCRYPTED-BACKUP',version:1,iterations,salt:enc(salt),iv:enc(iv),ciphertext
 }))};
}
async function waitText(locator,marker){
 for(let i=0;i<100;i++){
  const text=await locator.textContent();
  if(text?.includes(marker))return text;
  await new Promise(resolve=>setTimeout(resolve,60));
 }
 assert.fail('Expected '+marker+' in: '+await locator.textContent());
}
async function seedDevice(page,includeCompleteEvidence){
 await page.evaluate(async ({owner,evidenceId,missingEvidenceId,includeCompleteEvidence,portableBytes})=>{
  const open=(name,stores)=>new Promise((ok,no)=>{
   const req=indexedDB.open(name);
   req.onupgradeneeded=()=>{for(const store of stores)req.result.createObjectStore(store,{keyPath:'id'})};
   req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error)
  });
  const write=(d,store,items)=>new Promise((ok,no)=>{
   const tx=d.transaction(store,'readwrite'),o=tx.objectStore(store);
   for(const row of items)o.put(row);tx.oncomplete=ok;tx.onabort=()=>no(tx.error)
  });
  const d=await open('athat-docs-unified-v2-'+owner,['documents','cloudSnapshots','deletions']);
  const m=await open('athat-docs-account-mirror-v1-'+owner,['responses','files','dailyBackups']);
  try{
   await write(d,'documents',[{id:'existing',title:'الأصل على الجهاز',kind:'مهام الخطة'}]);
   await write(d,'cloudSnapshots',[
    {id:'index:a4',records:[{source_record_id:'a1'}],downloadedAt:new Date().toISOString()},
    {id:'index:guidance',records:[{source_table:'programs',source_record_id:'p1'}],downloadedAt:new Date().toISOString()},
    {id:'a4:a1',record:{source_record_id:'a1',evidence:[{url:'/api/students/evidence-file?id='+evidenceId},{url:'/api/students/evidence-file?id='+missingEvidenceId}]}}
   ]);
   if(includeCompleteEvidence)await write(m,'responses',[
    {id:'/api/account/device-export?table=docs_evidence_files&offset=0',payload:{ok:true,table:'docs_evidence_files',offset:0,hasMore:false,rows:[{evidence_source_id:evidenceId},{evidence_source_id:missingEvidenceId}]}}
   ]);
   const localEvidence=portableBytes?{blobBytes:new TextEncoder().encode('fixture').buffer,type:'text/plain'}:{blob:new Blob(['fixture'])};
   await write(m,'files',[{id:'/api/account/evidence-export?id='+evidenceId,...localEvidence}]);
  }finally{d.close();m.close();}
 },{owner,evidenceId,missingEvidenceId,includeCompleteEvidence,portableBytes:process.env.DOCS_BROWSER_ENGINE==='webkit'});
}
async function localDocs(page){
 return page.evaluate(id=>new Promise((ok,no)=>{
  const q=indexedDB.open('athat-docs-unified-v2-'+id);
  q.onerror=()=>no(q.error);q.onsuccess=()=>{
   const d=q.result, t=d.transaction('documents').objectStore('documents').getAll();
   t.onsuccess=()=>{d.close();ok(t.result.map(row=>[row.id,row.title]))};
   t.onerror=()=>{d.close();no(t.error)};
  };
 }),owner);
}
test('scan distinguishes partial from verified device indexes; encrypted verification never restores; actual restore is add-only',{timeout:80000},async()=>{
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(path.startsWith('/api/')){
   const signed=path==='/api/auth/me',user={id:owner,name:'حساب تجريبي',loginIdentifier:'fixture@example.invalid'};
   res.writeHead(signed?200:503,{'content-type':'application/json','cache-control':'no-store'});
   res.end(JSON.stringify(signed?{ok:true,user}:{ok:false,code:'OFFLINE_FIXTURE'}));return;
  }
  const response=await worker.fetch(new Request('https://docs.athat.app'+path),{});
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const file=await encryptedFile(getFixture());
  for(const width of [390,800,1280]){
   const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
   try{
    page.setDefaultTimeout(7000);
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    page.on('dialog',dialog=>dialog.accept(dialog.type()==='prompt'?secret:undefined));
    await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'load'});
    await page.locator('#authGate').waitFor({state:'hidden'});
    await page.locator('#docsFixedMenu>summary').click();
    await page.locator('#workspaceSettingsLink').click();
    await page.locator('#docsSettingsHub [role=tab][data-ds-tab=storage]').click();
    await page.locator('#dsPanelStorage').waitFor({state:'visible'});
    assert.equal(await page.locator('#docsIntegrityScan').isVisible(),false);
    assert.equal(await page.locator('#dsApplyCheckedBackup').isVisible(),false);
    await page.locator('#dsPanelStorage details').filter({hasText:'خيارات متقدمة'}).locator('summary').click();
    await seedDevice(page,false);
    await page.locator('#docsIntegrityScan').click();
    const metrics=page.locator('#docsIntegrityMetrics');
    await waitText(page.locator('#docsIntegrityNotice'),'غير متاحة. العدد الكلي للمرفقات الناقصة غير معروف.');
    await waitText(metrics,'غير معروف (المؤكد 1)');
    assert.equal(await metrics.locator('article').filter({hasText:'مرفقات محفوظة فعليًا'}).locator('strong').textContent(),'1','aliases count this one attachment once');
    assert.equal(await metrics.locator('article').filter({hasText:'سجلات الحساب غير المنسوخة'}).locator('strong').textContent(),'1');
    await seedDevice(page,true);
    await page.locator('#docsIntegrityScan').click();
    await waitText(page.locator('#docsIntegrityNotice'),'نقص المرفقات محسوب');
    assert.equal(await metrics.locator('article').filter({hasText:'مرفقات غير محفوظة'}).locator('strong').textContent(),'1');
    assert.equal(await page.locator('#dsPanelStorage').evaluate(el=>el.scrollWidth<=el.clientWidth+2),true);
    assert.equal(await page.locator('#docsIntegrityScan').count(),1);
    const status=page.locator('#dsBackupFileStatus');
    const input=page.locator('#dsBackupCheckFile');
    // A check can decrypt this file when every service endpoint except sign-in is offline.
    const check=async fixture=>{
     await input.setInputFiles(fixture);
     const password=page.locator('#dsBackupPasswordDialog #dsBackupSecret');
     await password.fill(secret);
     await page.locator('#dsBackupPasswordDialog button[value=check]').click();
    };
    await check(file);
    const report=await waitText(status,'لم تُستعد أو تتغير بيانات.');
    assert.match(report,/2 مستندًا، 1 لقطة سجل، 1 ملفًا/);
    assert.deepEqual(await localDocs(page),[['existing','الأصل على الجهاز']]);
    if(width===390){
     await check(await encryptedFile(getFixture('usr_foreign_test_owner')));
     await waitText(status,'النسخة تخص حسابًا مختلفًا');
     await check(await encryptedFile(getFixture(),'other-synthetic-passcode'));
     await waitText(status,'كلمة مرور النسخة غير صحيحة أو الملف تالف');
     assert.deepEqual(await localDocs(page),[['existing','الأصل على الجهاز']]);
     assert.equal(await page.locator('#dsApplyCheckedBackup').isVisible(),false);
     const chooser=page.waitForEvent('filechooser');
     await page.locator('#dsVerifyBackup').click();
     await (await chooser).setFiles(file);
     await page.locator('#dsBackupSecret').fill(secret);
     await page.locator('#dsBackupPasswordDialog button[value=check]').click();
     await waitText(status,'لم تُستعد أو تتغير بيانات.');
     await page.locator('#dsCancelCheckedBackup').click();
     assert.equal(await page.locator('#dsApplyCheckedBackup').isVisible(),false);
     assert.deepEqual(await localDocs(page),[['existing','الأصل على الجهاز']]);
     await check(file);
     await page.locator('#dsApplyCheckedBackup').click();
     await waitText(status,'لم يُستبدل أي أصل.');
     const deletedCount=await page.evaluate(id=>new Promise((ok,no)=>{
      const request=indexedDB.open('athat-docs-unified-v2-'+id);
      request.onerror=()=>no(request.error);
      request.onsuccess=()=>{const database=request.result,q=database.transaction('deletions').objectStore('deletions').count();
       q.onsuccess=()=>{database.close();ok(q.result)};
       q.onerror=()=>{database.close();no(q.error)};
      };
     }),owner);
     assert.equal(deletedCount,0,'guided restore never applies backup deletion markers');
     assert.deepEqual(await localDocs(page),[['existing','الأصل على الجهاز'],['recover-me','اختبار الاستعادة']]);
     const recoveredFile=await page.evaluate(({owner,missingEvidenceId})=>new Promise((resolve,reject)=>{
      const open=indexedDB.open('athat-docs-account-mirror-v1-'+owner);
      open.onerror=()=>reject(open.error);
      open.onsuccess=()=>{
       const db=open.result,req=db.transaction('files').objectStore('files').get('/api/account/evidence-export?id='+missingEvidenceId);
       req.onerror=()=>{db.close();reject(req.error);};
       req.onsuccess=()=>{db.close();resolve(req.result?.blobBytes instanceof ArrayBuffer?new TextDecoder().decode(req.result.blobBytes):null);};
      };
     }),{owner,missingEvidenceId});
     assert.equal(recoveredFile,'synthetic','the actual attachment bytes survived restoration');
     await page.locator('#docsIntegrityScan').click();
     await waitText(page.locator('#docsIntegrityNotice'),'نقص المرفقات محسوب');
     assert.equal(await metrics.locator('article').filter({hasText:'مرفقات غير محفوظة'}).locator('strong').textContent(),'0');
     assert.equal(await metrics.locator('article').filter({hasText:'سجلات الحساب غير المنسوخة'}).locator('strong').textContent(),'0');
    }
    assert.deepEqual(errors,[]);
   }finally{await page.close();}
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
