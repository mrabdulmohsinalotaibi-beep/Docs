import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from '../worker.js';

const origin='https://docs.athat.app';
const source=readFileSync(new URL('../src/worker-runtime.js',import.meta.url),'utf8');
const owner={id:source.match(/const DOCS_OWNER_ID="([^"]+)"/)[1],loginIdentifier:source.match(/const DOCS_OWNER_EMAIL="([^"]+)"/)[1]};
const free={id:'usr_trial_synthetic_01',loginIdentifier:'trial@example.invalid'};
const other={id:'usr_trial_synthetic_02',loginIdentifier:'other@example.invalid'};
async function sha(value){return Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))).toString('hex')}
function d1(db){
 return {
  prepare(sql){return {bind(...args){
   const numbered=/\?\d/.test(sql),pos=[];
   const statement=db.prepare(numbered?sql.replace(/\?(\d+)/g,(_,i)=>{pos.push(args[Number(i)-1]);return '?'}):sql);
   const params=numbered?pos:args;
   return {first:async()=>statement.get(...params)??null,all:async()=>({results:statement.all(...params)}),run:async()=>({meta:{changes:statement.run(...params).changes}})};
  }}},
  async batch(stmts){db.exec('BEGIN');try{const out=[];for(const s of stmts)out.push(await s.run());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}
 };
}
async function fixture(){
 const db=new DatabaseSync(':memory:');
 const migration=readFileSync(new URL('../migrations/ai-entitlements.sql',import.meta.url),'utf8');
 db.exec(migration);db.exec(migration);
 db.exec(readFileSync(new URL('../migrations/ai-plan-start.sql',import.meta.url),'utf8'));
 const mem=new Map(),session=new Map();
 for(const [i,identity] of [free,other,owner].entries()){
  const token='dsk_'+String(i+1).repeat(64);
  mem.set('session:'+await sha(token),{user:identity});session.set(identity,token);
  mem.set('account:'+await sha(identity.loginIdentifier),{id:identity.id,email:identity.loginIdentifier,name:i===2?'مالك تجريبي':'حساب اختبار',status:'active'});
 }
 const env={DOCS_DB:d1(db),DEEPSEEK_API_KEY:'fixture',DOCS_AUTH_KV:{get:async key=>mem.get(key),put:async(k,v)=>mem.set(k,JSON.parse(v))}};
 const hit=async (path,actor,body,requestOrigin=origin)=>{
  const headers=actor?{cookie:'__Host-athat_docs_session='+session.get(actor)}:{};
  if(body)Object.assign(headers,{origin:requestOrigin,'content-type':'application/json'});
  const res=await worker.fetch(new Request(origin+path,{headers,method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{})}),env);
  return {status:res.status,...await res.json()};
 };
 return {db,hit};
}
test('ten successful works per account, no deduction on empty result, simultaneous work or request failure',async t=>{
 const {db,hit}=await fixture();t.after(()=>db.close());
 const oldFetch=globalThis.fetch;let calls=0,fail=false,empty=false,wait=null,entered=null;
 globalThis.fetch=async url=>{
  assert.equal(new URL(url).hostname,'api.deepseek.com');
  calls++;entered?.();if(wait)await wait;
  if(fail)return Response.json({}, {status:502});
  return Response.json({choices:[{message:{content:JSON.stringify({answer:empty?'':'مسودة اختبار'})}}]});
 };
 t.after(()=>{globalThis.fetch=oldFetch});
 const run=(actor=free)=>hit('/api/ai/deepseek',actor,{brief:'موضوع تجريبي'});
 const get=(actor=free)=>hit('/api/ai/access',actor);
 assert.equal((await get(null)).status,401);
 assert.equal((await get()).access.remaining,10);
 fail=true;assert.equal((await run()).status,502);
 fail=false;empty=true;assert.equal((await run()).code,'AI_EMPTY_RESULT');empty=false;
 assert.equal((await get()).access.used,0);
 let release;
 wait=new Promise(r=>{release=r});
 const started=new Promise(r=>{entered=r});
 const first=run();await started;
 try{assert.equal((await run()).code,'AI_WORK_IN_PROGRESS');assert.equal((await get()).access.used,0)}
 finally{release();wait=null;entered=null;}
 assert.equal((await first).access.remaining,9);
 for(let n=8;n>=0;n--)assert.equal((await run()).access.remaining,n);
 const before=calls;const denied=await run();
 assert.equal(denied.code,'AI_PLUS_REQUIRED');assert.equal(denied.status,403);assert.equal(calls,before);
 assert.equal((await get(other)).access.used,0);
 assert.equal((await run(other)).access.remaining,9);
 assert.equal((await run(owner)).status,200);
});
test('only the owner changes an existing membership, preserving term, remaining trial and audit',async t=>{
 const {db,hit}=await fixture();t.after(()=>db.close());
 const path='/api/admin/subscriptions';
 const inspect={action:'inspect',email:free.loginIdentifier};
 assert.equal((await hit(path,free,inspect)).status,403);
 assert.equal((await hit(path,owner,inspect,'https://other.invalid')).status,403);
 assert.equal((await hit(path,owner,{...inspect,email:'missing@example.invalid'})).status,404);
 const change=(action,version,confirmed=true)=>hit(path,owner,{email:free.loginIdentifier,action,version,confirmed});
 const initial=await hit(path,owner,inspect);
 assert.equal(initial.access.status,'free');
 assert.equal((await change('month',initial.version,false)).status,400);
 const activated=await change('month',initial.version);
 assert.equal(activated.access.status,'plus'); assert.ok(activated.access.expiresAt>Date.now()+27*86400000);
 assert.equal((await change('year',initial.version)).code,'PLAN_CHANGED');
 const extended=await change('year',activated.version);
 assert.ok(extended.access.expiresAt>activated.access.expiresAt+364*86400000);
 const frozen=await change('freeze',extended.version);
 assert.equal(frozen.access.status,'frozen');assert.equal(frozen.access.unlimited,false);assert.ok(frozen.access.frozenMs>0);
 const resumed=await change('resume',frozen.version);
 assert.equal(resumed.access.unlimited,true); assert.ok(resumed.access.expiresAt>=extended.access.expiresAt);
 assert.equal((await hit('/api/ai/access',free)).access.status,'plus');
 db.prepare("UPDATE docs_ai_access SET trial_used=10 WHERE user_id=?").run(free.id);
 const oldFetch=globalThis.fetch;globalThis.fetch=async()=>Response.json({choices:[{message:{content:JSON.stringify({answer:'مسودة بلس تجريبية'})}}]});
 t.after(()=>{globalThis.fetch=oldFetch});
 const paid=await hit('/api/ai/deepseek',free,{brief:'تجربة بلس بعد العشر'});
 assert.equal(paid.status,200);assert.equal(paid.access.used,10);assert.equal(paid.access.unlimited,true);

 const cancelled=await change('cancel',resumed.version);
 assert.equal(cancelled.access.status,'cancelled');assert.equal(cancelled.access.remaining,0);assert.equal(cancelled.history.length,5);
 assert.deepEqual(cancelled.history.map(x=>x.action),['cancel','resume','freeze','year','month']);
 assert.equal((await hit('/api/ai/deepseek',free,{brief:'محاولة بعد الإلغاء'})).code,'AI_PLUS_REQUIRED');
 assert.deepEqual(Object.keys(cancelled.account).sort(),['email','name']);
 assert.equal((await hit(path,owner,{email:owner.loginIdentifier,action:'cancel',confirmed:true,version:''})).code,'OWNER_PROTECTED');
 assert.equal((await hit('/api/ai/access',other)).access.status,'free');
});
test('a chosen Riyadh start date schedules a term without consuming or granting access early',async t=>{
 const {db,hit}=await fixture();t.after(()=>db.close());
 const path='/api/admin/subscriptions';
 const s=(action,extra={})=>hit(path,owner,{action,email:free.loginIdentifier,confirmed:true,version:'',...extra});
 const d=new Date(Date.now()+200*86400000),startDate=new Date(d.getTime()+3*3600000).toISOString().slice(0,10);
 assert.equal((await s('year',{startDate:'2027-02-30'})).code,'INVALID_PLAN_START');
 const scheduled=await s('year',{startDate});
 assert.equal(scheduled.access.status,'scheduled');
 assert.equal(scheduled.access.startsAt,Date.parse(startDate+'T00:00:00+03:00'));
 assert.equal(scheduled.access.unlimited,false);
 assert.equal(new Date(scheduled.access.expiresAt+3*3600000).toISOString().slice(5,19),startDate.slice(5)+'T00:00:00');
 assert.equal((await s('month',{version:scheduled.version,startDate})).code,'REPLACEMENT_CONFIRMATION_REQUIRED');
 const next=await s('month',{version:scheduled.version});
 assert.equal(next.access.startsAt,scheduled.access.startsAt);
 assert.equal(next.access.status,'scheduled');
 assert.ok(next.access.expiresAt>scheduled.access.expiresAt);
 await db.prepare('UPDATE docs_ai_access SET trial_used=10 WHERE user_id=?').run(free.id);
 const before=await hit('/api/ai/deepseek',free,{brief:'محاولة قبل موعد الاشتراك'});
 assert.equal(before.code,'AI_PLUS_REQUIRED');
 db.prepare('UPDATE docs_ai_access SET plan_start_at=? WHERE user_id=?').run(Date.now()-1,free.id);
 assert.equal((await hit('/api/ai/access',free)).access.unlimited,true);
});

