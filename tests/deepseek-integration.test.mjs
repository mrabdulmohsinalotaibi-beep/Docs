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
 assert.match(page,/<h3>الموجّه الذكي<\/h3>/);
 assert.match(client,/aiEntry\.id='docsAiEntry'/);
 assert.match(client,/if\(stillEditing\(\)\)aiStatus\('تعذر توليد المقترحات/);
 assert.match(client,/if\(!references\)return aiStatus\(/);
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

test('research searches the public topic, passes sources to the writer, and returns only retrieved citations',async()=>{
 const start=code.indexOf('async function counselorResearchSources(');
 const stop=code.indexOf('function json(',start);
 const routeStart=code.indexOf('if(path==="/api/ai/deepseek")');
 const routeEnd=code.indexOf('if(path==="/api/ai/smart-fill"',routeStart);
 const calls=[];
 const fetch=async(input,options)=>{
  const url=new URL(input);
  calls.push({url,options});
  if(url.hostname==='api.crossref.org')return Response.json({message:{items:[
   {DOI:'10.1234/attendance',title:['School attendance'],abstract:'<p>Attendance monitoring and family engagement.</p>'}
  ]}});
  if(url.hostname==='api.search.brave.com')return Response.json({web:{results:[
   {url:'https://www.moe.gov.sa/guide',title:'دليل مدرسي',description:'إجراءات المتابعة'}
  ]}});
  return Response.json({choices:[{message:{content:JSON.stringify({suggestions:{f0:'ستُراجع سجلات التأخر أسبوعيًا.'},sourceIds:[1,2,999]})}}]});
 };
 const run=vm.runInNewContext(code.slice(start,stop)+'\n(async(request,env)=>{const url=new URL(request.url),path=url.pathname;'+code.slice(routeStart,routeEnd)+'})',{
  URL,URLSearchParams,AbortSignal,fetch,docsAiWithAccess:(_env,_user,generate)=>generate(),docsIdent:async()=>({id:'test'}),json:(body,status=200)=>Response.json(body,{status})
 });
 const topic='خفض التأخر الصباحي';
 const origin='https://docs.athat.app';
 const request=new Request(origin+'/api/ai/deepseek',{method:'POST',headers:{origin,'content-type':'application/json'},
  body:JSON.stringify({mode:'research',brief:topic,fields:[{name:'f0',label:'الهدف'}],values:{f0:'بيانات السجل'}})});
 const result=await run(request,{DEEPSEEK_API_KEY:'test',BRAVE_SEARCH_API_KEY:'test'});
 assert.equal(result.status,200);
 const searched=calls.filter(call=>call.url.hostname!=='api.deepseek.com');
 assert.equal(searched.length,3);
 assert.ok(searched.every(({url})=>decodeURIComponent(url.href).includes(topic.replaceAll(' ','+'))));
 assert.ok(searched.every(({url})=>!decodeURIComponent(url.href).includes('بيانات')));
 const prompt=JSON.parse(calls.at(-1).options.body);
 const context=JSON.parse(prompt.messages[1].content);
 assert.equal(context.execution,false);
 assert.equal(context.values.f0,'بيانات السجل');
 assert.equal(context.sources[1].excerpt,'Attendance monitoring and family engagement.');
 const payload=await result.json();
 assert.deepEqual(payload.references.map(ref=>ref.url),['https://www.moe.gov.sa/guide','https://doi.org/10.1234/attendance']);
 assert.equal(payload.suggestions.f0,'ستُراجع سجلات التأخر أسبوعيًا.');
});

test('execution drafting sends only approved notes to the provider and guards data and output',async()=>{
 const routeStart=code.indexOf('if(path==="/api/ai/deepseek")'),routeEnd=code.indexOf('if(path==="/api/ai/smart-fill"',routeStart);
 let signedIn=true,answer='',calls=[];
 const run=vm.runInNewContext('(async(request,env)=>{const url=new URL(request.url),path=url.pathname;'+code.slice(routeStart,routeEnd)+'})',{
  URL,AbortSignal,docsAiWithAccess:(_env,_user,generate)=>generate(),docsIdent:async()=>signedIn?{id:'fixture'}:null,json:(body,status=200)=>Response.json(body,{status}),
  fetch:async(url,opts)=>{calls.push({url,body:JSON.parse(opts.body)});return Response.json({choices:[{message:{content:JSON.stringify({draft:answer})}}]})}
 });
 const origin='https://docs.athat.app',notes='نفّذنا ورشة مع ١٢ مشاركًا، وناقشنا أمثلة عامة.';
 const submit=(body,from=origin)=>run(new Request(origin+'/api/ai/deepseek',{method:'POST',headers:{origin:from,'content-type':'application/json'},body:JSON.stringify(body)}),{DEEPSEEK_API_KEY:'fixture'});
 const payload={mode:'execution-draft',notes};
 signedIn=false;assert.equal((await submit(payload)).status,401);signedIn=true;
 assert.equal((await submit(payload,'https://example.invalid')).status,403);
 assert.equal((await submit({...payload,recordId:'not-approved'})).status,400);
 assert.equal((await submit({...payload,notes:'مقتطف شخصي ۰۵۵۱۲۳۴۵۶۷'})).status,400);
 assert.equal(calls.length,0);
 answer='نُفذت ورشة بمشاركة 12، ونوقشت أمثلة عامة.';
 assert.deepEqual(await (await submit(payload)).json(),{ok:true,draft:answer});
 assert.equal(calls[0].url,'https://api.deepseek.com/chat/completions');
 assert.deepEqual(calls[0].body.messages[1],{role:'user',content:notes});
 assert.match(calls[0].body.messages[0].content,/لا تضف نتائج أو أثرًا/);
 answer='شارك 90 طالبًا.';
 assert.equal((await submit(payload)).status,502);
});

test('minutes and report drafts send only reviewed points and do not invent dates or numbers',async()=>{
 const routeStart=code.indexOf('if(path==="/api/ai/deepseek")'),routeEnd=code.indexOf('if(path==="/api/ai/smart-fill"',routeStart);
 let response={},bodies=[];
 const run=vm.runInNewContext('(async(request,env)=>{const url=new URL(request.url),path=url.pathname;'+code.slice(routeStart,routeEnd)+'})',{
  URL,AbortSignal,docsAiWithAccess:(_env,_user,generate)=>generate(),docsIdent:async()=>({id:'fixture'}),json:(body,status=200)=>Response.json(body,{status}),
  fetch:async(url,opts)=>{bodies.push(JSON.parse(opts.body));return Response.json({choices:[{message:{content:JSON.stringify(response)}}]})}
 });
 const origin='https://docs.athat.app';
 const submit=(mode,brief,extra={})=>run(new Request(origin+'/api/ai/deepseek',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({mode,brief,...extra})}),{DEEPSEEK_API_KEY:'fixture'});
 const minutes='قررت اللجنة مراجعة الخطة. المسؤول: منسق اللجنة. الموعد: الأسبوع الثالث.';
 response={tasks:[{action:'مراجعة الخطة',owner:'منسق اللجنة',due:'الأسبوع الثالث'},{action:'توثيق المراجعة',owner:'قائد المدرسة',due:'الأسبوع الرابع'}]};
 assert.equal((await submit('committee-tasks',minutes,{recordId:'unapproved'})).status,400);
 assert.equal((await submit('committee-tasks','بيانات اتصال ٠٥٥١٢٣٤٥٦٧')).status,400);
 assert.equal(bodies.length,0);
 const result=await (await submit('committee-tasks',minutes)).json();
 assert.equal(bodies[0].messages[1].content,minutes);
 assert.match(result.draft,/المسؤول: منسق اللجنة · الموعد: الأسبوع الثالث/);
 assert.match(result.draft,/المسؤول: غير محدد · الموعد: غير محدد/);
 assert.doesNotMatch(result.draft,/قائد المدرسة|الأسبوع الرابع/);
 const report='عقد لقاءان إرشاديان ومراجعة ١٢ استبانة.';
 response={draft:'عقد لقاءان إرشاديان، ورُوجعت 12 استبانة.'};
 assert.equal((await submit('report-summary',report,{measurement:'local only'})).status,400);
 assert.deepEqual(await (await submit('report-summary',report)).json(),{ok:true,draft:response.draft});
 assert.equal(bodies[1].messages[1].content,report);
 response={draft:'نتج تحسن بنسبة 25 بالمئة'};
 assert.equal((await submit('report-summary',report)).status,502);
});
