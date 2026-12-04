import test from 'node:test';
import assert from 'node:assert/strict';
import {buildProfessionalPortfolio,buildProfessionalHighlights,buildTermPortfolio,buildTermPortfolioShare} from '../src/professional-portfolio.mjs';
const classify=s=>s;
test('professional portfolio exposes only fixed labels and aggregate ranges',()=>{
 const rows=[{kind:'الجلسات الفردية',status:'done',student_name:'SECRET_NAME',title:'SECRET_TITLE',fields:{note:'SECRET_NOTE'},photos:['SECRET_PHOTO'],source_record_id:'SECRET_ID'},{kind:'SECRET_KIND',status:'required'}];
 const result=buildProfessionalPortfolio(rows,classify,{signedIn:true,indexReady:true});
 assert.equal(result.total,'أقل من 5');assert.equal(result.completed,'أقل من 5');
 assert.equal(result.groups[3].total,'أقل من 5');assert.equal(result.groups[7].completed,'0');
 assert.doesNotMatch(JSON.stringify(result),/SECRET/);
 assert.equal(buildProfessionalPortfolio(rows,classify).total,null);
 assert.equal(buildProfessionalPortfolio(rows,classify,{signedIn:true}).coverage,'partial');
});
test('drafts and archived records are not counted as completed',()=>{
 const rows=Array.from({length:7},()=>({kind:'المبادرات',status:'required'}));rows.push({kind:'المبادرات',status:'archived'});
 const result=buildProfessionalPortfolio(rows,classify,{signedIn:true});
 assert.equal(result.total,'5+');assert.equal(result.completed,'0');
});
test('selected highlights expose safe metadata without student content',()=>{
 const rows=[{id:'local-1',kind:'برنامج توجيهي',title:'برنامج الانضباط',status:'done',hijriDate:'1448/04/02',photos:['photo'],fields:{notes:'PRIVATE_NOTE'}},{id:'local-2',kind:'جلسة فردية',title:'اسم طالب سري',studentKey:'student-1',status:'done',fields:{notes:'PRIVATE_NOTE'}}];
 const result=buildProfessionalHighlights(rows,{selectedKeys:['local-1','local-2']});
 assert.equal(result.length,2);assert.equal(result[0].evidence,1);assert.equal(result[1].title,'جلسة فردية');assert.doesNotMatch(JSON.stringify(result),/PRIVATE_NOTE|اسم طالب سري/);
});

test('term portfolio scopes originals, links approved measurements and uses explicit plan tasks',()=>{
 const period={key:'1448-1',start:'1448-03-10',end:'1448-07-29'};
 const rows=[
  {id:'program',accountSourceTable:'programs',title:'PRIVATE_TITLE',student_name:'PRIVATE_STUDENT',date_hijri:'1448-03-10',status:'done',has_evidence:1},
  {id:'done-task',accountSourceTable:'plan_tasks',date_hijri:'1448-07-29',status:'approved'},
  {id:'active-task',accountSourceTable:'plan_tasks',date_hijri:'1448-04-01',status:'active'},
  {id:'unknown-task',accountSourceTable:'plan_tasks',date_hijri:'1448-04-01'},
  {id:'draft-measurement',accountSourceTable:'programs',date_hijri:'1448-04-02',status:'done'},
  {id:'archived',date_hijri:'1447-12-01',status:'done'},
  {id:'night-before',date_hijri:'1448-03-09',status:'done'},
  {id:'month-only',date_hijri:'1448-04',status:'done'},
  {id:'document',kind:'ملف الإنجاز',date_hijri:'1448-04-01',status:'done'}
 ];
 const followups=new Map([
  ['program',{status:'approved',metric:'PRIVATE_METRIC',before:0,after:4,goal:'PRIVATE_GOAL',result:'PRIVATE_RESULT'}],
  ['draft-measurement',{status:'active',metric:'PRIVATE_METRIC',before:1,after:3}]
 ]);
 const options={period,normalizeDate:date=>date||'',classify:status=>status||'unknown',followups,linkKey:row=>row.id,indexReady:true};
 const model=buildTermPortfolio(rows,options);
 assert.equal(model.entries.length,5);
 assert.deepEqual(model.undated.map(row=>row.id),['month-only']);
 assert.deepEqual(model.plan.map(entry=>entry.row.id),['done-task','active-task']);
 assert.deepEqual(model.measured.map(entry=>[entry.row.id,entry.measurement.before]),[['program',0]]);
 assert.deepEqual(model.evidence.map(entry=>entry.row.id),['program']);
 assert.equal(model.highlights[0].details.goal,'PRIVATE_GOAL');
 assert.ok(model.review.some(entry=>entry.row.id==='draft-measurement'));
 const share=buildTermPortfolioShare(model);
 assert.equal(share.total,'5+');
 assert.equal(share.measured,'أقل من 5');
 assert.equal(share.planTotal,'أقل من 5');
 assert.deepEqual(share.highlights,[]);
 assert.doesNotMatch(JSON.stringify(share),/PRIVATE_|done-task|active-task/);
 const earlier=buildTermPortfolio(rows,{...options,period:{key:'1447-2',start:'1447-07-29',end:'1448-01-10'}});
 assert.deepEqual(earlier.entries.map(entry=>entry.row.id),['archived']);
});

test('portfolio detects evidence in linked copies and nested payloads without asserting availability',()=>{
 const rows=[
  {id:'linked',accountSourceTable:'a4',has_evidence:0,localRecord:{photos:['PRIVATE_PHOTO']}},
  {id:'nested',accountSourceTable:'programs',payload:{evidence:[{id:'PRIVATE_ATTACHMENT'}]}},
  {id:'fields',fields:{},payload:{form_fields:{evidence:'data:application/pdf;base64,PRIVATE_PDF'}}},
  {id:'unknown',payload:{title:'PRIVATE_TITLE'}},
  {id:'empty',accountSourceTable:'local',photos:[' ',{},null]},
  {id:'zero',has_evidence:0}
 ].map(row=>({...row,status:'done',date_hijri:'1448-04-01'}));
 const model=buildTermPortfolio(rows,{period:{key:'all',start:'',end:''},normalizeDate:d=>d||'',classify,followups:new Map(),linkKey:r=>r.id});
 assert.deepEqual(model.entries.map(e=>e.details.evidence),[true,true,true,null,false,false]);
 assert.doesNotMatch(JSON.stringify(buildTermPortfolioShare(model)),/PRIVATE_|linked|nested|unknown/);
});
