// Per-account Dropbox OAuth. No user documents or plaintext refresh tokens are persisted here.
const DOCS_DROPBOX_APP_KEY='jq6jd1hfslg9f86';
const DOCS_DROPBOX_ORIGIN='https://docs.athat.app';
const DOCS_DROPBOX_REDIRECT=DOCS_DROPBOX_ORIGIN+'/auth/dropbox/callback';
const DOCS_DROPBOX_SCOPES='account_info.read files.metadata.read files.metadata.write files.content.read files.content.write';
const dropboxEncoder=new TextEncoder();
const dropboxB64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')};
const dropboxUnb64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));
const dropboxRandom=()=>dropboxB64(crypto.getRandomValues(new Uint8Array(32)));
async function dropboxDigest(s){return dropboxB64(new Uint8Array(await crypto.subtle.digest('SHA-256',dropboxEncoder.encode(s))))}
function docsDropboxAutoDiscovery(env,user){return env.DOCS_DROPBOX_ENABLED==='true'&&typeof user?.id==='string'&&!!user.id&&env.DOCS_DROPBOX_LIVE_USER===user.id}
async function dropboxEncryptionKey(env){
 if(!['true','pilot'].includes(env.DOCS_DROPBOX_ENABLED)||!env.DOCS_DB||typeof env.DOCS_DROPBOX_MASTER_KEY!=='string')return null;
 try{const raw=dropboxUnb64(env.DOCS_DROPBOX_MASTER_KEY);if(raw.length!==32)return null;return await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt'])}catch{return null}
}
async function dropboxSeal(key,value,aad){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const out=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:dropboxEncoder.encode(aad)},key,dropboxEncoder.encode(value));
 return dropboxB64(iv)+'.'+dropboxB64(new Uint8Array(out))
}
async function dropboxOpen(key,value,aad){
 const parts=String(value).split('.');if(parts.length!==2)throw Error('Invalid seal');
 const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:dropboxUnb64(parts[0]),additionalData:dropboxEncoder.encode(aad)},key,dropboxUnb64(parts[1]));
 return new TextDecoder().decode(plain)
}
async function dropboxToken(params,fetcher=fetch){
 let r,value;
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try{
  // Explicit form serialization and controller are compatible with the deployed Worker.
  // Do not follow redirects with authorization codes or refresh tokens.
  r=await fetcher('https://api.dropboxapi.com/oauth2/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({...params,client_id:DOCS_DROPBOX_APP_KEY}).toString(),redirect:'manual',signal:controller.signal});
  if(r.status>=300&&r.status<400)throw new Error('Unexpected Dropbox token redirect');
  value=await r.json().catch(()=>({}));
 }catch{throw Object.assign(new Error('Dropbox token connection failed'),{code:'DROPBOX_NETWORK'})}
 finally{clearTimeout(timer)}
 if(!r.ok){
  const known={invalid_grant:'DROPBOX_INVALID_GRANT',invalid_client:'DROPBOX_INVALID_CLIENT',invalid_request:'DROPBOX_INVALID_REQUEST',unauthorized_client:'DROPBOX_INVALID_CLIENT',invalid_scope:'DROPBOX_INVALID_SCOPE'};
  throw Object.assign(new Error('Dropbox token exchange failed'),{invalid:r.status===400&&value.error==='invalid_grant',code:Object.hasOwn(known,value.error)?known[value.error]:'DROPBOX_TOKEN_REJECTED'});
 }
 if(typeof value.access_token!=='string'||!value.access_token||!Number.isFinite(value.expires_in)||value.expires_in<=0)throw Object.assign(new Error('Dropbox token response invalid'),{code:'DROPBOX_TOKEN_RESPONSE'});
 return value
}
function dropboxOAuthBridge(url){
 // The Docs session cookie is SameSite=Strict. Do not require or weaken it on a cross-site GET.
 // Move the short-lived callback values to the same-origin page, then complete by authenticated POST.
 const state=url.searchParams.get('state')||'',code=url.searchParams.get('code')||'';
 const valid=/^[A-Za-z0-9_-]{43}$/.test(state)&&code.length<=4096;
 const params=new URLSearchParams(valid?{state,code,cancelled:url.searchParams.has('error')?'1':'0'}:{cancelled:'1'});
 return new Response(null,{status:303,headers:{location:'/#docs-dropbox-oauth='+encodeURIComponent(params.toString()),'cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff'}})
}
// Injection keeps the existing worker's authentication and response helpers as the sole authority.
async function dropboxTrial(token,fetcher){
 // This endpoint accepts no upload bytes. Even a modified client cannot use it to upload real records.
 const fixture=JSON.stringify({app:'ATHAT-DOCS-TEST',version:1,kind:'synthetic-only'});
 const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 const encrypted=await dropboxSeal(key,fixture,'trial:v1');
 const file=JSON.stringify({format:'ATHAT-DOCS-TRIAL',version:1,algorithm:'AES-256-GCM',encrypted});
 const raw=dropboxEncoder.encode(file), digest=await crypto.subtle.digest('SHA-256',raw);
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',digest)),n=>n.toString(16).padStart(2,'0')).join('');
 const destination='/docs-pilot-'+Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')+'.json';
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);
 const call=async(op,arg,body)=>{
  try{
   return await fetcher('https://content.dropboxapi.com/2/files/'+op,{
    method:'POST',headers:{authorization:'Bearer '+token,'Dropbox-API-Arg':JSON.stringify(arg),...(body?{'content-type':'application/octet-stream'}:{})},...(body?{body}:{}),redirect:'manual',signal:controller.signal
   })
  }catch{throw Error(op==='upload'?'TRIAL_UPLOAD_NETWORK':'TRIAL_DOWNLOAD_NETWORK')}
 };
 try{
  const upload=await call('upload',{path:destination,mode:'add',autorename:false,strict_conflict:true,mute:true},raw);
  if(!upload.ok)throw Error('TRIAL_UPLOAD_FAILED');
  const meta=await upload.json();
  if(meta.path_lower!==destination||meta.content_hash!==hash||typeof meta.rev!=='string'||!/^[a-z0-9]{6,128}$/i.test(meta.rev))throw Error('TRIAL_UPLOAD_METADATA');
  const download=await call('download',{path:'rev:'+meta.rev});
  if(!download.ok)throw Error('TRIAL_DOWNLOAD_FAILED');
  const reader=download.body?.getReader();if(!reader)throw Error('TRIAL_DOWNLOAD_FAILED');
  const bytes=new Uint8Array(raw.length);let pos=0;
  try{for(;;){const result=await reader.read();if(result.done)break;if(result.value.length>bytes.length-pos)throw Error('TRIAL_CONTENT_MISMATCH');bytes.set(result.value,pos);pos+=result.value.length}}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
  const text=new TextDecoder().decode(bytes);
  if(pos!==raw.length||text!==file||await dropboxOpen(key,JSON.parse(text).encrypted,'trial:v1')!==fixture)throw Error('TRIAL_CONTENT_MISMATCH');
  return true
 }finally{clearTimeout(timer)}
}
async function docsDropboxEndpoint(request,env,identify=docsIdent,respond=json,fetcher=fetch){
 const url=new URL(request.url),path=url.pathname,callback=path==='/auth/dropbox/callback';
 const fail=(code,status=400)=>respond({ok:false,code},status);
 if(url.origin!==DOCS_DROPBOX_ORIGIN)return fail('UNAVAILABLE',404);
 if(callback?request.method!=='GET':request.method!=='POST')return fail('METHOD',405);
 if(!callback&&request.headers.get('origin')!==url.origin)return fail('ORIGIN_REQUIRED',403);
 const key=await dropboxEncryptionKey(env);
 if(!key)return fail('DISABLED',503);
 if(callback)return dropboxOAuthBridge(url);
 try{
  const user=await identify(request,env);
  const uid=String(user?.id||'');if(!uid)return fail('UNAUTHORIZED',401);
  // Production access is never global: only an explicitly approved account can request real backup tokens.
  const pilot=!docsDropboxAutoDiscovery(env,{id:uid});
  if(pilot&&(!env.DOCS_DROPBOX_PILOT_USER||uid!==env.DOCS_DROPBOX_PILOT_USER))return fail('DISABLED',503);
  const db=env.DOCS_DB;
  const link=()=>db.prepare('SELECT dropbox_account_id,refresh_sealed,link_id FROM docs_dropbox_links WHERE user_id=?1').bind(uid).first();
  if(path==='/api/dropbox/status'){
   const row=await link();return respond({ok:true,connected:!!row,linkId:row?.link_id||null,pilot})
  }
  if(path==='/api/dropbox/connect'){
   if(await link())return fail('ALREADY_CONNECTED',409);
   const state=dropboxRandom(),verifier=dropboxRandom(),stateHash=await dropboxDigest(state);
   const sealed=await dropboxSeal(key,verifier,'pending:'+uid+':'+stateHash);
   await db.prepare('INSERT INTO docs_dropbox_pending(user_id,state_hash,verifier_sealed,expires_at) VALUES(?1,?2,?3,?4) ON CONFLICT(user_id) DO UPDATE SET state_hash=excluded.state_hash,verifier_sealed=excluded.verifier_sealed,expires_at=excluded.expires_at').bind(uid,stateHash,sealed,Date.now()+600000).run();
   const params=new URLSearchParams({client_id:DOCS_DROPBOX_APP_KEY,response_type:'code',redirect_uri:DOCS_DROPBOX_REDIRECT,token_access_type:'offline',scope:DOCS_DROPBOX_SCOPES,code_challenge:await dropboxDigest(verifier),code_challenge_method:'S256',state});
   return respond({ok:true,url:'https://www.dropbox.com/oauth2/authorize?'+params})
  }
  if(path==='/api/dropbox/complete'){
   const raw=await request.text();if(raw.length>8192)return fail('INVALID_CALLBACK');
   let input;try{input=JSON.parse(raw)}catch{return fail('INVALID_CALLBACK')}
   const state=typeof input?.state==='string'?input.state:'';
   if(!/^[A-Za-z0-9_-]{43}$/.test(state))return fail('STATE');
   const stateHash=await dropboxDigest(state);
   // DELETE RETURNING consumes a state exactly once, bound to the logged-in Docs owner.
   const pending=await db.prepare('DELETE FROM docs_dropbox_pending WHERE user_id=?1 AND state_hash=?2 AND expires_at>=?3 RETURNING verifier_sealed').bind(uid,stateHash,Date.now()).first();
   if(!pending||await link())return fail('STATE');
   const code=typeof input?.code==='string'?input.code:'';
   if(input.cancelled===true||!code||code.length>4096)return fail('CANCELLED');
   let verifier;
   try{verifier=await dropboxOpen(key,pending.verifier_sealed,'pending:'+uid+':'+stateHash)}catch{return fail('DROPBOX_STATE_KEY',503)}
   let token;
   try{token=await dropboxToken({grant_type:'authorization_code',code,redirect_uri:DOCS_DROPBOX_REDIRECT,code_verifier:verifier},fetcher)}catch(error){
    // Error classifications are allowlisted. Never return or log provider bodies, codes, or tokens.
    const allowed=['DROPBOX_NETWORK','DROPBOX_INVALID_GRANT','DROPBOX_INVALID_CLIENT','DROPBOX_INVALID_REQUEST','DROPBOX_INVALID_SCOPE','DROPBOX_TOKEN_REJECTED','DROPBOX_TOKEN_RESPONSE'];
    return fail(allowed.includes(error.code)?error.code:'DROPBOX_TOKEN_REJECTED',502);
   }
   if(typeof token.refresh_token!=='string'||!token.refresh_token)return fail('DROPBOX_REFRESH_MISSING',502);
   if(typeof token.account_id!=='string'||!token.account_id)return fail('DROPBOX_ACCOUNT_MISSING',502);
   if(!DOCS_DROPBOX_SCOPES.split(' ').every(scope=>String(token.scope||'').trim().split(/\s+/).includes(scope)))return fail('DROPBOX_SCOPE_MISSING',502);
   const linkId=dropboxRandom(),sealed=await dropboxSeal(key,token.refresh_token,'refresh:'+uid+':'+token.account_id+':'+linkId);
   const saved=await db.prepare('INSERT OR IGNORE INTO docs_dropbox_links(user_id,dropbox_account_id,refresh_sealed,link_id) VALUES(?1,?2,?3,?4)').bind(uid,token.account_id,sealed,linkId).run();
   if(!saved.meta?.changes)return fail('ALREADY_CONNECTED',409);
   return respond({ok:true,connected:true,linkId,pilot})
  }
  if(pilot&&path==='/api/dropbox/token')return fail('PILOT_ONLY',403);
  if(!pilot&&path==='/api/dropbox/trial')return fail('PILOT_ONLY',403);
  if(path==='/api/dropbox/trial'||path==='/api/dropbox/token'||path==='/api/dropbox/disconnect'){
   const row=await link();
   if(!row)return fail('NOT_CONNECTED',404);
   const refresh=await dropboxOpen(key,row.refresh_sealed,'refresh:'+uid+':'+row.dropbox_account_id+':'+row.link_id);
   let token;
   try{token=await dropboxToken({grant_type:'refresh_token',refresh_token:refresh},fetcher)}catch(error){
    if(error.invalid){await db.prepare('DELETE FROM docs_dropbox_links WHERE user_id=?1 AND link_id=?2').bind(uid,row.link_id).run();return fail('REAUTH_REQUIRED',401)}
    throw error
   }
   const current=await link();if(current?.link_id!==row.link_id)return fail('LINK_CHANGED',409);
   if(path==='/api/dropbox/trial'){
    try{await dropboxTrial(token.access_token,fetcher);return respond({ok:true,verified:true})}
    catch(error){const known=['TRIAL_UPLOAD_NETWORK','TRIAL_DOWNLOAD_NETWORK','TRIAL_UPLOAD_FAILED','TRIAL_UPLOAD_METADATA','TRIAL_DOWNLOAD_FAILED','TRIAL_CONTENT_MISMATCH'];return fail(known.includes(error.message)?error.message:'TRIAL_FAILED',502)}
   }
   if(path==='/api/dropbox/disconnect'){
    // Revoke first; never remove the stored authorization if Dropbox could not revoke it.
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
    let revoked;
    try{revoked=await fetcher('https://api.dropboxapi.com/2/auth/token/revoke',{method:'POST',headers:{authorization:'Bearer '+token.access_token},redirect:'manual',signal:controller.signal})}
    catch{return fail('REVOKE_FAILED',502)}
    finally{clearTimeout(timer)}
    if(!revoked.ok)return fail('REVOKE_FAILED',502);
    await db.prepare('DELETE FROM docs_dropbox_links WHERE user_id=?1 AND link_id=?2').bind(uid,row.link_id).run();
    return respond({ok:true})
   }
   return respond({ok:true,accessToken:token.access_token,expiresIn:token.expires_in,linkId:row.link_id})
  }
  return fail('NOT_FOUND',404)
 }catch{return fail('UNAVAILABLE',503)}
}

