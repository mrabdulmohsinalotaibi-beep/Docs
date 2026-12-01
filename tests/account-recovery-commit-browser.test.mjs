import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
const parts=await Promise.all(['account-recovery-export','account-recovery-envelope','guidance-recovery-stage','account-recovery-commit'].map(async name=>{
 const source=await readFile(new URL('../src/'+name+'.mjs',import.meta.url),'utf8');
 return source.replace(/^import .*;$/gm,'').replace(/^export /gm,'');
}));
const names=['collectRecoveryExport','sealRecoveryStaging,openRecoveryStaging','stageGuidanceRecovery,stageAccountRecovery','commitRecoveryFromVerifiedFile'];
const script=parts.map((part,i)=>'const recovery'+i+'=(()=>{'+(i===3?'const {openRecoveryStaging}=recovery1,{stageAccountRecovery}=recovery2;':'')+part+'\nreturn {'+names[i]+'};})();').join('\n')+'\nwindow.fixtureRecovery={...recovery0,...recovery1,...recovery2,...recovery3};';
test('real IndexedDB: encrypted file gate, add only, changed local data and deleted record protection',async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,headless:true,args:['--no-sandbox']});
 try{
  const page=await browser.newPage();
  await page.route('https://recovery.test/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>synthetic recovery fixture</title>'}));
  await page.goto('https://recovery.test/');
  await page.addScriptTag({content:script});
  const result=await page.evaluate(async()=>{
   const {collectRecoveryExport,sealRecoveryStaging,stageGuidanceRecovery,commitRecoveryFromVerifiedFile}=window.fixtureRecovery;
   const accountId='usr_fixture',password='fixture-password-only';
   const database=await new Promise((ok,no)=>{const q=indexedDB.open('athat-docs-unified-v2-'+accountId,1);q.onupgradeneeded=()=>{for(const s of ['documents','deletions'])q.result.createObjectStore(s,{keyPath:'id'})};q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)});
   const write=(name,row)=>new Promise((ok,no)=>{const tx=database.transaction(name,'readwrite');tx.objectStore(name).add(row);tx.oncomplete=ok;tx.onabort=()=>no(tx.error)});
   const read=name=>new Promise((ok,no)=>{const q=database.transaction(name).objectStore(name).getAll();q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)});
   const catalog=[{title:'الغياب والتأخر',group:'المواظبة'}];
   const entry={user_id:accountId,source_table:'attendance',source_record_id:'r1',title:'تجريبي',status:'قيد التنفيذ',date_hijri:'1448/01/01',fields_json:'{"الملاحظات":"تجربة"}'};
   const remote=await collectRecoveryExport({accountId,guard:()=>true,readPage:async({table,offset})=>({ok:true,table,offset,rows:table==='docs_guidance_entries'?[entry]:[],hasMore:false}),readEvidence:async()=>{throw Error('unexpected')}});
   const encode=b=>Array.from(new Uint8Array(b)),text=s=>new TextEncoder().encode(s);
   const key=async(p,salt)=>crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:250000,hash:'SHA-256'},await crypto.subtle.importKey('raw',text(p),'PBKDF2',false,['deriveKey']),{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
   const encrypt=async(payload,p)=>{const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));return {salt:encode(salt),iv:encode(iv),cipher:encode(await crypto.subtle.encrypt({name:'AES-GCM',iv},await key(p,salt),text(JSON.stringify(payload))))}};
   const decrypt=async(e,p)=>{const salt=new Uint8Array(e.salt),iv=new Uint8Array(e.iv);return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv},await key(p,salt),new Uint8Array(e.cipher))))};
   const backup=async()=>{const localBackup={accountId,documents:await read('documents'),deletions:await read('deletions'),responses:[],files:[]};const s=await sealRecoveryStaging({accountId,localBackup,remote,password,guard:()=>true,encrypt,decrypt});return new Blob([JSON.stringify(s.envelope)])};
   const apply=file=>commitRecoveryFromVerifiedFile({accountId,database,file,password,guard:()=>true,decrypt,catalog,approve:true});
   await write('documents',{id:'old',title:'original'});
   const stale=await backup();await write('documents',{id:'new',title:'edited'});
   let changed=false;try{await apply(stale)}catch(e){changed=/Local data changed/.test(e.message)}
   const staged=await stageGuidanceRecovery({accountId,entries:remote.snapshots.docs_guidance_entries,links:remote.snapshots.docs_guidance_links,students:remote.snapshots.docs_students,evidence:remote.snapshots.docs_evidence_files,local:[],catalog});
   const added=await apply(await backup());const again=await apply(await backup());
   const rows=await read('documents');
   // Test a different previously deleted original in the same DB.
   const id=staged.candidates[0].id;
   await new Promise((ok,no)=>{const tx=database.transaction(['documents','deletions'],'readwrite');tx.objectStore('documents').delete(id);tx.objectStore('deletions').add({id,deletedAt:new Date().toISOString()});tx.oncomplete=ok;tx.onabort=()=>no(tx.error)});
   let deleted=false;try{await apply(await backup())}catch(e){deleted=/Previously deleted/.test(e.message)}
   const finalRows=await read('documents');database.close();
   return {changed,deleted,added:added.added,again:again.added,original:rows.find(x=>x.id==='old')?.title,finalCount:finalRows.length};
  });
  assert.deepEqual(result,{changed:true,deleted:true,added:1,again:0,original:'original',finalCount:2});
 }finally{await browser.close()}
});
