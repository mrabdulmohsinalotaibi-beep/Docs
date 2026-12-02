import test from 'node:test';
import assert from 'node:assert/strict';
import {stageGuidanceRecovery} from '../src/guidance-recovery-stage.mjs';
const accountId='usr_fixture';
const snapshot=(rows=[])=>({accountId,complete:true,rows:rows.map(x=>({user_id:accountId,...x}))});
const row={source_table:'attendance',source_record_id:'a1',title:'سجل تجريبي',date_hijri:'1448/03/02',status:'قيد التنفيذ',fields_json:JSON.stringify({'الملاحظات':'نص تجريبي','ملف المصدر':'synthetic.pdf','عدد الأيام':2})};
const base=()=>({accountId,entries:snapshot([row]),links:snapshot(),students:snapshot(),evidence:snapshot(),local:[],catalog:[{title:'الغياب والتأخر',group:'المواظبة'}]});
test('preserve original data and status while keeping provenance out of visible fields',async()=>{
 const p=await stageGuidanceRecovery(base()),d=p.candidates[0];
 assert.equal(d.title,row.title);assert.equal(d.hijriDate,row.date_hijri);assert.equal(d.status,row.status);
 assert.equal(d.fields['عدد الأيام'],'2');assert.equal(d.fields['ملف المصدر'],undefined);
 assert.equal(d.recoveryOriginal.fieldsJson,row.fields_json);assert.equal(p.canWrite,false);assert.equal(p.canDelete,false);
});
test('stable identity and existing native record not replaced',async()=>{
 const p=await stageGuidanceRecovery(base()),q=await stageGuidanceRecovery(base());
 assert.equal(p.candidates[0].id,q.candidates[0].id);
 const b=base();b.local=[{...p.candidates[0],title:'edited'}];
 const res=await stageGuidanceRecovery(b);assert.equal(res.candidates.length,0);assert.equal(res.existing.length,1);
});
test('cross-account and incomplete exports rejected',async()=>{
 const b=base();b.links.complete=false;await assert.rejects(stageGuidanceRecovery(b),/Complete/);
 const c=base();c.entries.rows[0].user_id='usr_other';await assert.rejects(stageGuidanceRecovery(c),/foreign/);
});
test('all explicit links retained without guessing a primary student',async()=>{
 const b=base();b.links=snapshot([{source_table:'attendance',source_record_id:'a1',student_key:'s1'},{source_table:'attendance',source_record_id:'a1',student_key:'s2'}]);
 b.students=snapshot([{student_key:'s1'},{student_key:'s2'}]);
 let p=await stageGuidanceRecovery(b);assert.equal(p.candidates.length,1);assert.deepEqual(p.candidates[0].studentKeys,['s1','s2']);assert.equal(p.candidates[0].studentKey,null);
 b.students=snapshot([{student_key:'s1'}]);p=await stageGuidanceRecovery(b);assert.equal(p.review[0].reason,'unknown-student');
});
test('one explicit link retained with no name matching',async()=>{
 const b=base();b.links=snapshot([{source_table:'attendance',source_record_id:'a1',student_key:'s1'}]);b.students=snapshot([{student_key:'s1'}]);
 const p=await stageGuidanceRecovery(b);assert.equal(p.candidates[0].studentKey,'s1');
});
test('evidence and unsupported fields require review rather than loss',async()=>{
 const b=base();b.evidence=snapshot([{parent_record_id:'a1'}]);let p=await stageGuidanceRecovery(b);assert.equal(p.review[0].reason,'evidence-needs-lossless-adapter');
 const c=base();c.entries=snapshot([{...row,fields_json:'{"x":{"nested":1}}'}]);p=await stageGuidanceRecovery(c);assert.equal(p.review[0].reason,'field-review-required');
});
test('duplicate origin is blocked and no completion inferred',async()=>{
 const b=base();b.entries=snapshot([row,row]);let p=await stageGuidanceRecovery(b);assert.equal(p.candidates.length,0);assert.equal(p.review.length,1);
 const c=base();c.entries=snapshot([{...row,status:''}]);p=await stageGuidanceRecovery(c);assert.equal(p.candidates[0].status,'');
});
test('invalid date and missing template are not fabricated',async()=>{
 const b=base();b.entries=snapshot([{...row,date_hijri:'1448/13/02'}]);let p=await stageGuidanceRecovery(b);assert.equal(p.review[0].reason,'date-review-required');
 const missing=base();missing.entries=snapshot([{...row,date_hijri:'',status:null}]);p=await stageGuidanceRecovery(missing);assert.equal(p.candidates.length,1);assert.equal(p.candidates[0].hijriDate,'');assert.equal(p.candidates[0].status,'');assert.equal(p.review.length,0);
 const c=base();c.catalog=[];p=await stageGuidanceRecovery(c);assert.equal(p.review[0].reason,'template-missing');
});

 test('verified typed evidence is kept as a native photo; ambiguous A4 parent remains in review',async()=>{
 const b=base(),id='fixture-evidence',data=Uint8Array.from([137,80,78,71,13,10,26,10,0]);
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
 b.a4=snapshot();b.evidence=snapshot([{evidence_source_id:id,parent_record_id:'a1',parent_source_table:'attendance',status:'linked',content_type:'image/png'}]);
 b.verifiedEvidence=[{id,metadata:b.evidence.rows[0],blob:new Blob([data]),size:data.length,digest}];
 let p=await stageGuidanceRecovery(b);assert.equal(p.candidates[0].photos[0],'data:image/png;base64,'+btoa(String.fromCharCode(...data)));
 b.a4=snapshot([{source_record_id:'a1'}]);p=await stageGuidanceRecovery(b);assert.equal(p.review[0].reason,'evidence-needs-lossless-adapter');
 });

 test('verified typed PDF is preserved separately from printable images',async()=>{
 const b=base(),id='pdf-fixture',data=new TextEncoder().encode('%PDF-1.7\n%%EOF');
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
 b.a4=snapshot();b.evidence=snapshot([{evidence_source_id:id,parent_record_id:'a1',parent_source_table:'attendance',status:'linked',content_type:'application/pdf',file_name:'fixture.pdf'}]);
 b.verifiedEvidence=[{id,metadata:b.evidence.rows[0],blob:new Blob([data]),size:data.length,digest}];
 const p=await stageGuidanceRecovery(b);assert.equal(p.candidates[0].photos.length,0);assert.equal(p.candidates[0].recoveryFiles[0].digest,digest);assert.equal(atob(p.candidates[0].recoveryFiles[0].base64),'%PDF-1.7\n%%EOF');
 });
