// Local-first encrypted personal Dropbox backups. Never uploads the unencrypted snapshot.
const DBX_SAFE_MAX=64*1024*1024;
const dbxText=new TextEncoder();
function dbxBase64(buffer){const bytes=new Uint8Array(buffer);let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s)}
function dbxHex(buffer){return Array.from(new Uint8Array(buffer),b=>b.toString(16).padStart(2,'0')).join('')}
async function dbxHash(value){return dbxHex(await crypto.subtle.digest('SHA-256',value))}
async function dbxContentHash(bytes){
 const hashes=[];for(let i=0;i<bytes.length;i+=4194304)hashes.push(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes.subarray(i,i+4194304))));
 const combined=new Uint8Array(hashes.length*32);hashes.forEach((hash,i)=>combined.set(hash,i*32));
 return dbxHash(combined)
}
async function dbxVault(passphrase,encodedSalt=null){
 if(typeof passphrase!=='string'||passphrase.length<16||passphrase.length>512)throw Error('استخدم عبارة استعادة مستقلة من 16 حرفًا على الأقل.');
 const salt=encodedSalt===null?crypto.getRandomValues(new Uint8Array(16)):dbxDecode(encodedSalt,16),base=await crypto.subtle.importKey('raw',dbxText.encode(passphrase),'PBKDF2',false,['deriveKey']);
 const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:250000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 return {key,salt:dbxBase64(salt)}
}
function dbxDecode(value,length){
 if(typeof value!=='string'||value.length>DBX_SAFE_MAX||!/^[A-Za-z0-9+/]*={0,2}$/.test(value)||value.length%4)throw Error('صيغة مشفرة غير صالحة.');
 const out=Uint8Array.from(atob(value),c=>c.charCodeAt(0));
 if(length!==undefined&&out.length!==length)throw Error('صيغة مشفرة غير صالحة.');
 return out
}
function dbxValidateEnvelope(envelope){
 if(envelope?.format!=='ATHAT-DOCS-ENCRYPTED-BACKUP'||envelope.version!==1||envelope.algorithm!=='AES-256-GCM'||envelope.kdf!=='PBKDF2-SHA256'||envelope.iterations!==250000)throw Error('صيغة النسخة المشفرة غير مدعومة.');
 dbxDecode(envelope.salt,16);dbxDecode(envelope.iv,12);
 if(typeof envelope.ciphertext!=='string'||envelope.ciphertext.length<24||envelope.ciphertext.length>DBX_SAFE_MAX)throw Error('حجم النسخة المشفرة غير صالح.');
 return envelope
}
async function dbxOpenBackup(envelope,vault,owner){
 dbxValidateEnvelope(envelope);if(vault.salt!==envelope.salt)throw Error('عبارة الاستعادة مطلوبة لهذه النسخة.');
 let backup;
 try{const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:dbxDecode(envelope.iv,12)},vault.key,dbxDecode(envelope.ciphertext));backup=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain))}catch{throw Error('عبارة الاستعادة غير صحيحة أو النسخة تالفة.')}
 if(backup?.app!=='ATHAT-DOCS-LOCAL-FULL'||backup.accountId!==owner||![1,2,3].includes(backup.version)||!Array.isArray(backup.documents)||!Array.isArray(backup.snapshots)||!Array.isArray(backup.deletions)||backup.documents.length>3000||backup.snapshots.length>6000||backup.deletions.length>3000)throw Error('النسخة غير صالحة لهذا الحساب.');
 return backup
}
function dbxBackupEntry(entry,prefix){
 const name=String(entry?.name||'');
 return entry?.['.tag']==='file'&&name.startsWith(prefix)&&/^[a-f0-9]{32}-[1-7]\.json$/.test(name.slice(prefix.length))&&entry.path_lower==='/'+name&&Number.isSafeInteger(entry.size)&&entry.size>0&&entry.size<=DBX_SAFE_MAX&&/^[a-f0-9]{64}$/.test(entry.content_hash||'')&&/^[a-z0-9]{6,128}$/i.test(entry.rev||'')&&Number.isFinite(Date.parse(entry.server_modified))
}
function dbxRestorePlan(backup,local,owner,allowed=()=>true){
 if(backup.accountId!==owner)throw Error('النسخة تخص حسابًا مختلفًا.');
 const validId=id=>typeof id==='string'&&id.length>0&&id.length<=250;
 const ids=rows=>new Set(rows.filter(x=>validId(x?.id)).map(x=>x.id));
 const current=ids(local.documents),existingSnapshots=ids(local.snapshots),blocked=ids([...local.deletions,...backup.deletions]);
 for(const row of [...local.snapshots,...backup.snapshots])if(row?.kind==='work-table-local-trash'&&typeof row.id==='string'&&row.id.startsWith('work-table-trash-local:'))blocked.add(row.id.slice('work-table-trash-local:'.length));
 const documents=[],snapshots=[];
 for(const row of backup.documents){
  if(!validId(row?.id)||current.has(row.id)||blocked.has(row.id)||typeof row.title!=='string'||row.owner&&row.owner!==owner||!allowed('documents',row,owner))continue;
  current.add(row.id);documents.push(row)
 }
 // Recover only known local snapshots. Never inject stale API mirrors, deletion events, trash records, or unrelated configurations.
 const kinds=new Set(['local-followup','local-measure-aggregate','local-workday-schedule','local-work-table-columns','local-work-table-metadata']);
 for(const row of backup.snapshots){
  if(!validId(row?.id)||existingSnapshots.has(row.id)||!kinds.has(row.kind)||row.owner&&row.owner!==owner||!allowed('cloudSnapshots',row,owner))continue;
  existingSnapshots.add(row.id);snapshots.push(row)
 }
 return {documents,snapshots,skipped:backup.documents.length+backup.snapshots.length-documents.length-snapshots.length}
}
async function dbxRestoreLocal(backup,session,guard,allowed){
 if(!guard())throw Error('تغيرت جلسة الحساب.');
 const connection=session.connection,owner=session.accountId;
 return new Promise((resolve,reject)=>{
  const tx=connection.transaction(['documents','cloudSnapshots','deletions'],'readwrite'),docs=tx.objectStore('documents'),snaps=tx.objectStore('cloudSnapshots'),deletions=tx.objectStore('deletions');
  let result,error;const pending=[docs.getAll(),snaps.getAll(),deletions.getAll()];
  const abort=e=>{error=e;try{tx.abort()}catch{}};
  let complete=0;
  for(const q of pending)q.onsuccess=()=>{
   if(++complete!==pending.length)return;
   try{if(!guard())throw Error('تغيرت جلسة الحساب.');
    const plan=dbxRestorePlan(backup,{documents:pending[0].result,snapshots:pending[1].result,deletions:pending[2].result},owner,allowed);
    for(const row of plan.documents)docs.add(row);
    for(const row of plan.snapshots)snaps.add(row);
    result={added:plan.documents.length+plan.snapshots.length,skipped:plan.skipped}
   }catch(e){abort(e)}
  };
  tx.oncomplete=()=>result?resolve(result):reject(Error('تعذرت الاستعادة.'));
  tx.onerror=tx.onabort=()=>reject(error||tx.error||Error('أوقفت الاستعادة دون استبدال السجلات.'));
 })
}
async function dbxReadVerified(response,entry,guard=()=>true){
 const reader=response.body?.getReader();if(!reader)throw Error('تعذر قراءة النسخة.');
 if(!Number.isSafeInteger(entry.size)||entry.size<1||entry.size>DBX_SAFE_MAX){await reader.cancel().catch(()=>{});throw Error('حجم النسخة غير صالح.')}
 const bytes=new Uint8Array(entry.size);let pos=0;
 try{for(;;){if(!guard())throw Error('تغيرت جلسة الحساب.');const chunk=await reader.read();if(chunk.done)break;if(chunk.value.length>bytes.length-pos)throw Error('النسخة تجاوزت الحجم المسجل.');bytes.set(chunk.value,pos);pos+=chunk.value.length}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 if(!guard()||pos!==entry.size||await dbxContentHash(bytes)!==entry.content_hash||!guard())throw Error('النسخة لم تطابق بيانات التحقق.');
 const envelope=dbxValidateEnvelope(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
 return {bytes,envelope}
}
async function dbxEnvelope(snapshot,vault){
 const plain=dbxText.encode(JSON.stringify(snapshot));if(plain.length>DBX_SAFE_MAX*0.72)throw Error('حجم النسخة أكبر من حد المرحلة التجريبية؛ احتفظ بنسخة يدوية.');
 const iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},vault.key,plain);
 return dbxText.encode(JSON.stringify({format:'ATHAT-DOCS-ENCRYPTED-BACKUP',version:1,algorithm:'AES-256-GCM',kdf:'PBKDF2-SHA256',iterations:250000,salt:vault.salt,iv:dbxBase64(iv),ciphertext:dbxBase64(cipher)}))
}
function dbxWeekday(now=new Date()){
 const weekday=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Riyadh',weekday:'short'}).format(now);
 return ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(weekday)+1
}
function dbxDay(now=new Date()){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Riyadh',year:'numeric',month:'2-digit',day:'2-digit'}).format(now)}
async function dbxPrefix(owner){return 'docs-'+(await dbxHash(dbxText.encode(owner))).slice(0,32)+'-'}
function dbxUploadArgs(path,rev){return {path,mode:rev?{'.tag':'update',update:rev}:'add',autorename:false,strict_conflict:true,mute:true}}
async function dbxLocal(mode,owner,value){
 // Credentials are not kept here. Device-bound non-exportable backup encryption keys and revision bookkeeping only.
 const database=await new Promise((resolve,reject)=>{const req=indexedDB.open('docs-dropbox-device-v1',1);req.onupgradeneeded=()=>req.result.createObjectStore('vaults',{keyPath:'owner'});req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
 try{return await new Promise((resolve,reject)=>{const tx=database.transaction('vaults',mode==='get'?'readonly':'readwrite'),store=tx.objectStore('vaults');let result;const req=mode==='get'?store.get(owner):mode==='delete'?store.delete(owner):store.put(value);req.onsuccess=()=>{result=req.result};tx.oncomplete=()=>resolve(result);tx.onabort=tx.onerror=()=>reject(tx.error||Error('Local storage unavailable'))})}finally{database.close()}
}
function docsMountDropboxBackup({root,getSession,collect,restoreMissing,onLinked=()=>{},onCloudAvailable=()=>{}}){
 const card=document.createElement('article');card.className='ds-card';card.id='docsDropboxBackupCard';card.hidden=true;
 card.innerHTML='<h3>سحابتي الشخصية · Dropbox</h3><p>نسخ مشفّرة للبيانات المتاحة على هذا الجهاز. لا تُرسل عبارة الاستعادة إلى الخادم. لا ترفع بيانات طلاب دون تصريح الجهة المختصة. يعمل النسخ عند فتح الموقع واتصال الإنترنت؛ لا يستبدل المزامنة المباشرة ويسترجع أحدث نسخة متاحة بعد فك التشفير على الجهاز الجديد.</p><p role="status" id="docsDropboxStatus">جارٍ التحقق…</p><div class="ds-quick"><button type="button" class="btn" id="docsDropboxConnect">ربط حساب Dropbox</button><button type="button" class="btn" id="docsDropboxEnable">إعداد هذا الجهاز</button><button type="button" class="btn" id="docsDropboxRecover">استرجاع أحدث نسخة</button><button type="button" class="btn" id="docsDropboxBackupNow">نسخ الآن</button><button type="button" class="btn" id="docsDropboxPilotTest" hidden>اختبار بملف وهمي</button><button type="button" class="btn" id="docsDropboxList">استعراض النسخ</button><button type="button" class="btn" id="docsDropboxDisconnect">فصل Dropbox</button></div><div id="docsDropboxRestore" hidden><label for="docsDropboxFiles">اختر نسخة مشفرة لتنزيلها</label><select id="docsDropboxFiles"></select><button type="button" class="btn" id="docsDropboxDownload">تنزيل النسخة</button><p>بعد تنزيل النسخة، استخدم «عندي نسخة قديمة» لمراجعتها وفك تشفيرها قبل الاستعادة.</p></div>';
 root.append(card);
 const el=id=>card.querySelector('#docsDropbox'+id),status=el('Status');
 let generation=0,owner='',connection=null,linkId='',vault=null,busy=false,timer=null,requestController=null,lastFileList=[],remoteChecked=false,remoteLatest=null,remoteVerified=null,nextAttempt=0,failures=0,connected=false,pilot=false,pendingOAuth=null,callbackError=null;
 // The bridge fragment is never sent to the server or persisted. Consume it immediately.
 if(location.hash.startsWith('#docs-dropbox-oauth=')){
  try{const params=new URLSearchParams(decodeURIComponent(location.hash.slice('#docs-dropbox-oauth='.length)));pendingOAuth={state:params.get('state')||'',code:params.get('code')||'',cancelled:params.get('cancelled')==='1'}}catch{}
  history.replaceState(history.state,'',location.pathname+location.search);
 }
 const locked=()=>document.documentElement.hasAttribute('data-docs-screen-locked');
 function guard(epoch= generation){const s=getSession();return epoch===generation&&owner&&s.accountId===owner&&s.connection===connection&&s.ready&&!locked()}
 function check(epoch){if(!guard(epoch))throw Error('تغيرت جلسة الحساب أو أُقفل الجهاز.')}
 function ui(text){status.textContent=text;el('Connect').hidden=connected;el('Enable').hidden=pilot||!connected||!remoteChecked||(!vault&&!!remoteLatest)||(!!vault&&optedIn(owner));el('Recover').hidden=pilot||!connected||!remoteChecked||!remoteLatest;el('BackupNow').hidden=pilot||!connected||!vault||!optedIn(owner);el('List').hidden=pilot||!connected;el('PilotTest').hidden=!pilot||!connected;el('Disconnect').hidden=!connected;if(pilot)el('Restore').hidden=true;for(const id of ['Connect','Enable','Recover','BackupNow','PilotTest','List','Disconnect','Download'])el(id).disabled=busy}
 function invalidate(){generation++;requestController?.abort();requestController=null;clearTimeout(timer);timer=null;owner='';connection=null;linkId='';vault=null;busy=false;connected=false;pilot=false;nextAttempt=0;failures=0;lastFileList=[];remoteChecked=false;remoteLatest=null;remoteVerified=null;el('Restore').hidden=true;el('Files').replaceChildren();card.hidden=true}
 async function server(action,epoch,payload={}){
  check(epoch);const response=await fetch('/api/dropbox/'+action,{method:'POST',credentials:'same-origin',cache:'no-store',signal:requestController?.signal,headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
  check(epoch);const data=await response.json().catch(()=>({}));if(!response.ok||!data.ok){const error=new Error(String(data.code||'').startsWith('TRIAL_')?'تعذر اختبار الرفع أو التحقق من الملف مع Dropbox. حاول مرة أخرى.':data.code||'DROPBOX_UNAVAILABLE');error.code=data.code;throw error}return data
 }
 async function access(epoch){
  const data=await server('token',epoch);
  if(data.linkId!==linkId||typeof data.accessToken!=='string'||!data.accessToken)throw Error('تغير ربط Dropbox؛ أعد فتح الموقع.');
  return data.accessToken
 }
 async function dbxFetch(path,token,epoch,body,arg){
  check(epoch);const content=path==='upload'||path==='download';
  const headers={authorization:'Bearer '+token};
  if(content){headers['Dropbox-API-Arg']=JSON.stringify(arg);if(path==='upload')headers['content-type']='application/octet-stream'}
  else headers['content-type']='application/json';
  const r=await fetch((content?'https://content.dropboxapi.com':'https://api.dropboxapi.com')+'/2/files/'+path,{method:'POST',headers,body:content?body:JSON.stringify(body),signal:requestController?.signal,credentials:'omit',cache:'no-store',redirect:'error'});
  check(epoch);
  if(!r.ok){const err=new Error(r.status===429?'Dropbox يطلب الانتظار قبل المحاولة التالية.':r.status===409?'تعارض أو نسخة غير متاحة في Dropbox؛ لن نستبدلها بالقوة.':r.status===507?'لا توجد مساحة كافية.':'تعذر الوصول إلى Dropbox.');err.http=r.status;err.retry=Math.max(0,Number(r.headers.get('Retry-After'))||0);throw err}
  return r
 }
 async function listBackups(epoch){
  if(pilot)throw Error('قائمة النسخ غير متاحة في وضع الاختبار.');
  remoteChecked=false;const prefix=await dbxPrefix(owner),token=await access(epoch),matches=[];
  let data=await (await dbxFetch('list_folder',token,epoch,{path:'',recursive:false,limit:1000})).json();
  for(let page=0;page<10;page++){
   check(epoch);if(!Array.isArray(data.entries))throw Error('تعذر التحقق من قائمة النسخ.');
   for(const entry of data.entries){if(dbxBackupEntry(entry,prefix))matches.push(entry);else if(entry?.['.tag']==='file'&&String(entry.name||'').startsWith(prefix)&&/^[a-f0-9]{32}-[1-7]\.json$/.test(String(entry.name).slice(prefix.length)))throw Error('وجدت نسخة لهذا الحساب لكن تعذر التحقق من معلوماتها. لن يبدأ النسخ قبل مراجعتها.');}
   if(!data.has_more)break;if(page===9||typeof data.cursor!=='string'||!data.cursor)throw Error('تعذر استكمال قائمة النسخ؛ لم يبدأ النسخ.');
   data=await (await dbxFetch('list_folder/continue',token,epoch,{cursor:data.cursor})).json()
  }
  check(epoch);lastFileList=matches.sort((a,b)=>Date.parse(b.server_modified)-Date.parse(a.server_modified)||a.rev.localeCompare(b.rev));
  remoteChecked=true;remoteLatest=lastFileList[0]||null;if(remoteVerified&&(remoteVerified.rev!==remoteLatest?.rev||remoteVerified.hash!==remoteLatest?.content_hash))remoteVerified=null;return lastFileList
 }
 async function downloadVerified(entry,epoch){
  const prefix=await dbxPrefix(owner);check(epoch);if(!dbxBackupEntry(entry,prefix))throw Error('تعذر التحقق من هوية النسخة.');
  const token=await access(epoch),response=await dbxFetch('download',token,epoch,undefined,{path:'rev:'+entry.rev});
  return dbxReadVerified(response,entry,()=>!!guard(epoch))
 }
 function freshRecord(cryptoVault){return {owner,linkId,device:dbxHex(crypto.getRandomValues(new Uint8Array(16))),...cryptoVault,revisions:{},lastSuccess:0,lastDigest:'',lastDay:''}}
  const optInKey=id=>'docs-dropbox-device-enabled-v1:'+id;
 function optedIn(id){try{return localStorage.getItem(optInKey(id))==='1'}catch{return false}}
 function setOptIn(id,value){try{if(value)localStorage.setItem(optInKey(id),'1');else localStorage.removeItem(optInKey(id));}catch{}}
 function storageOpen(){return !root.hidden&&root.getClientRects().length>0}
 function schedule(ms=15000){clearTimeout(timer);if(!pilot&&connected&&vault&&optedIn(owner))timer=setTimeout(()=>runBackup(false),ms)}
 function callbackMessage(code){const messages={STATE:'انتهت صلاحية طلب الربط أو تغيرت الجلسة. أعد الربط.',CANCELLED:'أُلغي طلب ربط Dropbox.',DROPBOX_NETWORK:'تعذر اتصال الخادم بخدمة Dropbox.',DROPBOX_INVALID_GRANT:'رفض Dropbox رمز التفويض؛ أعد الربط.',DROPBOX_INVALID_CLIENT:'رفض Dropbox تعريف التطبيق؛ يلزم فحص إعدادات المطوّر.',DROPBOX_INVALID_REQUEST:'رفض Dropbox صيغة طلب التفويض.',DROPBOX_INVALID_SCOPE:'رفض Dropbox نطاق التفويض المطلوب.',DROPBOX_TOKEN_REJECTED:'رفض Dropbox طلب إصدار رمز الربط.',DROPBOX_TOKEN_RESPONSE:'لم يُرجع Dropbox استجابة رمز صالحة.',DROPBOX_REFRESH_MISSING:'لم يُرجع Dropbox رمز التجديد اللازم للنسخ المستمر.',DROPBOX_ACCOUNT_MISSING:'لم يُرجع Dropbox معرّف الحساب.',DROPBOX_SCOPE_MISSING:'لم يمنح Dropbox جميع الصلاحيات المطلوبة.',DROPBOX_STATE_KEY:'تعذر قراءة طلب الربط المحمي على الخادم.',ALREADY_CONNECTED:'يوجد ارتباط سابق؛ راجع الإعدادات.'};return (Object.hasOwn(messages,code)?messages[code]:'تعذر إكمال ربط Dropbox على الخادم.')+' ('+(Object.hasOwn(messages,code)?code:'UNAVAILABLE')+')'}
 function describe(){if(!connected&&callbackError?.owner===owner)return callbackError.text;if(pilot)return connected?'وضع الاختبار: مرتبط. اختبر بملف وهمي فقط؛ بياناتك الحقيقية لن تُقرأ أو تُرفع.':'وضع الاختبار الخاص بالمدير؛ اربط Dropbox لتجربة ملف وهمي فقط.';if(!connected)return 'غير مربوط';if(!vault)return !remoteChecked?'مرتبط؛ جارٍ التحقق من وجود نسخة سحابية.':remoteLatest?'تم العثور على نسخة سحابية؛ استرجع أحدث نسخة بعبارة الاستعادة قبل تفعيل النسخ لهذا الجهاز.':'مرتبط؛ لا توجد نسخة سحابية. اضبط التشفير لهذا الجهاز.';return vault.lastSuccess?'آخر نسخة مؤكدة على هذا الجهاز: '+new Date(vault.lastSuccess).toLocaleString('ar-SA'):'مرتبط؛ بانتظار أول نسخة مشفرة.'}
 async function enter(){
  const s=getSession();if(!s.ready||!s.accountId||locked()||!navigator.onLine||busy||(!pendingOAuth&&!storageOpen()&&!optedIn(s.accountId)&&s.cloudDiscovery!==true))return;
  invalidate();owner=s.accountId;connection=s.connection;const epoch=generation;busy=true;requestController=new AbortController();
  let message='',returnedFromDropbox=false;
  try{
   let data=await server('status',epoch);check(epoch);
   pilot=data.pilot===true;
   if(pendingOAuth){returnedFromDropbox=true;const input=pendingOAuth;pendingOAuth=null;if(!data.connected){try{data=await server('complete',epoch,input)}catch(error){check(epoch);message=callbackMessage(error.code);callbackError={owner,text:message};card.hidden=false;return;}}}
   check(epoch);pilot=data.pilot===true;connected=data.connected;linkId=data.linkId||'';card.hidden=false;if(connected)callbackError=null;ui(describe());
   if(connected&&!pilot){const saved=await dbxLocal('get',owner);check(epoch);if(saved?.linkId===linkId&&saved.key&&saved.salt&&saved.device)vault=saved;else if(saved)await dbxLocal('delete',owner);
    await listBackups(epoch);
    if(!vault&&remoteLatest){const entry=remoteLatest;const {envelope}=await downloadVerified(entry,epoch);check(epoch);remoteVerified={rev:entry.rev,hash:entry.content_hash,envelope};onCloudAvailable();}

   }
  }catch(error){if(guard(epoch)&&error.code!=='DISABLED'){card.hidden=false;message='تعذر التحقق من ربط Dropbox. حاول إعادة فتح الموقع.';} }
  finally{if(epoch===generation){busy=false;requestController=null;if(!card.hidden){ui(message||describe());if(returnedFromDropbox)onLinked();}schedule(1000)}}
 }
 async function action(fn){
  if(busy||!guard()||!navigator.onLine)return;
  const epoch=generation;busy=true;requestController=new AbortController();ui('جارٍ التنفيذ…');
  try{await fn(epoch)}
  catch(error){if(guard(epoch)){if(error.code==='REAUTH_REQUIRED'||error.code==='NOT_CONNECTED'){connected=false;linkId='';vault=null;el('Restore').hidden=true;ui('انتهى تفويض Dropbox؛ أعد الربط.')}else ui(error.message||'تعذرت العملية.');}}
  finally{if(epoch===generation){busy=false;requestController=null;for(const id of ['Connect','Enable','Recover','BackupNow','PilotTest','List','Disconnect','Download'])el(id).disabled=false;schedule(300000)}}
 }
 el('Connect').onclick=()=>{if(!confirm('سيُربط مجلد خاص بحساب Dropbox الذي تختاره. لن يرفع الموقع أي نسخة قبل موافقتك على التشفير. هل تريد المتابعة؟'))return;action(async epoch=>{callbackError=null;const result=await server('connect',epoch);check(epoch);const dest=new URL(result.url);if(dest.origin!=='https://www.dropbox.com'||dest.pathname!=='/oauth2/authorize')throw Error('رابط التفويض غير صالح.');location.assign(dest.href)})};
 el('Enable').onclick=()=>action(async epoch=>{
  if(pilot)throw Error('الاختبار لا يقرأ أو يرفع البيانات الحقيقية.');
  if(vault){if(confirm('إذا سمحت الجهة المختصة بتخزين هذه البيانات، هل تريد تفعيل النسخ التلقائي المشفر لهذا الجهاز؟')){setOptIn(owner,true);ui(describe());setTimeout(()=>runBackup(true),0)}else ui(describe());return;}
  await listBackups(epoch);if(remoteLatest){ui(describe());return}
  if(!confirm('فعّل فقط إذا كانت سياسات الجهة تسمح بتخزين هذه البيانات لدى Dropbox. ستُحتفظ بنسخ مشفرة محلية البيانات، حتى سبع نسخ لكل جهاز. فقد عبارة الاستعادة يمنع فك التشفير. هل توافق؟')){ui(describe());return}
  const pass=prompt('اختر عبارة استعادة مستقلة، 16 حرفًا على الأقل. احتفظ بها في مكان آمن.');
  if(!pass){ui(describe());return}
  if(pass!==prompt('أعد إدخال عبارة الاستعادة للتأكد.'))throw Error('عبارتا الاستعادة غير متطابقتين.');
  const cryptoVault=await dbxVault(pass);check(epoch);
  const record=freshRecord(cryptoVault);
  await dbxLocal('put',owner,record);check(epoch);vault=record;setOptIn(owner,true);ui(describe());setTimeout(()=>runBackup(true),0)
 });
 el('Recover').onclick=()=>action(async epoch=>{
  if(pilot||!connected||typeof restoreMissing!=='function')throw Error('الاستعادة غير متاحة في هذا الوضع.');
  await listBackups(epoch);const entry=remoteLatest;if(!entry){ui(describe());return;}
  const envelope=remoteVerified?.rev===entry.rev&&remoteVerified.hash===entry.content_hash?remoteVerified.envelope:(await downloadVerified(entry,epoch)).envelope;check(epoch);
  let cryptoVault=vault?.salt===envelope.salt&&vault.key?.usages?.includes('decrypt')?vault:null;
  if(!cryptoVault){let pass=prompt('أدخل عبارة الاستعادة التي استخدمتها للنسخة على الجهاز السابق. لن تُرسل إلى الخادم.');if(!pass){ui(describe());return;}cryptoVault=await dbxVault(pass,envelope.salt);pass=null;}
  check(epoch);const backup=await dbxOpenBackup(envelope,cryptoVault,owner);check(epoch);
  if(!confirm('تم التحقق من أحدث نسخة مشفرة لهذا الحساب ('+new Date(entry.server_modified).toLocaleString('ar-SA')+'). تحتوي '+backup.documents.length+' مستندًا و'+backup.snapshots.length+' لقطة. ستُستعاد المستندات والإعدادات المحلية المدعومة الناقصة فقط؛ لن تُحذف أو تُستبدل السجلات القائمة أو تُستعاد بيانات خادم قديمة. المرفقات المنفصلة والحالات المشفرة تُراجع من النسخة اليدوية. هل تريد المتابعة؟')){ui('تم فحص النسخة دون تغيير بياناتك.');return;}
  const session={accountId:owner,connection};const result=await restoreMissing(backup,session,()=>!!guard(epoch));check(epoch);
  // Never replace an existing device key or revision bookkeeping. New devices inherit the verified key.
  if(!vault){const record=freshRecord(cryptoVault);await dbxLocal('put',owner,record);check(epoch);vault=record;}
  if(!optedIn(owner)&&confirm('هل تسمح بتفعيل النسخ التلقائي المشفر لهذا الجهاز إلى Dropbox؟ فعّله فقط إذا كانت سياسات الجهة تسمح بتخزين البيانات فيه.'))setOptIn(owner,true);
  ui('تم الاسترجاع الآمن: '+result.added+' عنصرًا ناقصًا، وتجاوز '+result.skipped+' عنصرًا قائمًا أو محذوفًا أو غير مدعوم. '+(optedIn(owner)?'النسخ التلقائي مفعّل على هذا الجهاز.':'النسخ التلقائي غير مفعّل.'));
 });
 async function runBackup(force){
  if(pilot)return;
  if(!vault||!optedIn(owner)||!connected||!guard()||document.visibilityState!=='visible'||!navigator.onLine){schedule(60000);return}
  if(busy||(!force&&Date.now()<nextAttempt)){schedule(60000);return}
  await action(async epoch=>{
   try{
    const ownerAtStart=owner,local=await dbxLocal('get',owner);check(epoch);
    if(!local||local.linkId!==linkId||local.device!==vault.device)throw Error('تغير إعداد التشفير على هذا الجهاز. أعد فتح الموقع.');
    const currentVault=local;vault=local;
    const snapshot=await collect({accountId:owner,connection},()=>!!guard(epoch));
    check(epoch);if(snapshot.accountId!==ownerAtStart||snapshot.app!=='ATHAT-DOCS-LOCAL-FULL')throw Error('تغير حساب النسخة.');
    const {createdAt,...content}=snapshot;
    const contentBytes=dbxText.encode(JSON.stringify(content));if(contentBytes.length>DBX_SAFE_MAX*0.72)throw Error('حجم النسخة أكبر من الحد الآمن.');
    const digest=await dbxHash(contentBytes),day=dbxDay(),slot=dbxWeekday();
    if(!force&&currentVault.lastDigest===digest&&currentVault.lastDay===day){ui(describe());return}
    const bytes=await dbxEnvelope(snapshot,currentVault),hash=await dbxContentHash(bytes);check(epoch);
    if(bytes.length>DBX_SAFE_MAX)throw Error('النسخة أكبر من الحد الآمن.');
    const prefix=await dbxPrefix(ownerAtStart),path='/'+prefix+currentVault.device+'-'+slot+'.json',token=await access(epoch);
    const response=await dbxFetch('upload',token,epoch,bytes,dbxUploadArgs(path,currentVault.revisions[slot]));
    const result=await response.json();check(epoch);
    if(result.content_hash!==hash||typeof result.rev!=='string'||result.path_lower!==path)throw Error('تعذر التحقق من سلامة النسخة؛ لم تُسجل كنسخة ناجحة.');
    const next={...currentVault,revisions:{...currentVault.revisions,[slot]:result.rev},lastSuccess:Date.now(),lastDigest:digest,lastDay:day};
    await dbxLocal('put',ownerAtStart,next);check(epoch);vault=next;failures=0;nextAttempt=0;ui(describe())
   }catch(error){failures++;nextAttempt=Date.now()+Math.max(Math.min(3600000,60000*2**Math.min(failures,6)),(error.retry||0)*1000);throw error}
  })
 }
 el('BackupNow').onclick=()=>runBackup(true);
 el('PilotTest').onclick=()=>{if(!pilot||!confirm('رفع ملف اختبار صغير يحتوي على بيانات وهمية فقط إلى Dropbox ثم تنزيله والتحقق منه؟'))return;
  action(async epoch=>{
   if(!pilot)throw Error('وضع الاختبار غير مفعل.');
   const result=await server('trial',epoch);check(epoch);
   if(result.verified!==true)throw Error('لم يكتمل اختبار الملف المشفر.');
   ui('نجح اختبار الرفع والتنزيل والتحقق من الملف المشفر. بقي ملف الاختبار الصغير في مجلد التطبيق؛ لم تُرفع بياناتك الحقيقية.');
  })
 };
 el('List').onclick=()=>action(async epoch=>{
  const matches=await listBackups(epoch),select=el('Files');select.replaceChildren();
  matches.forEach((entry,i)=>select.append(new Option(new Date(entry.server_modified).toLocaleString('ar-SA')+' · '+Math.ceil(entry.size/1024)+' KB',String(i))));
  el('Restore').hidden=!matches.length;ui(matches.length?'اختر نسخة لتنزيلها ومراجعتها محليًا.':'لا توجد نسخ متاحة لهذا الحساب.')
 });
 el('Download').onclick=()=>action(async epoch=>{
  if(pilot)throw Error('استعادة البيانات غير متاحة في وضع الاختبار.');
  const entry=lastFileList[Number(el('Files').value)];if(!entry)throw Error('اختر نسخة.');
  const {bytes}=await downloadVerified(entry,epoch);check(epoch);
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='athat-dropbox-backup.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);ui('طُلب تنزيل النسخة. افتح «عندي نسخة قديمة» لمراجعة المحتوى قبل الاستعادة.')
 });
 el('Disconnect').onclick=()=>{if(!confirm('إلغاء تفويض Dropbox لهذا الحساب؟ لن تُحذف الملفات السحابية أو السجلات المحلية.'))return;action(async epoch=>{await server('disconnect',epoch);check(epoch);await dbxLocal('delete',owner);check(epoch);setOptIn(owner,false);connected=false;vault=null;linkId='';lastFileList=[];remoteLatest=null;remoteChecked=false;remoteVerified=null;el('Restore').hidden=true;ui('تم فصل الحساب؛ النسخ السابقة لم تُحذف.')})};
 document.addEventListener('athat-docs-dropbox-settings',()=>{if(!connected||(!pilot&&!vault&&!remoteChecked))void enter()});
 document.addEventListener('athat-docs-login',()=>setTimeout(enter,500));
 document.addEventListener('athat-docs-logout',()=>{pendingOAuth=null;callbackError=null;invalidate()});
 window.addEventListener('online',()=>{if(owner&&connected)schedule(1000);else void enter()});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){if(owner&&connected)schedule(1000);else void enter()}});
 window.addEventListener('docs:local-status',e=>{if(e.detail?.state==='green'&&!busy&&connected&&vault)schedule(15000)});
 
 setTimeout(enter,1500);
}
