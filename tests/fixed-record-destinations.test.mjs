import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const page=readFileSync(new URL('../src/page.html',import.meta.url),'utf8');
const start=page.indexOf('const docsHomeGroups='),end=page.indexOf('function docsOpenDomainRecords(id){',start);
assert.ok(start>=0&&end>start);
const match=runInNewContext("let docsCategoryGroup=null;\n"+page.slice(start,end)+"\n((kind,group)=>{docsCategoryGroup=group;return docsGroupMatches(kind)})");
test('academic and report cards filter independent stored kinds',()=>{
 for(const kind of ['تحليل النتائج','الضعف الدراسي','خطة الدعم','التفوق الدراسي','التقارير الإرشادية — تحليل النتائج']){
   assert.equal(match(kind,'achievement'),true,kind);
   assert.equal(match(kind,'reports'),false,kind);
 }
 for(const kind of ['التقارير والإحصاءات','تقرير الإنجاز الأسبوعي','تقرير التنفيذ','قياس الأثر']){
   assert.equal(match(kind,'reports'),true,kind);
   assert.equal(match(kind,'achievement'),false,kind);
 }
 for(const kind of ['سجل الغياب','استبانة','مقياس تربوي','مقابلة فردية','']){
   assert.equal(match(kind,'achievement'),false,kind);
   assert.equal(match(kind,'reports'),false,kind);
 }
});
test('existing domain filters are retained and originals remain available',()=>{
 assert.equal(match('تحليل النتائج','measure'),true);
 assert.equal(match('الضعف الدراسي','cases'),true);
 assert.equal(match('تقرير التنفيذ','plans'),true);
 assert.equal(match('سجل الغياب','behavior'),true);
 assert.equal(match('سجل الغياب',null),true);
});
