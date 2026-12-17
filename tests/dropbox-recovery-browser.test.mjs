import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
const require=createRequire(import.meta.url);
const {chromium,webkit}=require('playwright-core');
const engine=process.platform==='darwin'?webkit:chromium;
const source=await readFile(new URL('../src/dropbox-backup.js',import.meta.url),'utf8');
const executablePath=process.env.CHROME_PATH||process.env.CHROMIUM_PATH||undefined;
async function fixture(pilot,fn){
 const server=createServer((req,res)=>{res.writeHead(200,{'content-type':'text/html'});res.end('<!doctype html><meta charset=utf-8><div id="root"></div>')});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await engine.launch({headless:true,...(executablePath?{executablePath}:{}),args:['--no-sandbox']});
  const page=await browser.newPage();
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.addScriptTag({content:source});
  await page.evaluate(async pilot=>{
   const owner='synthetic-owner',linkId='test-link',pass='synthetic recovery phrase 123';
   const connection=await new Promise((resolve,reject)=>{
    const r=indexedDB.open('synthetic-recovery-fixture',1);r.onupgradeneeded=()=>{for(const name of ['documents','cloudSnapshots','deletions'])r.result.createObjectStore(name,{keyPath:'id'})};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)
   });
   const doc=(id,title=id)=>({id,title});
   await new Promise((resolve,reject)=>{const tx=connection.transaction(['documents','cloudSnapshots','deletions'],'readwrite');tx.objectStore('documents').add(doc('existing','LOCAL-NEWER'));tx.objectStore('deletions').add({id:'deleted'});tx.objectStore('cloudSnapshots').add({id:'work-table-trash-local:trash',kind:'work-table-local-trash'});tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)});
   const snapshot={app:'ATHAT-DOCS-LOCAL-FULL',version:3,accountId:owner,createdAt:'2026-12-17T10:00:00Z',documents:[doc('new'),doc('existing','CLOUD-OLDER'),doc('deleted'),doc('trash'),doc('remote-deleted')],snapshots:[{id:'local',kind:'local-workday-schedule',owner},{id:'stale-server',kind:'server-cache'}],deletions:[{id:'remote-deleted'}]};
   const vault=await dbxVault(pass),bytes=await dbxEnvelope(snapshot,vault),prefix=await dbxPrefix(owner),name=prefix+'a'.repeat(32)+'-1.json';
   const entry={'.tag':'file',name,path_lower:'/'+name,size:bytes.length,content_hash:await dbxContentHash(bytes),rev:'abc123',server_modified:'2026-12-17T10:00:00Z'};
   const history=[];let collectCount=0,confirmCount=0,active=true;
   const json=body=>new Response(JSON.stringify(body));
   window.fetch=async(url,opts)=>{
    const path=String(url);history.push(path.replace(/^https:\/\/[^/]+/,''));
    if(path==='/api/dropbox/status')return json({ok:true,connected:true,linkId,pilot});
    if(path==='/api/dropbox/token'){if(pilot)throw Error('pilot requested real token');return json({ok:true,linkId,accessToken:'synthetic-token'})}
    if(path.endsWith('/2/files/list_folder')){if(pilot)throw Error('pilot listed files');return json({entries:[entry],has_more:false})}
    if(path.endsWith('/2/files/download')){if(pilot)throw Error('pilot downloaded file');return new Response(bytes)}
    if(path.endsWith('/2/files/upload'))throw Error('no real upload permitted in this synthetic test');
    throw Error('Unexpected request '+path)
   };
   window.confirm=()=>++confirmCount===1;
   window.prompt=()=>pass;
   const getSession=()=>({accountId:owner,connection,cloudDiscovery:!pilot,ready:active});
   const read=async name=>new Promise((resolve,reject)=>{const q=connection.transaction(name).objectStore(name).getAll();q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)});
   if(!pilot)document.querySelector('#root').hidden=true;
   docsMountDropboxBackup({root:document.querySelector('#root'),getSession,collect:async()=>{collectCount++;throw Error('no implicit backup')},restoreMissing:(backup,session,guard)=>dbxRestoreLocal(backup,session,guard,()=>true)});
   window.fixture={history,read,getCollect:()=>collectCount,logout:()=>{active=false;document.dispatchEvent(new Event('athat-docs-logout'))}};
  },pilot);
  await fn(page);
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve))}
}
test('new login detects and verifies cloud backup, restore is one-time-confirmed and transaction is add-only',async()=>{
 await fixture(false,async page=>{
  await page.locator('#docsDropboxStatus').filter({hasText:'تم العثور على نسخة سحابية'}).waitFor({state:'attached'});
  await page.evaluate(()=>{document.querySelector('#root').hidden=false});
  await page.locator('#docsDropboxRecover').waitFor({state:'visible'});
  const before=await page.evaluate(async()=>({history:fixture.history,docs:await fixture.read('documents')}));
  assert.equal(before.docs.length,1);assert.ok(before.history.includes('/2/files/download'));
  await page.locator('#docsDropboxRecover').click();
  await page.locator('#docsDropboxStatus').filter({hasText:'تم الاسترجاع الآمن'}).waitFor();
  const result=await page.evaluate(async()=>({docs:await fixture.read('documents'),snapshots:await fixture.read('cloudSnapshots'),deletions:await fixture.read('deletions'),history:fixture.history,collect:fixture.getCollect()}));
  assert.deepEqual(result.docs.map(x=>[x.id,x.title]),[['existing','LOCAL-NEWER'],['new','new']]);
  assert.deepEqual(result.snapshots.map(x=>x.id),['local','work-table-trash-local:trash']);
  assert.deepEqual(result.deletions.map(x=>x.id),['deleted']);
  assert.equal(result.collect,0);assert.equal(result.history.filter(x=>x==='/2/files/download').length,1);
  assert.ok(!result.history.includes('/2/files/upload'));
  await page.evaluate(()=>fixture.logout());
  await page.locator('#docsDropboxBackupCard').waitFor({state:'hidden'});
 });
});
test('pilot login exposes synthetic testing only and never lists or downloads real backups',async()=>{
 await fixture(true,async page=>{
  await page.locator('#docsDropboxStatus').filter({hasText:'وضع الاختبار: مرتبط'}).waitFor();
  await page.locator('#docsDropboxPilotTest').waitFor({state:'visible'});
  assert.equal(await page.locator('#docsDropboxRecover').isVisible(),false);
  assert.equal(await page.locator('#docsDropboxEnable').isVisible(),false);
  const result=await page.evaluate(()=>({history:fixture.history,collect:fixture.getCollect()}));
  assert.deepEqual(result.history,['/api/dropbox/status']);assert.equal(result.collect,0)
 });
});
