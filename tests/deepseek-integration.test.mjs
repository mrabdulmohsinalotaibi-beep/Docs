import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const code=readFileSync(new URL('../worker.js',import.meta.url),'utf8');
const match=code.match(/^const PAGE=("(?:\\.|[^"\\])*");/);
assert.ok(match,'HTML must be embedded in Worker');
const page=JSON.parse(match[1]);
const client=[...page.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(x=>x.includes("aiGenerate"));
test('Worker and embedded client parse',()=>{assert.doesNotThrow(()=>new vm.Script(code.replace('export default {','const exported = {')));assert.ok(client);assert.doesNotThrow(()=>new vm.Script(client));});
test('Docs API exclusively handles DeepSeek with account session and same-origin',()=>{
 assert.match(code,/if\(path==="\/api\/ai\/deepseek"\)/);
 assert.match(code,/await docsIdent\(request,env\)/);
 assert.match(code,/request\.headers\.get\("origin"\)!==url\.origin/);
 assert.match(code,/env\.DEEPSEEK_API_KEY/);
 assert.match(code,/https:\/\/api\.deepseek\.com\/chat\/completions/);
 assert.doesNotMatch(page,/Bearer\s+[a-zA-Z0-9_-]{24,}/);
});
test('compact assistant sends only on generation click and applies reviewed proposals',()=>{
 assert.match(client,/\$\('aiGenerate'\)\.onclick=async\(\)=>/);
 assert.match(page,/<h3>مساعد مستندات الذات الذكي<\/h3>/);
 assert.match(page,/<textarea id="aiBrief" rows="3"/);
 assert.doesNotMatch(page,/id="aiConsent"|id="aiSignOut"|id="aiConnected"|id="aiLogin"/);
 assert.doesNotMatch(page,/فصل الاتصال|تعبئة احترافية للمستندات/);
 assert.match(client,/input\[data-ai-label\]:checked/);
 assert.match(client,/field\.dispatchEvent\(new Event\('input'/);
 assert.match(client,/\/api\/ai\/deepseek/);
 assert.doesNotMatch(client,/\/api\/ai\/smart-fill/);
 assert.doesNotMatch(client,/\/api\/ai\/counselor/);
});

test('record suggestions cover visible editable program fields and keep sensitive and technical fields out',()=>{
 const start=client.indexOf('const aiSensitive='), end=client.indexOf('function aiStatus(',start);
 const fieldsStart=client.indexOf('function aiFields()'), fieldsEnd=client.indexOf('function aiShowSuggestions(',fieldsStart);
 const field=(label,hidden=false)=>({dataset:{field:label},value:'',closest:()=>hidden?{}:null});
 const elements=[field('الهدف'),field('الفئة المستهدفة'),field('مؤشر الإنجاز المتحقق'),field('معرّف البرنامج'),field('اسم الطالب'),field('اسم البرنامج أو العمل المنفذ',true)];
 const scope={activeTemplate:{title:'البرامج والأعمال'},$:id=>id==='docTitle'?{value:''}:{querySelectorAll:()=>elements}};
 const fields=vm.runInNewContext(client.slice(start,end)+client.slice(fieldsStart,fieldsEnd)+';aiFields()',scope);
 assert.deepEqual(Array.from(fields,field=>field.label),['اسم البرنامج','الهدف','الفئة المستهدفة','مؤشر الإنجاز المتحقق']);
 assert.match(client,/aiManualSave\|\|!activeUser/);
 assert.match(code,/mode==="ideas"[\s\S]*?لا تدّع وقوعها/);
});
