import test from 'node:test';
import assert from 'node:assert/strict';
import {planAccountRecovery} from '../src/account-recovery-plan.mjs';
const envelope=(rows,accountId='usr_test')=>({accountId,rows});
const run=(local=[],guidance=[],a4=[])=>planAccountRecovery({accountId:'usr_test',local:envelope(local),guidance:guidance===null?null:envelope(guidance),a4:a4===null?null:envelope(a4)});
const g=(id,type='attendance')=>({source_table:type,source_record_id:id});
test('unknown index is distinct from known empty; cannot write or delete',()=>{
 const p=run([],null,[]);
 assert.equal(p.summary.guidance,null);assert.equal(p.summary.a4.indexed,0);
 assert.equal(p.coverage,'unknown-index');assert.equal(p.canWrite,false);assert.equal(p.canDelete,false);
});
test('reject mismatched account snapshots',()=>{
 assert.throws(()=>planAccountRecovery({accountId:'usr_test',local:envelope([], 'usr_other')}),/mismatch/);
});
test('typed identifiers separate guidance and A4 and different guidance types',()=>{
 const p=run([{id:'local1',sourceA4:'same'}],[g('same'),g('same','programs')],[{source_record_id:'same'}]);
 assert.equal(p.summary.guidance.needsDetail,2);assert.equal(p.summary.a4.existing,1);
});
test('explicit origin only, never match titles or student names',()=>{
 const p=run([{id:'l1',title:'same',studentName:'synthetic'},{id:'l2',accountOrigin:{kind:'guidance',type:'attendance',id:'r1'}}],[{...g('r2'),title:'same',student_name:'synthetic'},g('r1')]);
 assert.equal(p.summary.guidance.existing,1);assert.equal(p.summary.guidance.needsDetail,1);assert.equal(p.summary.independentLocal,1);
});
test('duplicate index or competing local edits require review',()=>{
 const p=run([{id:'l1',sourceA4:'r1'},{id:'l2',sourceA4:'r1'}],[g('g1'),g('g1')],[{source_record_id:'r1'}]);
 assert.equal(p.summary.guidance.review,1);assert.equal(p.summary.a4.review,1);
});
test('invalid identities are reported, never silently treated as missing',()=>{
 const p=run([{id:'l1',accountOrigin:{kind:'guidance',type:'unknown',id:'x'}}],[g('','attendance'),g('x','unknown')]);
 assert.equal(p.summary.invalidLocal,1);assert.equal(p.summary.guidance.invalid,2);assert.equal(p.entries.length,0);
});
test('unmatched local provenance is retained',()=>{
 const p=run([{id:'l1',sourceA4:'old'}],[],[]);
 assert.equal(p.summary.unmatchedLocalOrigins,1);assert.equal(p.summary.localCount,1);
});
test('planner never mutates its input or copies confidential content into output',()=>{
 const local=Object.freeze([Object.freeze({id:'l1',title:'PRIVATE_SENTINEL'})]);
 const guidance=Object.freeze([Object.freeze({...g('r1'),student_name:'PRIVATE_SENTINEL',fields:{notes:'PRIVATE_SENTINEL'}})]);
 const p=run(local,guidance,[]);
 assert.equal(JSON.stringify(p).includes('PRIVATE_SENTINEL'),false);
});
