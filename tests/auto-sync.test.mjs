import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const text=fs.readFileSync(new URL('../worker.js',import.meta.url),'utf8');
const auto=text.match(/const AUTO_SYNC=("(?:\\.|[^"\\])*");/);
test('automatic sync script can be parsed',()=>{
 assert.ok(auto,'auto-sync script exists');
 assert.doesNotThrow(()=>new vm.Script(JSON.parse(auto[1])));
});
test('device signaling requires an authenticated Docs session and same-origin request',()=>{
 assert.match(text,/async function docsAutoSyncApi\(request,env\)/);
 assert.match(text,/const user=await docsIdent\(request,env\)/);
 assert.match(text,/origin!==new URL\(request.url\).origin/);
 assert.match(text,/if\(!user\)return json\(\{ok:false,code:'UNAUTHORIZED'\},401\)/);
});
test('signaling sends only SDP; the relay never lists KV keys or accepts a content upload',()=>{
 assert.match(text,/INSERT INTO docs_sync_signals/);
 assert.doesNotMatch(text.slice(text.indexOf('async function docsAutoSyncApi'),text.indexOf('const PEER_SYNC')),/DOCS_AUTH_KV\.list|INSERT INTO docs_a4_records/);
 const script=JSON.parse(auto[1]);
 assert.match(script,/new RTCPeerConnection/);
 assert.match(script,/channel.send\(JSON.stringify\(\{type:'chunk'/);
 assert.doesNotMatch(script,/fetch\(['"]\/api\/upload/);
});
test('conflicting documents use stable id rather than replacing existing file',()=>{
 const script=JSON.parse(auto[1]);
 assert.match(script,/const conflictId='sync-'/);
 assert.match(script,/else if\(JSON.stringify\(query.result\)!==JSON.stringify\(doc\)/);
});

test('signaling is account scoped, bounded, accepts only data-channel offers and expires',async()=>{
 const {DatabaseSync}=await import('node:sqlite'),{default:worker}=await import('../worker.js');
 const db=new DatabaseSync(':memory:');
 try{
 db.exec(fs.readFileSync(new URL('../migrations/device-sync-signaling.sql',import.meta.url),'utf8'));
 const d1={prepare(query){return{bind(...args){const st=db.prepare(query.replace(/\?\d+/g,'?'));const ordered=[...query.matchAll(/\?(\d+)/g)].map(m=>args[Number(m[1])-1]);return{all:async()=>({results:st.all(...ordered)}),first:async()=>st.get(...ordered),run:async()=>({meta:st.run(...ordered)})}}}}};
 const tokens=['1','2','3'].map(x=>'dsk_'+x.repeat(64)),owners=['usr_device_sync_account_one','usr_device_sync_account_one','usr_device_sync_account_two'];
 const kv=new Map(await Promise.all(tokens.map(async(t,i)=>['session:'+Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(t))).toString('hex'),{user:{id:owners[i]}}])));
 const env={DOCS_DB:d1,DOCS_AUTH_KV:{get:async key=>kv.get(key),list(){throw Error('must not list KV')}}};
 const origin='https://docs.athat.app',dev=['1','2','3'].map(x=>'dev_'+x.repeat(32)),validSdp='v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n';
 const run=async(i,body,from=origin)=>{
  const token=i>=0?{cookie:'__Host-athat_docs_session='+tokens[i]}:{};
  const r=await worker.fetch(new Request(origin+'/api/device-sync',{method:'POST',headers:{...token,'content-type':'application/json',origin:from},body:JSON.stringify({device:dev[i]||dev[0],...body})}),env);
  return {status:r.status,...await r.json()};
 };
 const poll={action:'poll',heartbeat:true};
 assert.equal((await run(-1,poll)).status,401);
 assert.equal((await run(0,poll,'https://outside.invalid')).status,403);
 assert.equal((await run(0,{...poll,device:'invalid'})).status,400);
 assert.equal((await run(2,poll)).status,200);
 assert.equal((await run(0,poll)).status,200);
 const b=await run(1,poll);assert.deepEqual(b.peers,[{id:dev[0]}]);assert.deepEqual(b.messages,[]);
 assert.equal((await run(0,{action:'signal',to:dev[2],type:'offer',id:'a'.repeat(24),sdp:validSdp})).status,409);
 assert.equal((await run(0,{action:'signal',to:dev[1],type:'offer',id:'a'.repeat(24),sdp:'v=0\r\nrecord body test'})).status,400);
 const signal={action:'signal',to:dev[1],type:'offer',id:'b'.repeat(24),sdp:validSdp};
 assert.equal((await run(0,signal)).status,200);
 assert.equal((await run(0,{...signal,id:'c'.repeat(24)})).status,200);
 const read=await run(1,{action:'poll'});assert.equal(read.messages.length,1);assert.equal(read.messages[0].id,'c'.repeat(24));assert.equal(read.messages[0].from,dev[0]);
 assert.deepEqual((await run(2,{action:'poll',device:dev[1]})).messages,[]);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM docs_sync_signals').get().n,1);
 db.exec('UPDATE docs_sync_signals SET expires_at=0; UPDATE docs_sync_presence SET expires_at=0');
 assert.deepEqual((await run(1,{action:'poll'})).messages,[]);
 await run(0,poll);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM docs_sync_signals').get().n,0);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM docs_sync_presence').get().n,1);
 }finally{db.close();}
});