test('counselor draft is a single reviewed-note request and excludes factual controls and identity fields', async t=>{
 const {db,hit}=await fixture();t.after(()=>db.close());
 const oldFetch=globalThis.fetch;const calls=[];
 globalThis.fetch=async(url,opts)=>{
  assert.equal(new URL(url).hostname,'api.deepseek.com');
  calls.push(JSON.parse(opts.body));
  return Response.json({choices:[{message:{content:JSON.stringify({suggestions:{
   f0:'تمت مراجعة كشف الحضور.',f1:'مقترح: راجع عدد أيام التأخر في المتابعة القادمة.',f2:'اسم غير مسموح',f3:'موعد غير مثبت',f4:'خيار غير مسموح'
  }})}}]});
 };
 t.after(()=>{globalThis.fetch=oldFetch});
 const brief='لوحظ تكرار التأخر. تمت مراجعة كشف الحضور.';
 const fields=['موضوع المقابلة والإجراءات','التوصيات','اسم الطالب','تاريخ المقابلة','نوع المقابلة'].map((label,i)=>({
  name:'f'+i,label,type:'textarea',...(i===4?{options:['مقابلة فردية']}: {})
 }));
 const req={mode:'counselor-draft',recordType:'المقابلات والاستشارات',brief,fields,
  values:{f0:'هذه القيمة المحلية يجب تجاهلها',f2:'لا يُرسل الاسم'}};
 assert.equal((await hit('/api/ai/deepseek',free,{...req,brief:brief+' 0551234567'})).status,400);
 assert.equal(calls.length,0);
 const out=await hit('/api/ai/deepseek',free,req);
 assert.equal(out.status,200);
 assert.deepEqual(Object.keys(out.suggestions),['f0','f1']);
 assert.equal(out.access.used,1);
 const [system,message]=calls[0].messages;
 assert.match(system.content,/إجراء منفذ أو نتيجة فعلية/);
 assert.match(system.content,/لا تشخّص/);
 assert.equal(JSON.parse(message.content).brief,brief);
 assert.deepEqual(JSON.parse(message.content).values,{f0:'',f1:''});
 assert.deepEqual(JSON.parse(message.content).fields.map(f=>f.name),['f0','f1']);
});

