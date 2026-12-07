import {test} from 'node:test';
import assert from 'node:assert/strict';
import {workdayMetadata,workdayTiming,parseWorkdaySchedule,workReadinessIssues} from '../src/workday-links.mjs';
test('workday index projects only relationship and scheduling data',()=>{
 assert.deepEqual(workdayMetadata({'مرجع مهمة الخطة':'2-1','الأُسبوع':'الأسبوع الأول',
   dueDate:'1448/05/20', notes:'must remain private',student_name:'private',
   year:{} }),{link:'2-1',week:'الأسبوع الأول',date:'1448/05/20'});
 assert.deepEqual(workdayMetadata({plan_task_id:'a','مرجع مهمة الخطة':'b'}),{link:'!'});
});
test('explicit timing preserves separate weeks or periods and rejects contradictions',()=>{
 assert.deepEqual(workdayTiming({week:'أسبوع ١٠',period:'الأولى'},'04 برنامج رفق: الأسبوع العاشر'),{week:'10',period:'1'});
 assert.deepEqual(workdayTiming({week:'1'},'04 برنامج رفق: الأسبوع العاشر'),{week:'!'});
 assert.deepEqual(workdayTiming({},'04 برنامج رفق'),{});
 assert.deepEqual(workdayTiming({},'برنامج رفق (الفترة الثانية)'),{period:'2'});
});
test('hijri week range is a period, not an execution deadline',()=>{
 const fields={'بداية الأسبوع الهجري':'١٤٤٨/٤/٩','نهاية الأسبوع الهجري':'1448-04-11'};
 assert.deepEqual(workdayTiming(workdayMetadata(fields),'برنامج رفق'),{weekStart:'1448/04/09',weekEnd:'1448/04/11'});
 assert.equal(workdayMetadata(fields).date,undefined);
});
test('account work index returns safe work metadata only to signed-in requests',async()=>{
 const {default:worker}=await import('../worker.js');
 const user={id:'usr_workday_index_fixture'};
 let dbReads=0;
 const env={DOCS_AUTH_KV:{get:async()=>({user})},DOCS_DB:{prepare:sql=>({bind:(uid,student)=>({all:async()=>{
  dbReads++;assert.equal(uid,user.id);assert.match(sql,/e.user_id=\?1/);
  const row={source_table:'programs',source_record_id:'p1'};
  if(student){assert.doesNotMatch(sql,/workday_fields/);return {results:[row]};}
  assert.match(sql,/CASE WHEN e.source_table IN \('programs','plan_tasks'\) THEN e.fields_json END workday_fields/);
  return {results:[{...row,workday_fields:JSON.stringify({plan_task_id:'plan-1',week:'10',notes:'private note'})},
   {source_table:'attendance',source_record_id:'a1',workday_fields:null}]};
 }})})}};
 const url='https://docs.athat.app/api/guidance/records';
 assert.equal((await worker.fetch(new Request(url),env)).status,401);
 assert.equal(dbReads,0);
 const headers={cookie:'__Host-athat_docs_session=dsk_'+'a'.repeat(64)};
 const response=await worker.fetch(new Request(url,{headers}),env);
 assert.deepEqual((await response.json()).records,[
  {source_table:'programs',source_record_id:'p1',workday:{link:'plan-1',week:'10'}},
  {source_table:'attendance',source_record_id:'a1'}
 ]);
 const studentResponse=await worker.fetch(new Request(url+'?student=anonymous',{headers}),env);
 assert.equal((await studentResponse.json()).records[0].workday,undefined);
 assert.equal(dbReads,2);
});

test('workday schedule recognizes Arabic digits and validates before saving',()=>{
 assert.deepEqual(parseWorkdaySchedule({week:'١٠',due:'١٤٤٨/٦/٢'}),{week:'10',due:'1448/06/02'});
 assert.deepEqual(parseWorkdaySchedule({week:'',due:''}),{week:'',due:''});
 assert.throws(()=>parseWorkdaySchedule({week:'54',due:'1448/06/15'}),/رقم الأسبوع/);
 assert.throws(()=>parseWorkdaySchedule({week:'9',due:'1448/13/15'}),/موعدًا هجريًا/);
});

test('readiness checks saved content, proof and explicit signers without altering status',()=>{
 const proof='data:image/png;base64,fixture';
 const base={title:'برنامج مدرسي تجريبي',hijriDate:'1448/05/10',school:'مدرسة تجريبية',fields:{'ما تم تنفيذه':'تم تنفيذ اللقاء وتوثيق إجراءات المشاركة.'},status:'مكتمل',photos:[]};
 const opts={status:'done',required:['ما تم تنفيذه|multi'],program:true};
 assert.deepEqual(workReadinessIssues(base,opts),['أرفق شاهدًا للتنفيذ']);
 assert.deepEqual(workReadinessIssues({...base,photos:[proof]},opts),[]);
 assert.deepEqual(workReadinessIssues({...base,fields:{...base.fields,'توقيع المدير':proof}},opts),['أرفق شاهدًا للتنفيذ']);
 assert.deepEqual(workReadinessIssues(base,{...opts,status:'required'}),[]);
 assert.deepEqual(workReadinessIssues({...base,fields:{...base.fields,'شاهد مصور':proof}},opts),[]);
 assert.equal(workReadinessIssues({...base,fields:undefined},opts),null);
 assert.equal(workReadinessIssues(base,{...opts,status:'approved'}),null);
 const signer={name:'اسم تجريبي',role:'أمين الاجتماع',signatureText:''};
 const minutes={...opts,program:false,minutes:true};
 assert.deepEqual(workReadinessIssues({...base,signers:[signer]},minutes),['أكمل توقيع أحد الموقّعين المحددين']);
 assert.deepEqual(workReadinessIssues({...base,signers:[{...signer,signatureText:'موقّع'}]},minutes),[]);
 assert.equal(base.status,'مكتمل');
 assert.deepEqual(base.photos,[]);
});
