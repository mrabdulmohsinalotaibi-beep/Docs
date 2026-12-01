import test from 'node:test';
import assert from 'node:assert/strict';
import {collectRecoveryExport} from '../src/account-recovery-export.mjs';
import {sealRecoveryStaging,openRecoveryStaging} from '../src/account-recovery-envelope.mjs';
const accountId='usr_fixture',password='test-only-password';
const fileId='11111111-1111-1111-1111-111111111111';
const bytes=s=>new TextEncoder().encode(s);
async function key(password,salt){
 const base=await crypto.subtle.importKey('raw',bytes(password),'PBKDF2',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:250000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function encrypt(payload,p){
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
 const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv},await key(p,salt),bytes(JSON.stringify(payload)));
 return {salt,iv,ciphertext};
}
async function decrypt(envelope,p){
 const value=await crypto.subtle.decrypt({name:'AES-GCM',iv:envelope.iv},await key(p,envelope.salt),envelope.ciphertext);
 return JSON.parse(new TextDecoder().decode(value));
}
async function fixture(){
 const remote=await collectRecoveryExport({accountId,guard:()=>true,
 readPage:async({table,offset})=>({ok:true,table,offset,hasMore:false,rows:table==='docs_evidence_files'?[{user_id:accountId,evidence_source_id:fileId,parent_record_id:'r1'}]:[]}),
 readEvidence:async()=>new Blob(['fixture bytes'])});
 return {accountId,guard:()=>true,remote,password,encrypt,decrypt,localBackup:{accountId,documents:[{id:'d1',title:'original'}],responses:[],files:[]}};
}
test('encrypted staging preserves local documents and original evidence with roundtrip validation',async()=>{
 const x=await fixture(),sealed=await sealRecoveryStaging(x);
 assert.equal(sealed.summary.roundtripVerified,true);assert.equal(sealed.canWrite,false);
 const decoded=await openRecoveryStaging({...x,envelope:sealed.envelope});
 assert.deepEqual(decoded.localBackup.documents,x.localBackup.documents);
 assert.equal(atob(decoded.remote.evidence[0].bytes),'fixture bytes');
 assert.equal(decoded.remote.evidence[0].metadata.parent_record_id,'r1');
});
test('rejects foreign backup, missing evidence and wrong password',async()=>{
 const x=await fixture();await assert.rejects(sealRecoveryStaging({...x,localBackup:{...x.localBackup,accountId:'usr_other'}}),/mismatch/);
 const y=await fixture();y.remote.evidence=[];await assert.rejects(sealRecoveryStaging(y),/incomplete/);
 const sealed=await sealRecoveryStaging(x);
 await assert.rejects(openRecoveryStaging({...x,envelope:sealed.envelope,password:'wrong-password'}));
});
test('rejects evidence bytes changed after collection and aborts on session switch',async()=>{
 const x=await fixture();x.remote.evidence[0].blob=new Blob(['wrong bytes']);
 await assert.rejects(sealRecoveryStaging(x),/integrity/);
 const y=await fixture();await assert.rejects(sealRecoveryStaging({...y,guard:()=>false}),/session changed/);
});
test('rejects binary data in a supposedly JSON-safe local backup',async()=>{
 const x=await fixture();x.localBackup.files=[{blob:new Blob(['not serialized'])}];
 await assert.rejects(sealRecoveryStaging(x),/JSON-safe/);
});
