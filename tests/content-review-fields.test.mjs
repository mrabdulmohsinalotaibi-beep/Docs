import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const page=readFileSync(new URL('../src/page.html',import.meta.url),'utf8');
const code=page.slice(page.indexOf('function docsContentEvidenceCount('),page.indexOf('function docsContentDisplay('));
const classify=runInNewContext(code+'\ndocsContentClassify');
test('template descriptors and numeric zero do not create false missing fields',()=>{
 const row=classify({template:{fields:['عدد|number','النتيجة|textarea']},fields:{'عدد':0,'النتيجة':'تمت المتابعة'}},'local');
 assert.equal(row.missingFields,0);
 assert.equal(row.classification,'content-found');
});
test('signature or attachment alone is not empty or completed content',()=>{
 assert.equal(classify({signature:'signed'},'local').classification,'evidence-only');
 assert.equal(classify({photos:['fixture']},'local').classification,'evidence-only');
 assert.equal(classify({},'local').classification,'empty');
});
test('unknown template requirements remain unknown',()=>{
 assert.equal(classify({fields:{result:'fixture'}},'local').missingFields,null);
});
