import test from 'node:test';
import assert from 'node:assert/strict';
import {collectRecoveryExport,browserRecoveryReaders} from '../src/account-recovery-export.mjs';
const accountId='usr_fixture',fileId='11111111-1111-1111-1111-111111111111';
const evidence={user_id:accountId,evidence_source_id:fileId,parent_record_id:'record1',content_type:'image/png'};
const page=(table,offset,rows=[],hasMore=false)=>({ok:true,table,offset,rows,hasMore});
const fixture=()=>({accountId,guard:()=>true,readPage:async({table,offset})=>page(table,offset,table==='docs_evidence_files'?[evidence]:[]),readEvidence:async()=>new Blob(['abc'])});
test('complete export retains all evidence bytes and original metadata',async()=>{
 const p=await collectRecoveryExport(fixture());
 assert.equal(Object.keys(p.snapshots).length,11);assert.equal(p.evidence[0].metadata.parent_record_id,'record1');
 assert.equal(await p.evidence[0].blob.text(),'abc');assert.equal(p.evidence[0].digest,'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
 assert.equal(p.canWrite,false);assert.equal(p.canDelete,false);
});
test('reads all pages and repeats for consistency',async()=>{
 const x=fixture(),calls=[];x.readPage=async({table,offset})=>{
  if(table!=='docs_guidance_entries')return page(table,offset);
  calls.push(offset);return page(table,offset,Array.from({length:offset===0?100:1},(_,i)=>({user_id:accountId,id:offset+i})),offset===0);
 };
 const p=await collectRecoveryExport(x);assert.equal(p.snapshots.docs_guidance_entries.rows.length,101);assert.deepEqual(calls,[0,100,0,100]);
});
test('foreign row and account switch abort',async()=>{
 const x=fixture();x.readPage=async({table,offset})=>page(table,offset,[{user_id:'usr_other'}]);await assert.rejects(collectRecoveryExport(x),/foreign/);
 const y=fixture();let count=0;y.guard=()=>++count<3;await assert.rejects(collectRecoveryExport(y),/session changed/);
});
test('missing evidence, duplicate evidence and oversized files abort',async()=>{
 const x=fixture();x.readEvidence=async()=>new Blob([]);await assert.rejects(collectRecoveryExport(x),/missing/);
 const y=fixture();y.maxBytes=2;await assert.rejects(collectRecoveryExport(y),/size limit/);
 const z=fixture();z.readPage=async({table,offset})=>page(table,offset,table==='docs_evidence_files'?[evidence,evidence]:[]);await assert.rejects(collectRecoveryExport(z),/Ambiguous/);
});
test('observed concurrent change aborts entire export',async()=>{
 const x=fixture();let calls=0;x.readPage=async({table,offset})=>page(table,offset,table==='docs_guidance_entries'?[{user_id:accountId,version:++calls}]:[]);
 await assert.rejects(collectRecoveryExport(x),/changed during/);
});
test('browser readers are same-origin GET only and reject redirects',async()=>{
 const requests=[];const reader=browserRecoveryReaders(async(url,options)=>{requests.push({url,options});return new Response('{}')});
 await reader.readPage({table:'docs_guidance_entries',offset:0});await reader.readEvidence(fileId);
 assert.equal(requests.length,2);assert.ok(requests.every(x=>x.options.method==='GET'&&x.options.redirect==='error'&&x.url.startsWith('/api/account/')));
 await assert.rejects(reader.readPage({table:'untrusted',offset:0}),/Invalid/);
});