test('incident reports keep direct professional language and drop model commentary, filler and invented numbers',async t=>{
 const {db,hit}=await fixture();t.after(()=>db.close());
 const oldFetch=globalThis.fetch;t.after(()=>{globalThis.fetch=oldFetch});
 let calls=0,mode='mixed';
 globalThis.fetch=async(url,opts)=>{
  calls++;assert.equal(new URL(url).hostname,'api.deepseek.com');
  const [,context]=JSON.parse(opts.body).messages;
  const data=JSON.parse(context.content);
  assert.equal(data.mode,'incident-draft');
  assert.match(JSON.parse(opts.body).messages[0].content,/بصوت الموجّه الطلابي/);
  assert.match(JSON.parse(opts.body).messages[0].content,/احذف مفتاحه من JSON تمامًا/);
  return Response.json({choices:[{message:{content:JSON.stringify({suggestions:mode==='mixed'?{
   f0:'نشب خلاف لفظي بين الطرفين. استمع الموجّه إليهما على انفراد.',
   f1:'بحسب وصفك، تم التعامل مع الواقعة.',
   f2:'[يُستكمل]',
   f3:'مقترح: متابعة التزام الطرفين بآداب الحوار خلال اللقاء القادم.',
   f4:'استمرت المشادة ٣٠ دقيقة.',
   f5:'أفاد أحد الطرفين بأنه سمع تعليقًا قبل بدء النقاش.'
  }:{f0:'ذكر المستخدم وقائع يُستكمل توثيقها.'}})}}]});
 };
 const labels=['وصف الواقعة','الإجراء المتخذ','نتيجة المتابعة','التوصيات','الملاحظات','أقوال الأطراف'];
 const body={mode:'incident-draft',recordType:'واقعة سلوكية',brief:'حصل خلاف لفظي، فاستمعت للطرفين على انفراد. أفاد أحدهما بأنه سمع تعليقًا قبل بدء النقاش.',fields:labels.map((label,i)=>({name:'f'+i,type:'textarea',label}))};
 const route='/api/ai/deepseek';
 const report=await hit(route,free,body);assert.equal(report.status,200);
 assert.deepEqual(Object.keys(report.suggestions),['f0','f3','f5']);
 assert.equal(report.access.used,1);
 mode='filler';const empty=await hit(route,free,body);assert.equal(empty.code,'AI_EMPTY_RESULT');assert.equal((await hit('/api/ai/access',free)).access.used,1);
 assert.equal((await hit(route,free,{...body,brief:body.brief+' https://example.invalid'})).status,400);
 assert.equal(calls,2);
});
