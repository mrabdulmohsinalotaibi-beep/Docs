import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const page=readFileSync(new URL('../src/page.html',import.meta.url),'utf8');
const block=(a,b)=>page.slice(page.indexOf(a)+a.length,page.indexOf(b));
const vm=runInNewContext(block('/* DOCS_LOCAL_GRADE_ANALYSIS_START */','/* DOCS_LOCAL_GRADE_ANALYSIS_END */')+
 block('/* DOCS_COUNSELOR_GRADE_START */','/* DOCS_COUNSELOR_GRADE_END */')+
 '\n;({docsCounselorGradeSignals,docsCounselorIdentifier,docsCounselorIdentifierKind})');
const columns=[{index:1,label:'رياضيات'},{index:2,label:'علوم'}];
const file=(...data)=>({header:0,rows:[['رقم الطالب','رياضيات','علوم'],...data],columns,idIndex:0,idKind:'student_no'});
const roster=[{key:'a',name:'ألف',student_no:'0101',national_id:'6401'},{key:'b',name:'باء',student_no:'0102',national_id:'6402'},{key:'c',name:'جيم',student_no:'0103',national_id:'6403'}];
const options={max:100,oldMax:50,threshold:60};
test('matches stored identifiers exactly, excludes ambiguity, and requires decline in comparable subjects',()=>{
 const current=file(['٠١٠١','٤٨','٥٩'],['0102','91','98'],['0103','22','22'],['0103','22','22'],['101',2,2],['0',2,2]);
 const previous=file(['6401','40','41'],['6402','45','47'],['6403','40','41'],['9999',30,30]);previous.idKind='national_id';
 const r=vm.docsCounselorGradeSignals(current,previous,roster,options);
 assert.deepEqual(JSON.parse(JSON.stringify(r)),{items:[{student:roster[0],low:['رياضيات','علوم'],declined:['رياضيات','علوم']}],matched:2,previousMatched:3,matchedBoth:2,unmatched:2,ambiguous:1,previousUnmatched:1,previousAmbiguous:0});
 assert.equal(vm.docsCounselorIdentifier('1.01E2'),'');
 assert.equal(vm.docsCounselorIdentifier('٠١٠١'),'0101');
 assert.equal(vm.docsCounselorIdentifierKind('اسم الطالب'),'');
});
test('missing and malformed scores never count as low or declining; exact ties in the roster remain unmatched',()=>{
 const badRoster=[...roster,{key:'d',name:'دال',student_no:'0102'}];
 const r=vm.docsCounselorGradeSignals(file(['0101','غائب','-'],['0102','2','3'],['0103','55','99']),null,badRoster,options);
 assert.equal(r.unmatched,1);assert.equal(r.matched,2);assert.equal(r.items.length,1);
 assert.equal(r.items[0].student.key,'c');assert.deepEqual(Array.from(r.items[0].low),['رياضيات']);assert.equal(r.items[0].declined.length,0);
});
