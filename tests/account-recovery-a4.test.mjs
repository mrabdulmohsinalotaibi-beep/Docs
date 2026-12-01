import test from 'node:test';
import assert from 'node:assert/strict';
import {stageAccountRecovery} from '../src/guidance-recovery-stage.mjs';
const accountId='fixture';
const snap=rows=>({accountId,complete:true,rows:rows.map(r=>({user_id:accountId,...r}))});
const row={source_record_id:'a4-original',title:'عمل تجريبي',kind:'سجل',status:'مكتمل',date_text:'1448/01/01',payload_json:JSON.stringify({template_type:'fixture-template',form_fields:{'الملاحظات':'نص محفوظ'}})};
const fixture=()=>({accountId,local:[],catalog:[{sourceTemplateId:'fixture-template',title:'سجل',group:'التقارير',fields:['الملاحظات|multi']}],remote:{evidence:[],snapshots:Object.fromEntries(['docs_guidance_entries','docs_guidance_links','docs_students','docs_evidence_files','docs_a4_records','docs_a4_student_links','docs_a4_dedupe_aliases','docs_a4_prepared'].map(k=>[k,snap(k==='docs_a4_records'?[row]:[])]))}});
test('exact template A4 stages with original status and stable identity',async()=>{
 const a=fixture(),p=await stageAccountRecovery(a);assert.equal(p.a4Ready,1);assert.equal(p.a4Pending,0);
 assert.equal(p.candidates[0].sourceA4,row.source_record_id);assert.equal(p.candidates[0].status,'مكتمل');
 a.local=p.candidates;const q=await stageAccountRecovery(a);assert.equal(q.candidates.length,0);assert.equal(q.existing.length,1);
});
test('ambiguous attachments or aliases cannot be silently omitted',async()=>{
 const a=fixture();a.remote.snapshots.docs_evidence_files=snap([{parent_record_id:row.source_record_id}]);const p=await stageAccountRecovery(a);assert.equal(p.a4Pending,1);assert.equal(p.candidates.length,0);
 const b=fixture();b.remote.snapshots.docs_a4_dedupe_aliases=snap([{canonical_source_id:row.source_record_id}]);assert.equal((await stageAccountRecovery(b)).a4Ready,0);
});
