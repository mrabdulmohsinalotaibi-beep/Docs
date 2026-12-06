import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from '../worker.js';

test('work recycle is reversible, owner scoped, origin checked, and keeps the exact source content',async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(readFileSync(new URL('../migrations/work-recycle-bin.sql',import.meta.url),'utf8'));
 db.exec(`
 CREATE TABLE docs_guidance_entries (user_id,source_table,source_record_id,kind,title,student_name,student_key,date_hijri,status,link_status,updated_at,fields_json);
 CREATE TABLE docs_guidance_review_audit (user_id,source_table,source_record_id,new_status);
 CREATE TABLE docs_a4_records(user_id,source_record_id,title);
 INSERT INTO docs_guidance_entries VALUES
 ('usr_trash_fixture_one','programs','program-1','program','التنفيذ التجريبي','','','','مكتمل','','','{"description":"original payload"}'),
 ('usr_trash_fixture_one','programs','program-2','program','التنفيذ التجريبي','','','','مكتمل','','','{}'),
 ('usr_trash_fixture_two','programs','program-1','program','متجر خاص آخر','','','','','','','{}');
 INSERT INTO docs_a4_records VALUES ('usr_trash_fixture_one','a4-1','مستند تجريبي');`);
 const d1={prepare(str){return{bind(...params){
  const args=[];str=str.replace(/\?(\d+)/g,(_,i)=>{args.push(params[+i-1]);return '?'});
  const st=db.prepare(str);
  return {all:async()=>({results:st.all(...args)}),first:async()=>st.get(...args),run:async()=>({meta:st.run(...args)})};
 }}}};
 const owners=['usr_trash_fixture_one','usr_trash_fixture_two','usr_trash_fixture_one'],tokens=owners.map((_,i)=>'dsk_'+String(i+1).repeat(64));
 const kv=new Map(await Promise.all(tokens.map(async(token,i)=>['session:'+Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex'),{user:{id:owners[i]}}])));
 const env={DOCS_DB:d1,DOCS_AUTH_KV:{get:async key=>kv.get(key)}};
 const origin='https://docs.athat.app', route='/api/works/trash';
 async function call(path=route,{actor=0,body,from=origin}={}){
  const headers=actor>=0?{cookie:'__Host-athat_docs_session='+tokens[actor]}:{};
  if(body)Object.assign(headers,{origin:from,'content-type':'application/json'});
  const r=await worker.fetch(new Request(origin+path,{method:body?'POST':'GET',headers,...(body?{body:JSON.stringify(body)}:{})}),env);
  return [r.status,await r.json()];
 }
 const remove={action:'trash',owner:owners[0],scope:'guidance',type:'programs',id:'program-1'};
 assert.equal((await call(route,{actor:-1,body:remove}))[0],401);
 assert.equal((await call(route,{body:remove,from:'https://outside.invalid'}))[0],403);
 assert.equal((await call(route,{actor:1,body:remove}))[0],409);
 assert.equal((await call(route,{actor:1,body:{...remove,owner:owners[1],id:'program-2'}}))[0],404);
 assert.equal((await call(route,{body:remove}))[0],200);
 assert.equal((await call(route,{body:remove}))[0],200);
 assert.equal((await call())[1].records.length,1);
 assert.equal((await call(route,{actor:1}))[1].records.length,0);
 const record='/api/guidance/record?type=programs&id=program-1';
 assert.equal((await call(record))[0],410);
 assert.equal((await call(record,{actor:2}))[0],410,'the second session on the same account also sees account trash');
 assert.equal((await call(record,{actor:1}))[0],200);
 assert.deepEqual((await call('/api/guidance/records'))[1].records.map(x=>x.source_record_id),['program-2']);
 assert.equal((await call(route,{body:{...remove,action:'restore'}}))[0],200);
 assert.equal((await call(record,{actor:2}))[1].record.fields.description,'original payload');
 const a4={...remove,scope:'a4',type:'',id:'a4-1'};
 assert.equal((await call(route,{body:a4}))[0],200);
 assert.equal((await call())[1].records[0].title,'مستند تجريبي');
 assert.equal((await call(route,{body:{...a4,action:'restore'}}))[0],200);
 assert.equal(db.prepare('SELECT count(*) n FROM docs_a4_records').get().n,1);
});
