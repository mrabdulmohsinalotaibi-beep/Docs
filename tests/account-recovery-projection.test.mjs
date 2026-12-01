import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const page=readFileSync(new URL('../src/page.html',import.meta.url),'utf8');
const source=page.slice(page.indexOf('function docsGuidanceOrigin('),page.indexOf('// Status comes from the original account record'));
const mk=(local,remote,a4=[])=>{
 const ctx={docs:local,guidanceRecords:remote,nativeA4Rows:()=>a4,guidanceLoadedUser:'fixture',activeUser:'fixture'};
 return runInNewContext(source+'\n({rows:docsAccountOriginals(),keys:[...docsGuidanceLocalKeys(docs)]})',ctx);
};
const local={id:'docs-guidance-v1:fixture',accountOrigin:{kind:'guidance',type:'attendance',id:'same'},title:'native',fields:{notes:'text'},status:'قيد التنفيذ'};
const remote={source_table:'attendance',source_record_id:'same',title:'old',status:'مكتمل'};
test('native guidance replaces the matching typed source in portfolio only once',()=>{
 const x=mk([local],[remote,{...remote,source_table:'programs'}],[{source_record_id:'same',kind:'A4'}]);
 assert.equal(x.rows.length,3);
 const row=x.rows.find(r=>r.source_table==='attendance');
 assert.equal(row.localRecord.id,local.id);assert.equal(row.status,local.status);
 assert.equal(x.keys.length,1);
});
test('canonical native version preferred without deleting derived copies',()=>{
 const copy={...local,id:'copy',title:'copy',derivedFrom:local.id};
 const result=mk([copy,local],[remote]);assert.equal(result.rows.length,1);assert.equal(result.rows[0].title,'native');
});
test('empty local record does not hide original source',()=>{
 const result=mk([{...local,fields:{}}],[remote]);assert.equal(result.rows[0].title,'old');assert.equal(result.keys.length,0);
});

 test('student projection prefers local typed identity, retains unrelated remote rows and works offline',()=>{
 const ctx={docs:[],guidanceRecords:[],nativeA4Rows:()=>[],guidanceLoadedUser:'fixture',activeUser:'fixture',local:[{...local,studentKey:'s1',studentKeys:['s1','s2']}],remote:[remote,{...remote,source_table:'programs'}]};
 const result=runInNewContext(source+'\n({online:docsGuidanceStudentProjection("s1",local,remote),offline:docsGuidanceStudentProjection("s2",local,[]),unlinked:docsGuidanceStudentProjection("s3",local,remote)})',ctx);
 assert.equal(result.online.length,2);
 assert.equal(result.online[0].kind,'local');
 assert.equal(result.online[1].type,'programs');
 assert.equal(result.offline.length,1);
 assert.equal(result.unlinked.length,1);
 });
