import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const page=readFileSync(new URL('../src/page.html',import.meta.url),'utf8');
const code=page.slice(page.indexOf('function docsCanonicalKey('),page.indexOf('// Status comes from the original account record'));
test('saved empty drafts count once and canonical original wins over derivative',()=>{
 const docs=[{id:'copy',derivedFrom:'original',status:'مكتمل',body:'copy'},{id:'original',status:'مسودة'},{id:'empty',status:'مسودة'}];
 const rows=runInNewContext(code+'\ndocsAccountOriginals()', {docs,nativeA4Rows:()=>[],docsGuidanceOrigin:()=>null,guidanceLoadedUser:'',activeUser:'owner',guidanceRecords:[]});
 assert.equal(rows.length,2);
 assert.equal(rows.find(r=>r.source_record_id==='original').status,'مسودة');
 assert.ok(rows.some(r=>r.source_record_id==='empty'));
});
