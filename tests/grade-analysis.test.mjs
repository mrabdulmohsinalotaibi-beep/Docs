import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const page=readFileSync(new URL('../src/page.html',import.meta.url),'utf8');
const impl=page.match(/\/\* DOCS_LOCAL_GRADE_ANALYSIS_START \*\/([\s\S]*?)\/\* DOCS_LOCAL_GRADE_ANALYSIS_END \*\//u)?.[1];
assert.ok(impl);
const {docsGradeCsvRows:parse,docsGradeValue:score,docsGradeSummarize:summarize}=runInNewContext(impl+'\n({docsGradeCsvRows,docsGradeValue,docsGradeSummarize})');
const plain=value=>JSON.parse(JSON.stringify(value));

test('local grade CSV handles Arabic files, quoted punctuation and line breaks',()=>{
 assert.deepEqual(plain(parse('\uFEFFاسم الطالب,رياضيات,علوم\r\n"طالب\nتجريبي, فقط",٣٠ / ٥٠,٣٥\r\nتجريبي آخر,٨٨٪,\n')),[
  ['اسم الطالب','رياضيات','علوم'],['طالب\nتجريبي, فقط','٣٠ / ٥٠','٣٥'],['تجريبي آخر','٨٨٪','']
 ]);
 assert.deepEqual(plain(parse('المادة;نتائج\nلغة;50')), [['المادة','نتائج'],['لغة','50']]);
 assert.throws(()=>parse('شيء,نتيجة\n"غير مكتمل,37'),/اقتباس/);
 assert.throws(()=>parse('x\n'+'4\n'.repeat(2501)),/٢٥٠٠/);
});
test('grade score validation distinguishes percentages, earned/possible, blank and invalid values',()=>{
 assert.equal(score('٣٠ / ٥٠',20),60);
 assert.equal(score('٦٥٫٢٪',60),65.2);
 assert.equal(score('٣٠',50),60);
 assert.equal(score('',50),null);
 assert.equal(score('غائب',50),NaN);
 assert.equal(score('٥١',50),NaN);
 assert.equal(score('9/0',50),NaN);
 assert.equal(score('-1',50),NaN);
});
test('aggregates contain valid counts and disclose exclusions without student data',()=>{
 const rows=[['اسم الطالب','رياضيات'],['تجريبي ألف','٣٠/٥٠'],['تجريبي باء','٨٠٪'],['تجريبي جيم','٥٠'],['تجريبي دال',''],['تجريبي هاء','120']];
 const analyzed=plain(summarize(rows,0,[{index:1,label:'رياضيات'}],100,60));
 assert.deepEqual(analyzed,[{label:'رياضيات',valid:3,invalid:1,missing:1,low:1,average:63.33}]);
 assert.doesNotMatch(JSON.stringify(analyzed),/تجريبي/u);
 assert.throws(()=>summarize(rows,0,[{index:1,label:'رياضيات'}],0,60),/عظمى/);
 assert.throws(()=>summarize(rows,0,[],100,60),/اختر عمود/);
 const ui=page.slice(page.indexOf('function docsMountLocalGrades'),page.indexOf('function docsReportsSummarize'));
 assert.doesNotMatch(ui,/\bfetch\s*\(|XMLHttpRequest|indexedDB|localStorage/u,'raw results stay in the current view');
});
