import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.js';
const root='https://docs.athat.app';
const token='dsk_'+'9'.repeat(64);
const id='usr_6a351b83-70aa-46f6-98f1-15bf076d019e';
const loginIdentifier='mr.abdulmohsinalotaibi@gmail.com';
const digest=async s=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))).toString('hex');
test('personal archive bridge requires the actual Docs owner, accepts only a matching proof, and burns each code',async()=>{
 const codes=new Map();let signedOwner=true;
 const db={prepare(sql){let args=[];return {bind(...a){args=a;return this},async run(){
  if(sql.startsWith('INSERT')){codes.set(args[0],{challenge:args[1],owner:args[2],expires:args[3]})}
  return {success:true};
 },async first(){const hit=codes.get(args[0]);if(!hit||hit.challenge!==args[1]||hit.expires<=args[2])return null;codes.delete(args[0]);return {owner:hit.owner}}}},
 async batch(prepared){return await Promise.all(prepared.map(x=>x.run()))}};
 const sessionKey='session:'+await digest(token);
 const env={DOCS_DB:db,DOCS_AUTH_KV:{async get(key){if(key!==sessionKey)return null;return {user:{id:signedOwner?id:'usr_not-the-owner',loginIdentifier}}}}};
 const verifier='c'.repeat(64),state='a'.repeat(64),challenge=await digest(verifier);
 const path='/api/my-archive/authorize?state='+state+'&challenge='+challenge;
 const auth=cookie=>worker.fetch(new Request(root+path,{headers:cookie?{cookie}:{}}),env);
 assert.equal((await auth()).status,401);
 signedOwner=false;assert.equal((await auth('__Host-athat_docs_session='+token)).status,401);
 signedOwner=true;const issued=await auth('__Host-athat_docs_session='+token);assert.equal(issued.status,303);
 assert.equal(issued.headers.get('referrer-policy'),'no-referrer');
 const where=new URL(issued.headers.get('location'));assert.equal(where.origin,'https://my.athat.app');assert.equal(where.searchParams.get('state'),state);
 const code=where.searchParams.get('code');assert.match(code,/^[0-9a-f]{64}$/);
 const redeem=v=>worker.fetch(new Request(root+'/api/my-archive/redeem',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code,verifier:v})}),env);
 assert.equal((await redeem('d'.repeat(64))).status,401);
 const ok=await redeem(verifier);assert.equal(ok.status,200);const result=await ok.json();
 assert.deepEqual(result,{ok:true,owner:await digest('my-archive:'+id)});
 assert.equal((await redeem(verifier)).status,401);
});
