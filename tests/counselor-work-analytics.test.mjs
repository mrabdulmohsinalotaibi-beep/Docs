import test from 'node:test';
import assert from 'node:assert/strict';
import {workTableCounselorAnalysis as analyze} from '../src/work-table.mjs';

const row=(id,type,status,rest={},displayStatus=status)=>({
 id,status:displayStatus,counselor:{type,status,...rest}
});
const key=(rows,name)=>rows.buckets[name].map(x=>x.id);
test('counselor program timelines use explicit deadlines and original execution states',()=>{
 const rows=[
  row('late','programs','active',{due:'١٤٤٨/٠٤/٢٩'}),
  row('today','programs','required',{due:'1448/05/01'}),
  row('future','programs','required',{due:'1448/05/02'}),
  row('invalid','programs','overdue',{due:'1448/15/02'}),
  row('unknown','programs','unknown',{due:'1448/04/29'},'done'),
  row('done-proof','programs','approved',{due:'1448/04/29',proof:'yes'}),
  row('done-no-proof','programs','done',{proof:'no'}),
  row('done-unindexed','programs','done'),
  row('archived','programs','archived',{due:'1448/04/29'}),
  row('task','plan_tasks','active',{due:'1448/04/29'})
 ];
 const result=analyze(rows,'1448/05/01');
 assert.deepEqual(key(result,'late'),['late']);
 assert.deepEqual(key(result,'planned'),['late','today','future','unknown','done-proof']);
 assert.deepEqual(key(result,'unscheduled'),['invalid']);
 assert.deepEqual(key(result,'programUnknown'),['unknown']);
 assert.deepEqual(key(result,'executed'),['done-proof','done-no-proof','done-unindexed']);
 assert.deepEqual(key(result,'proof'),['done-proof']);
 assert.deepEqual(key(result,'noProof'),['done-no-proof']);
 assert.deepEqual(key(result,'proofUnknown'),['done-unindexed']);
 assert.deepEqual(key(analyze(rows,'no-date'),'late'),[]);
});

test('counselor follow-up counts records and verified keys, distinguishing missing and invalid dates',()=>{
 const rows=[
  row('a','attendance','done',{studentKeys:['student-1','student-1'],dateQuality:'dated'}),
  row('b','behavior','active',{studentKeys:['student-1','student-2'],dateQuality:'review'}),
  row('c','cases','required',{studentKeys:['',' '],dateQuality:'missing'}),
  row('d','interviews','done',{studentKeys:['student-2','student-3'],dateQuality:'dated'}),
  row('e','referrals','archived',{studentKeys:['student-4'],dateQuality:'dated'}),
  row('f','programs','done',{studentKeys:['student-5'],dateQuality:'missing'}),
  {id:'legacy',studentName:'cannot count a name'}
 ];
 const result=analyze(rows,'1448/05/01');
 assert.equal(result.uniqueStudents,3);
 assert.deepEqual(key(result,'followups'),['a','b','c','d']);
 assert.deepEqual(key(result,'unlinked'),['c']);
 assert.deepEqual(key(result,'attendance'),['a']);
 assert.deepEqual(key(result,'referrals'),[]);
 assert.deepEqual(key(result,'dateReview'),['b']);
 assert.deepEqual(key(result,'dateMissing'),['c','f']);
 assert.equal(analyze([],'1448/05/01').uniqueStudents,0);
});
