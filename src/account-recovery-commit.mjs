import {openRecoveryStaging} from './account-recovery-envelope.mjs';
import {stageAccountRecovery} from './guidance-recovery-stage.mjs';
// Restricted add-only transaction. Not wired into production until all consumers
// understand accountOrigin and every original link/attachment is preserved.
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function ordered(rows){return [...rows].sort((a,b)=>String(a.id).localeCompare(String(b.id)));}
function ensure(guard){if(typeof guard!=='function'||guard()!==true)throw Error('Recovery session changed');}
function validateLocal(rows){
 if(!Array.isArray(rows)||rows.some(r=>!r||typeof r.id!=='string'||!r.id)||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('Invalid local inventory');
}
export async function commitRecoveryFromVerifiedFile({accountId,database,file,password,guard,decrypt,catalog,approve,allowPartial=false,readFresh}={}){
 ensure(guard);
 if(approve!==true||!database||database.name!=='athat-docs-unified-v2-'+accountId||!(file instanceof Blob))throw Error('Recovery approval, account database or saved backup file missing');
 if(file.size>256*1024*1024)throw Error('Backup exceeds safe import size');
 const envelope=JSON.parse(await file.text());ensure(guard);
 const packageData=await openRecoveryStaging({accountId,envelope,password,guard,decrypt});ensure(guard);
 const {localBackup,remote}=packageData;
 validateLocal(localBackup.documents);validateLocal(localBackup.deletions);
 // Compute the candidates anew from authenticated backup; do not trust caller-supplied rows.
 const plan=await stageAccountRecovery({accountId,remote,local:localBackup.documents,catalog});ensure(guard);
 if(plan.review.length&&!allowPartial)throw Error('Unresolved records: '+plan.review.length);
 // Never present this guidance-only path as complete account conversion if A4 data exists.
 const a4Pending=plan.a4Pending;
 if(a4Pending&&!allowPartial)throw Error('A4 records require the A4 recovery adapter');
 const counts={existing:plan.existing.length,review:plan.review.length,a4Pending};
 if(!plan.candidates.length)return {added:0,...counts};
 if(allowPartial){
  if(typeof readFresh!=='function')throw Error('Fresh account export required');
  const fresh=await readFresh();ensure(guard);
  if(fresh?.accountId!==accountId||fresh.coverage!=='repeat-read-verified-not-atomic'||Object.keys(remote.snapshots).some(table=>fresh.snapshots?.[table]?.digest!==remote.snapshots[table].digest)||!same(fresh.evidence.map(x=>[x.id,x.digest]),remote.evidence.map(x=>[x.id,x.digest])))throw Error('Account data changed; create a fresh recovery file');
 }
 const now=new Date().toISOString();
 const candidates=plan.candidates.map(d=>{
  // Full original raw fields remain in the encrypted recovery file, not in the AI/editor model.
  const {recoveryOriginal,...native}=d;
  const validTimestamp=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)&&Number.isFinite(Date.parse(value))&&Date.parse(value)<=Date.parse(now);
  return {...native,created:validTimestamp(recoveryOriginal?.createdAt)?new Date(recoveryOriginal.createdAt).toISOString():null,updated:now,recoveredAt:now};
 });
 return new Promise((resolve,reject)=>{
  let failure,added=0;
  const tx=database.transaction(['documents','deletions'],'readwrite');
  const docs=tx.objectStore('documents'),deleted=tx.objectStore('deletions');
  const fail=e=>{failure=e;try{tx.abort()}catch{}};
  const requests=[docs.getAll(),deleted.getAll()];let done=0;
  const onread=()=>{
   if(++done!==2)return;
   try{
    ensure(guard);
    const current=requests[0].result,tombstones=requests[1].result;
    validateLocal(current);validateLocal(tombstones);
    if(!same(ordered(current),ordered(localBackup.documents))||!same(ordered(tombstones),ordered(localBackup.deletions)))throw Error('Local data changed after backup; create a fresh recovery file');
    const blocked=new Set(tombstones.map(x=>x.id));
    if(candidates.some(d=>blocked.has(d.id)))throw Error('Previously deleted record requires explicit review');
    for(const candidate of candidates){
     ensure(guard);
     const req=docs.add(candidate); // never put(), never override an existing record
     req.onsuccess=()=>{try{ensure(guard);added++}catch(e){fail(e)}};
    }
   }catch(e){fail(e)}
  };
  for(const req of requests)req.onsuccess=onread;
  tx.oncomplete=()=>resolve({added,...counts});
  tx.onabort=()=>reject(failure||tx.error||Error('Recovery transaction aborted'));
  tx.onerror=()=>{if(!failure)failure=tx.error};
 });
}
