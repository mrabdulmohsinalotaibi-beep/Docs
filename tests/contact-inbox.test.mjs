import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from '../worker.js';
const origin='https://docs.athat.app',source=readFileSync(new URL('../src/worker-runtime.js',import.meta.url),'utf8');
const owner={id:source.match(/const DOCS_OWNER_ID="([^"]+)"/)[1],loginIdentifier:source.match(/const DOCS_OWNER_EMAIL="([^"]+)"/)[1]};
const member={id:'usr_contact_synthetic_01',loginIdentifier:'member@example.invalid'};
const hash=async x=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))).toString('hex');
const payload=(suffix='',email='visitor@example.invalid')=>({id:crypto.randomUUID(),category:'suggestion',email,subject:'اقتراح تجريبي '+suffix,message:'نص تجريبي مستقل. لا يحتوي على بيانات حقيقية.'});
async function fixture(){
 const db=new DatabaseSync(':memory:'),kv=new Map(),tokens=new Map(),sql=readFileSync(new URL('../migrations/contact-inbox.sql',import.meta.url),'utf8');
 db.exec(sql);db.exec(sql);
 for(const [i,u] of [owner,member].entries()){
  const t='dsk_'+String(i+1).repeat(64);tokens.set(u,t);kv.set('session:'+await hash(t),{user:u});
 }
 const env={DOCS_AUTH_KV:{get:async key=>kv.get(key)},DOCS_DB:{prepare(str){return {bind(...params){
  if(/\?\d+/.test(str)){
   const applied=[];str=str.replace(/\?(\d+)/g,(_,i)=>{applied.push(params[Number(i)-1]);return '?'});params=applied;
  }
  const st=db.prepare(str);return {first:async()=>st.get(...params)??null,all:async()=>({results:st.all(...params)})};
 }}}}};
 const req=async(path,actor=null,body=null,from=origin)=>{
  const headers=actor?{cookie:'__Host-athat_docs_session='+tokens.get(actor)}:{};
  if(body)Object.assign(headers,{origin:from,'content-type':'application/json'});
  const r=await worker.fetch(new Request(origin+path,{method:body?'POST':'GET',headers,...(body?{body:JSON.stringify(body)}:{})}),env);
  return {status:r.status,cache:r.headers.get('cache-control'),...await r.json()};
 };
 return {db,req};
}
test('visitors can send, retries do not duplicate, only owner sees and organizes messages',async t=>{
 const {db,req}=await fixture();t.after(()=>db.close());
 const visitor=payload();
 assert.equal((await req('/api/contact',null,visitor,'https://outside.invalid')).status,403);
 assert.equal((await req('/api/contact',null,{...visitor,email:'incorrect'})).status,400);
 const incoming=await req('/api/contact',null,visitor);
 assert.equal(incoming.status,201);assert.equal(incoming.received,true);assert.equal(incoming.cache,'no-store');
 assert.equal((await req('/api/contact',null,visitor)).status,200);
 const second=payload('عضو','reply@example.invalid');
 assert.equal((await req('/api/contact',member,second)).status,201);
 assert.equal((await req('/api/admin/contact')).status,401);
 assert.equal((await req('/api/admin/contact',member)).status,403);
 assert.equal((await req('/api/admin/contact?id='+visitor.id,member)).status,403);
 assert.equal((await req('/api/admin/contact',member,{id:visitor.id,action:'archive'})).status,403);
 const list=await req('/api/admin/contact',owner);
 assert.equal(list.unread,2);assert.equal(list.messages.length,2);assert.ok(list.messages.every(x=>!Object.hasOwn(x,'body')&&!Object.hasOwn(x,'reply_email')));
 const detail=(await req('/api/admin/contact?id='+visitor.id,owner)).message;
 assert.equal(detail.body,visitor.message);assert.equal(detail.reply_email,visitor.email);assert.equal(detail.source,'guest');
 assert.equal((await req('/api/admin/contact?id='+second.id,owner)).message.source,'account');
 assert.equal((await req('/api/admin/contact',owner,{id:visitor.id,action:'read'})).ok,true);
 assert.equal((await req('/api/admin/contact?count=1',owner)).unread,1);
 assert.equal((await req('/api/admin/contact',owner,{id:visitor.id,action:'archive'})).ok,true);
 assert.equal((await req('/api/admin/contact',owner)).messages.length,1);
 assert.equal((await req('/api/admin/contact?folder=archived',owner)).messages[0].id,visitor.id);
 assert.equal((await req('/api/admin/contact',owner,{id:visitor.id,action:'restore'})).ok,true);
 assert.equal((await req('/api/admin/contact',owner)).messages.length,2);
});
test('guest limiter is atomic, member can send independently, and paging is stable',async t=>{
 const {db,req}=await fixture();t.after(()=>db.close());
 const result=await Promise.all(Array.from({length:5},(_,i)=>req('/api/contact',null,payload(i))));
 assert.deepEqual(result.map(x=>x.status).sort(),[201,201,201,429,429]);
 for(let i=0;i<26;i++)assert.equal((await req('/api/contact',null,payload(i,'guest'+i+'@example.invalid'))).status,201);
 const first=await req('/api/admin/contact',owner);
 assert.equal(first.messages.length,25);assert.ok(first.next);
 const next=await req('/api/admin/contact?before='+encodeURIComponent(first.next),owner);
 assert.equal(next.messages.length,4);
 assert.equal(new Set([...first.messages,...next.messages].map(x=>x.id)).size,29);
 assert.equal((await req('/api/contact',member,payload())).status,201);
});
