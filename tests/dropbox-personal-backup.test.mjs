import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
const read=name=>fs.readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
const context={crypto:webcrypto,TextEncoder,TextDecoder,URL,URLSearchParams,Response,Request,AbortSignal,AbortController,setTimeout,clearTimeout,btoa,atob,Date,Intl,Uint8Array,fetch};
const server=vm.runInNewContext(read('dropbox-oauth.js')+';({docsDropboxEndpoint,dropboxOpen,dropboxEncryptionKey,dropboxDigest,DOCS_DROPBOX_REDIRECT,docsDropboxAutoDiscovery})',context);
const client=vm.runInNewContext(read('dropbox-backup.js')+';({dbxVault,dbxEnvelope,dbxContentHash,dbxWeekday,dbxPrefix,dbxUploadArgs,dbxOpenBackup,dbxValidateEnvelope,dbxBackupEntry,dbxReadVerified,dbxRestorePlan})',context);
const respond=(body,status=200)=>new Response(JSON.stringify(body),{status});
const origin='https://docs.athat.app';
function fakeDb(){
 const links=new Map(),pending=new Map();
 return {links,pending,prepare(sql){return {bind(...args){return {
 async first(){const [uid,state,now]=args;if(sql.startsWith('SELECT'))return links.get(uid)||null;if(sql.startsWith('DELETE FROM docs_dropbox_pending')){const row=pending.get(uid);if(row?.state_hash!==state||row.expires_at<now)return null;pending.delete(uid);return row}throw Error(sql)},
 async run(){const [uid,b,c,d]=args;if(sql.startsWith('INSERT INTO docs_dropbox_pending')){pending.set(uid,{state_hash:b,verifier_sealed:c,expires_at:d});return {meta:{changes:1}}}if(sql.startsWith('INSERT OR IGNORE')){if(links.has(uid)||[...links.values()].some(v=>v.dropbox_account_id===b))return {meta:{changes:0}};links.set(uid,{dropbox_account_id:b,refresh_sealed:c,link_id:d});return {meta:{changes:1}}}if(sql.startsWith('DELETE FROM docs_dropbox_links')){if(links.get(uid)?.link_id===b)links.delete(uid);return {meta:{changes:1}}}throw Error(sql)}
 }}}}}
}
const key=Buffer.alloc(32,7).toString('base64url');
const req=(path,user,method='POST',originHeader=origin,body)=>new Request(origin+path,{method,headers:{origin:originHeader,'x-test-user':user||''},...(body?{body:JSON.stringify(body)}:{})});
const ident=async r=>({id:r.headers.get('x-test-user')});
const scopes='account_info.read files.metadata.read files.metadata.write files.content.read files.content.write';
function fakeProvider(){
 let calls=[];
 return {calls,fetcher:async(url,options)=>{
  calls.push({url,body:options.body,headers:options.headers,redirect:options.redirect});
  if(url.endsWith('/auth/token/revoke'))return new Response(null);
  const args=new URLSearchParams(options.body);
  if(args.get('grant_type')==='authorization_code')return respond({access_token:'temporary-A',refresh_token:'refresh-only-A',account_id:'dbid:owner-a',expires_in:14400,scope:scopes});
  if(args.get('refresh_token')==='refresh-only-A')return respond({access_token:'temporary-refresh-A',expires_in:14400});
  return respond({error:'invalid_grant'},400)
 }}
}
test('fails closed without feature flag or master key; POST origin enforced',async()=>{
 const env={DOCS_DB:fakeDb(),DOCS_DROPBOX_MASTER_KEY:key};
 assert.equal((await server.docsDropboxEndpoint(req('/api/dropbox/status','a'),env,ident,respond)).status,503);
 env.DOCS_DROPBOX_ENABLED='true';
 assert.equal((await server.docsDropboxEndpoint(req('/api/dropbox/status','a','POST','https://example.org'),env,ident,respond)).status,403);
 assert.equal((await server.docsDropboxEndpoint(req('/api/dropbox/status',''),env,ident,respond)).status,401);
});
test('PKCE state is account-bound and single use; encrypted refresh stays on server; disconnect revokes',async()=>{
 const db=fakeDb(),env={DOCS_DB:db,DOCS_DROPBOX_MASTER_KEY:key,DOCS_DROPBOX_ENABLED:'true',DOCS_DROPBOX_LIVE_USER:'a'},provider=fakeProvider();
 const run=(path,id,method='POST')=>server.docsDropboxEndpoint(req(path,id,method),env,ident,respond,provider.fetcher);
 const start=await (await run('/api/dropbox/connect','a')).json();assert.equal(start.ok,true);
 const params=new URL(start.url).searchParams;
 assert.equal(params.get('code_challenge_method'),'S256');assert.equal(params.get('token_access_type'),'offline');assert.equal(params.get('redirect_uri'),server.DOCS_DROPBOX_REDIRECT);
 const path='/auth/dropbox/callback?code=fixture-code&state='+params.get('state');
 const bridge=await run(path,'','GET');assert.equal(bridge.status,303);
 assert.match(bridge.headers.get('location'),/^\/#docs-dropbox-oauth=/);assert.equal(provider.calls.length,0);
 const returned=new URLSearchParams(decodeURIComponent(bridge.headers.get('location').split('#docs-dropbox-oauth=')[1]));
 const complete=id=>server.docsDropboxEndpoint(req('/api/dropbox/complete',id,'POST',origin,{state:returned.get('state'),code:returned.get('code')}),env,ident,respond,provider.fetcher);
 const wrong=await complete('b');assert.equal(wrong.status,503);assert.equal(provider.calls.length,0);
 const good=await complete('a');assert.equal((await good.json()).connected,true);
 assert.equal(typeof provider.calls[0].body,'string');assert.equal(provider.calls[0].redirect,'manual');const verifier=new URLSearchParams(provider.calls[0].body).get('code_verifier');assert.equal(await server.dropboxDigest(verifier),params.get('code_challenge'));
 assert.ok(db.links.get('a').refresh_sealed);assert.doesNotMatch(db.links.get('a').refresh_sealed,/refresh-only-A/);
 assert.equal((await run('/api/dropbox/status','b')).status,503);
 assert.equal((await run('/api/dropbox/token','b')).status,503);
 const replay=await complete('a');assert.equal((await replay.json()).code,'STATE');
 const output=await (await run('/api/dropbox/token','a')).json();assert.equal(output.accessToken,'temporary-refresh-A');assert.equal('refresh_token' in output,false);
 const secretKey=await server.dropboxEncryptionKey(env),row=db.links.get('a');
 await assert.rejects(server.dropboxOpen(secretKey,row.refresh_sealed,'refresh:b:'+row.dropbox_account_id+':'+row.link_id));
 assert.equal((await run('/api/dropbox/disconnect','a')).status,200);assert.equal(db.links.size,0);assert.ok(provider.calls.at(-1).url.endsWith('/auth/token/revoke'));
});
test('backup envelope hides data and interoperates with existing AES-GCM format',async()=>{
 const password='fixture recovery phrase 123',snapshot={app:'ATHAT-DOCS-LOCAL-FULL',accountId:'fixture-owner',documents:[{id:'fixture',title:'SYNTHETIC_STUDENT'}]};
 const vault=await client.dbxVault(password);assert.equal(vault.key.extractable,false);
 const bytes=await client.dbxEnvelope(snapshot,vault),second=await client.dbxEnvelope(snapshot,vault);
 const a=JSON.parse(new TextDecoder().decode(bytes)),b=JSON.parse(new TextDecoder().decode(second));
 assert.equal(a.format,'ATHAT-DOCS-ENCRYPTED-BACKUP');assert.notEqual(a.iv,b.iv);assert.doesNotMatch(JSON.stringify(a),/SYNTHETIC_STUDENT|fixture-owner/);
 const base=await webcrypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
 const k=await webcrypto.subtle.deriveKey({name:'PBKDF2',salt:Buffer.from(a.salt,'base64'),iterations:250000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['decrypt']);
 const plain=await webcrypto.subtle.decrypt({name:'AES-GCM',iv:Buffer.from(a.iv,'base64')},k,Buffer.from(a.ciphertext,'base64'));
 assert.deepEqual(JSON.parse(new TextDecoder().decode(plain)),snapshot);
 const changed=Buffer.from(a.ciphertext,'base64');changed[0]^=1;
 await assert.rejects(webcrypto.subtle.decrypt({name:'AES-GCM',iv:Buffer.from(a.iv,'base64')},k,changed));
});
test('separate owner paths, CRASH-safe revision updates and Riyadh weekday slots',async()=>{
 assert.notEqual(await client.dbxPrefix('a'),await client.dbxPrefix('b'));
 assert.equal(client.dbxWeekday(new Date('2026-12-05T20:59:59Z')),7);assert.equal(client.dbxWeekday(new Date('2026-12-05T21:00:00Z')),1);
 const add=client.dbxUploadArgs('/test.json',null),update=client.dbxUploadArgs('/test.json','rev1');
 assert.equal(add.mode,'add');assert.equal(update.mode.update,'rev1');assert.equal(update.strict_conflict,true);assert.equal(update.autorename,false);
 const input=new TextEncoder().encode('abc');const first=await webcrypto.subtle.digest('SHA-256',input),expected=Buffer.from(await webcrypto.subtle.digest('SHA-256',first)).toString('hex');
 assert.equal(await client.dbxContentHash(input),expected);
});
test('source uses only encrypted bytes for upload and never silently applies restore',()=>{
 const ui=read('dropbox-backup.js');assert.match(ui,/const bytes=await dbxEnvelope/);assert.match(ui,/dbxFetch\('upload',token,epoch,bytes/);assert.match(ui,/result\.content_hash!==hash/);assert.match(ui,/localStorage\.setItem\(optInKey\(id\),'1'\)/);assert.doesNotMatch(ui.replace("localStorage.setItem(optInKey(id),'1')",''),/docsApplyFullBackup|localStorage\.setItem/);assert.match(ui,/if\(!confirm\('تم التحقق من أحدث نسخة/);assert.match(ui,/if\(!vault\|\|!optedIn\(owner\)/);assert.match(ui,/document\.addEventListener\('athat-docs-logout',\(\)=>\{pendingOAuth=null;callbackError=null;invalidate/);
});

test('pilot is explicitly allowlisted and real data collection is disabled in pilot UI',async()=>{
 const env={DOCS_DB:fakeDb(),DOCS_DROPBOX_MASTER_KEY:key,DOCS_DROPBOX_ENABLED:'pilot',DOCS_DROPBOX_PILOT_USER:'a'};
 assert.equal((await server.docsDropboxEndpoint(req('/api/dropbox/status','b'),env,ident,respond)).status,503);
 assert.equal((await server.docsDropboxEndpoint(req('/api/dropbox/connect','b'),env,ident,respond)).status,503);
 const answer=await server.docsDropboxEndpoint(req('/api/dropbox/status','a'),env,ident,respond);assert.equal((await answer.json()).pilot,true);
 const ui=read('dropbox-backup.js');
 assert.match(ui,/async function runBackup\(force\)\{\s*if\(pilot\)return/);
 assert.match(read('dropbox-oauth.js'),/fixture=JSON.stringify\(\{app:'ATHAT-DOCS-TEST'/); assert.match(ui,/server\('trial',epoch\)/);
 assert.match(ui,/if\(connected&&!pilot\)/);
 assert.match(ui,/location.href|history.replaceState/);
});

test('closed pilot round trips only its server-made encrypted fixture, never exposes token',async()=>{
 const db=fakeDb(),env={DOCS_DB:db,DOCS_DROPBOX_MASTER_KEY:key,DOCS_DROPBOX_ENABLED:'pilot',DOCS_DROPBOX_PILOT_USER:'a'},provider=fakeProvider();
 let remote=null,tamper=false,uploads=0;
 const fetcher=async(url,opt)=>{
  if(!url.startsWith('https://content.dropboxapi.com/'))return provider.fetcher(url,opt);
  assert.equal(opt.headers.authorization,'Bearer temporary-refresh-A');assert.equal(opt.redirect,'manual');
  const arg=JSON.parse(opt.headers['Dropbox-API-Arg']);
  if(url.endsWith('/files/upload')){
   uploads++;assert.match(arg.path,/^\/docs-pilot-[a-f0-9]{32}\.json$/);assert.equal(arg.mode,'add');assert.equal(arg.autorename,false);
   remote=Buffer.from(opt.body);assert.doesNotMatch(remote.toString(),/plaintext-attempt|synthetic-only|ATHAT-DOCS-TEST|temporary-refresh-A/);
   assert.equal(JSON.parse(remote.toString()).format,'ATHAT-DOCS-TRIAL');
   return respond({rev:'abc123',path_lower:arg.path,content_hash:await client.dbxContentHash(remote)});
  }
  assert.equal(arg.path,'rev:abc123');return new Response(tamper?Buffer.concat([remote,Buffer.from('x')]):remote);
 };
 const run=(path,id='a',body)=>server.docsDropboxEndpoint(req('/api/dropbox/'+path,id,'POST',origin,body),env,ident,respond,fetcher);
 const open=await (await run('connect')).json(),state=new URL(open.url).searchParams.get('state');
 assert.equal((await run('complete','a',{state,code:'fixture'})).status,200);
 assert.equal((await run('token')).status,403);
 assert.equal((await run('trial','b')).status,503);
 assert.equal(uploads,0);
 const tested=await (await run('trial','a',{payload:'plaintext-attempt'})).json();
 assert.deepEqual(tested,{ok:true,verified:true});
 assert.equal(uploads,1);
 tamper=true;const altered=await run('trial');assert.equal(altered.status,502);assert.equal((await altered.json()).code,'TRIAL_CONTENT_MISMATCH');
});

test('provider errors are classified without leaking OAuth data, consumed state and no saved link',async()=>{
 const db=fakeDb(),env={DOCS_DB:db,DOCS_DROPBOX_MASTER_KEY:key,DOCS_DROPBOX_ENABLED:'pilot',DOCS_DROPBOX_PILOT_USER:'a'};
 const run=(path,body,fetcher)=>server.docsDropboxEndpoint(req('/api/dropbox/'+path,'a','POST',origin,body),env,ident,respond,fetcher);
 for(const [failure,expected] of [['invalid_client','DROPBOX_INVALID_CLIENT'],['invalid_grant','DROPBOX_INVALID_GRANT'],['other-private','DROPBOX_TOKEN_REJECTED']]){
  const begin=await (await run('connect')).json(),state=new URL(begin.url).searchParams.get('state');
  const result=await run('complete',{state,code:'secret-code-fixture'},async()=>respond({error:failure,error_description:'secret-provider-description'},400));
  assert.equal(result.status,502);const data=await result.json();assert.deepEqual(data,{ok:false,code:expected});assert.equal(db.links.size,0);assert.equal(db.pending.size,0);
  assert.equal((await run('complete',{state,code:'secret-code-fixture'})).status,400);
 }
 const begin=await (await run('connect')).json(),state=new URL(begin.url).searchParams.get('state');
 let requests=0;
 const redirected=await run('complete',{state,code:'secret-code-fixture'},async(url,options)=>{requests++;assert.equal(options.redirect,'manual');return new Response(null,{status:307,headers:{location:'https://example.org/never-follow'}})});
 assert.deepEqual(await redirected.json(),{ok:false,code:'DROPBOX_NETWORK'});assert.equal(requests,1);assert.equal(db.links.size,0);
 const ui=read('dropbox-backup.js');assert.match(ui,/callbackError=\{owner,text:message\}/);assert.match(ui,/callbackError\?\.owner===owner/);
});


test('production tokens require a named approved account; switching flag alone cannot enable real backups',async()=>{
 const db=fakeDb(),env={DOCS_DB:db,DOCS_DROPBOX_MASTER_KEY:key,DOCS_DROPBOX_ENABLED:'true',DOCS_DROPBOX_PILOT_USER:'pilot'};
 const run=id=>server.docsDropboxEndpoint(req('/api/dropbox/status',id),env,ident,respond);
 assert.equal((await (await run('pilot')).json()).pilot,true);
 assert.equal((await run('other')).status,503);
 assert.equal(server.docsDropboxAutoDiscovery(env,{id:'pilot'}),false);
 env.DOCS_DROPBOX_LIVE_USER='approved';
 assert.equal(server.docsDropboxAutoDiscovery(env,{id:'approved'}),true);assert.equal(server.docsDropboxAutoDiscovery(env,{id:'other'}),false);
 assert.equal((await (await run('approved')).json()).pilot,false);
 assert.equal((await (await run('pilot')).json()).pilot,true);
 assert.equal((await run('other')).status,503);
});
test('new device can read an owner verified cloud backup with the same recovery phrase',async()=>{
 const pass='synthetic recovery phrase 123',owner='fixture-owner',snapshot={app:'ATHAT-DOCS-LOCAL-FULL',version:3,accountId:owner,documents:[{id:'d1',title:'fixture'}],snapshots:[],deletions:[]};
 const a=await client.dbxVault(pass),bytes=await client.dbxEnvelope(snapshot,a),file=JSON.parse(new TextDecoder().decode(bytes));
 const prefix=await client.dbxPrefix(owner),name=prefix+'a'.repeat(32)+'-1.json',entry={'.tag':'file',name,path_lower:'/'+name,size:bytes.length,content_hash:await client.dbxContentHash(bytes),rev:'abc123',server_modified:'2026-12-17T10:00:00Z'};
 assert.ok(client.dbxBackupEntry(entry,prefix));assert.equal(client.dbxBackupEntry(entry,await client.dbxPrefix('other')),false);
 assert.equal(client.dbxBackupEntry({...entry,rev:'rev:unsafe'},prefix),false);
 const verified=await client.dbxReadVerified(new Response(bytes),entry);
 const b=await client.dbxVault(pass,verified.envelope.salt);
 assert.deepEqual(JSON.parse(JSON.stringify(await client.dbxOpenBackup(verified.envelope,b,owner))),snapshot);
 await assert.rejects(client.dbxOpenBackup(verified.envelope,b,'other'));
 const bad=await client.dbxVault('incorrect synthetic phrase',file.salt);
 await assert.rejects(client.dbxOpenBackup(file,bad,owner));
 const tampered=bytes.slice();tampered[tampered.length-2]^=1;
 await assert.rejects(client.dbxReadVerified(new Response(tampered),entry));
 await assert.rejects(client.dbxReadVerified(new Response(bytes),{...entry,size:bytes.length-1}));
 await assert.rejects(client.dbxReadVerified(new Response(bytes),entry,()=>false));
 await assert.rejects(client.dbxReadVerified(new Response(bytes),{...entry,size:64*1024*1024+1}));
});
test('restore plans are add-only and exclude deleted, trashed, stale server and cross-account records',()=>{
 const owner='a',d=id=>({id,title:id}),backup={accountId:owner,documents:[d('new'),d('existing'),d('deleted'),d('remote-deleted'),d('trash'),d('remote-trash'),d('new'),{id:'wrong',title:'no',owner:'b'}],snapshots:[{id:'local',kind:'local-workday-schedule',owner},{id:'cached',kind:'server-cache'},{id:'existing-snapshot',kind:'local-followup'},{id:'foreign',kind:'local-followup',owner:'b'},{id:'work-table-trash-local:remote-trash',kind:'work-table-local-trash'}],deletions:[{id:'remote-deleted'}]};
 const local={documents:[d('existing')],snapshots:[{id:'existing-snapshot'},{id:'work-table-trash-local:trash',kind:'work-table-local-trash'}],deletions:[{id:'deleted'}]};
 const plan=client.dbxRestorePlan(backup,local,owner,()=>true);
 assert.deepEqual(Array.from(plan.documents,x=>x.id),['new']);assert.deepEqual(Array.from(plan.snapshots,x=>x.id),['local']);
 assert.equal(plan.skipped,11);assert.throws(()=>client.dbxRestorePlan(backup,local,'b'));
});
