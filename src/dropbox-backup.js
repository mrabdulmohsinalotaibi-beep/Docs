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
async function dbxVault(passphrase){
 if(typeof passphrase!=='string'||passphrase.length<16||passphrase.length>512)throw Error('استخدم عبارة استعادة مستقلة من 16 حرفًا على الأقل.');
 const salt=crypto.getRandomValues(new Uint8Array(16)),base=await crypto.subtle.importKey('raw',dbxText.encode(passphrase),'PBKDF2',false,['deriveKey']);
 const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:250000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt']);
 return {key,salt:dbxBase64(salt)}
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
function docsMountDropboxBackup({root,getSession,collect,onLinked=()=>{}}){
 const card=document.createElement('article');card.className='ds-card';card.id='docsDropboxBackupCard';card.hidden=true;
 card.innerHTML='<h3>سحابتي الشخصية · Dropbox</h3><p>نسخ مشفّرة للبيانات المتاحة على هذا الجهاز. لا تُرسل عبارة الاستعادة إلى الخادم. لا ترفع بيانات طلاب دون تصريح الجهة المختصة. يعمل النسخ عند فتح الموقع واتصال الإنترنت؛ لا يستبدل المزامنة المباشرة ولا يستعيد السجلات تلقائيًا.</p><p role="status" id="docsDropboxStatus">جارٍ التحقق…</p><div class="ds-quick"><button type="button" class="btn" id="docsDropboxConnect">ربط حساب Dropbox</button><button type="button" class="btn" id="docsDropboxEnable">تفعيل النسخ التلقائي لهذا الجهاز</button><button type="button" class="btn" id="docsDropboxBackupNow">نسخ الآن</button><button type="button" class="btn" id="docsDropboxPilotTest" hidden>اختبار بملف وهمي</button><button type="button" class="btn" id="docsDropboxList">استعراض النسخ</button><button type="button" class="btn" id="docsDropboxDisconnect">فصل Dropbox</button></div><div id="docsDropboxRestore" hidden><label for="docsDropboxFiles">اختر نسخة مشفرة لتنزيلها</label><select id="docsDropboxFiles"></select><button type="button" class="btn" id="docsDropboxDownload">تنزيل النسخة</button><p>بعد تنزيل النسخة، استخدم «عندي نسخة قديمة» لمراجعتها وفك تشفيرها قبل الاستعادة.</p></div>';
 root.append(card);
 const el=id=>card.querySelector('#docsDropbox'+id),status=el('Status');
 let generation=0,owner='',connection=null,linkId='',vault=null,busy=false,timer=null,requestController=null,lastFileList=[],nextAttempt=0,failures=0,connected=false,pilot=false,pendingOAuth=null,callbackError=null;
 // The bridge fragment is never sent to the server or persisted. Consume it immediately.
 if(location.hash.startsWith('#docs-dropbox-oauth=')){
  try{const params=new URLSearchParams(decodeURIComponent(location.hash.slice('#docs-dropbox-oauth='.length)));pendingOAuth={state:params.get('state')||'',code:params.get('code')||'',cancelled:params.get('cancelled')==='1'}}catch{}
  history.replaceState(history.state,'',location.pathname+location.search);
 }
 const locked=()=>document.documentElement.hasAttribute('data-docs-screen-locked');
 function guard(epoch= generation){const s=getSession();return epoch===generation&&owner&&s.accountId===owner&&s.connection===connection&&s.ready&&!locked()}
 function check(epoch){if(!guard(epoch))throw Error('تغيرت جلسة الحساب أو أُقفل الجهاز.')}
 function ui(text){status.textContent=text;el('Connect').hidden=connected;el('Enable').hidden=pilot||!connected||!!vault;el('BackupNow').hidden=pilot||!connected||!vault;el('List').hidden=pilot||!connected;el('PilotTest').hidden=!pilot||!connected;el('Disconnect').hidden=!connected;if(pilot)el('Restore').hidden=true;for(const id of ['Connect','Enable','BackupNow','PilotTest','List','Disconnect','Download'])el(id).disabled=busy}
 function invalidate(){generation++;requestController?.abort();requestController=null;clearTimeout(timer);timer=null;owner='';connection=null;linkId='';vault=null;busy=false;connected=false;pilot=false;nextAttempt=0;failures=0;lastFileList=[];el('Restore').hidden=true;el('Files').replaceChildren();card.hidden=true}
 async function server(action,epoch,payload={}){
  check(epoch);const response=await fetch('/api/dropbox/'+action,{method:'POST',credentials:'same-origin',cache:'no-store',signal:requestController?.signal,headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
  check(epoch);const data=await response.json().catch(()=>({}));if(!response.ok||!data.ok){const error=new Error(data.code==='TRIAL_FAILED'?'تعذر اختبار الرفع أو التحقق من الملف مع Dropbox. حاول مرة أخرى.':data.code||'DROPBOX_UNAVAILABLE');error.code=data.code;throw error}return data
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
 const optInKey=id=>'docs-dropbox-device-enabled-v1:'+id;
 function optedIn(id){try{return localStorage.getItem(optInKey(id))==='1'}catch{return false}}
 function setOptIn(id,value){try{if(value)localStorage.setItem(optInKey(id),'1');else localStorage.removeItem(optInKey(id));}catch{}}
 function storageOpen(){return !root.hidden&&root.getClientRects().length>0}
 function schedule(ms=15000){clearTimeout(timer);if(!pilot&&connected&&vault)timer=setTimeout(()=>runBackup(false),ms)}
 function callbackMessage(code){const messages={STATE:'انتهت صلاحية طلب الربط أو تغيرت الجلسة. أعد الربط.',CANCELLED:'أُلغي طلب ربط Dropbox.',DROPBOX_NETWORK:'تعذر اتصال الخادم بخدمة Dropbox.',DROPBOX_INVALID_GRANT:'رفض Dropbox رمز التفويض؛ أعد الربط.',DROPBOX_INVALID_CLIENT:'رفض Dropbox تعريف التطبيق؛ يلزم فحص إعدادات المطوّر.',DROPBOX_INVALID_REQUEST:'رفض Dropbox صيغة طلب التفويض.',DROPBOX_INVALID_SCOPE:'رفض Dropbox نطاق التفويض المطلوب.',DROPBOX_TOKEN_REJECTED:'رفض Dropbox طلب إصدار رمز الربط.',DROPBOX_TOKEN_RESPONSE:'لم يُرجع Dropbox استجابة رمز صالحة.',DROPBOX_REFRESH_MISSING:'لم يُرجع Dropbox رمز التجديد اللازم للنسخ المستمر.',DROPBOX_ACCOUNT_MISSING:'لم يُرجع Dropbox معرّف الحساب.',DROPBOX_SCOPE_MISSING:'لم يمنح Dropbox جميع الصلاحيات المطلوبة.',DROPBOX_STATE_KEY:'تعذر قراءة طلب الربط المحمي على الخادم.',ALREADY_CONNECTED:'يوجد ارتباط سابق؛ راجع الإعدادات.'};return (Object.hasOwn(messages,code)?messages[code]:'تعذر إكمال ربط Dropbox على الخادم.')+' ('+(Object.hasOwn(messages,code)?code:'UNAVAILABLE')+')'}
 function describe(){if(!connected&&callbackError?.owner===owner)return callbackError.text;if(pilot)return connected?'وضع الاختبار: مرتبط. اختبر بملف وهمي فقط؛ بياناتك الحقيقية لن تُقرأ أو تُرفع.':'وضع الاختبار الخاص بالمدير؛ اربط Dropbox لتجربة ملف وهمي فقط.';if(!connected)return 'غير مربوط';if(!vault)return 'مرتبط؛ يلزم تفعيل التشفير على هذا الجهاز أولًا.';return vault.lastSuccess?'آخر نسخة مؤكدة على هذا الجهاز: '+new Date(vault.lastSuccess).toLocaleString('ar-SA'):'مرتبط؛ بانتظار أول نسخة مشفرة.'}
 async function enter(){
  const s=getSession();if(!s.ready||!s.accountId||locked()||!navigator.onLine||busy||(!pendingOAuth&&!storageOpen()&&!optedIn(s.accountId)))return;
  invalidate();owner=s.accountId;connection=s.connection;const epoch=generation;busy=true;requestController=new AbortController();
  let message='',returnedFromDropbox=false;
  try{
   let data=await server('status',epoch);check(epoch);
   pilot=data.pilot===true;
   if(pendingOAuth){returnedFromDropbox=true;const input=pendingOAuth;pendingOAuth=null;if(!data.connected){try{data=await server('complete',epoch,input)}catch(error){check(epoch);message=callbackMessage(error.code);callbackError={owner,text:message};card.hidden=false;return;}}}
   check(epoch);pilot=data.pilot===true;connected=data.connected;linkId=data.linkId||'';card.hidden=false;if(connected)callbackError=null;
   if(connected&&!pilot){const saved=await dbxLocal('get',owner);check(epoch);if(saved?.linkId===linkId&&saved.key&&saved.salt&&saved.device)vault=saved;else if(saved)await dbxLocal('delete',owner);}
  }catch(error){if(guard(epoch)&&error.code!=='DISABLED'){card.hidden=false;message='تعذر التحقق من ربط Dropbox. حاول إعادة فتح الموقع.';} }
  finally{if(epoch===generation){busy=false;requestController=null;if(!card.hidden){ui(message||describe());if(returnedFromDropbox)onLinked();}schedule(1000)}}
 }
 async function action(fn){
  if(busy||!guard()||!navigator.onLine)return;
  const epoch=generation;busy=true;requestController=new AbortController();ui('جارٍ التنفيذ…');
  try{await fn(epoch)}
  catch(error){if(guard(epoch)){if(error.code==='REAUTH_REQUIRED'||error.code==='NOT_CONNECTED'){connected=false;linkId='';vault=null;el('Restore').hidden=true;ui('انتهى تفويض Dropbox؛ أعد الربط.')}else ui(error.message||'تعذرت العملية.');}}
  finally{if(epoch===generation){busy=false;requestController=null;for(const id of ['Connect','Enable','BackupNow','PilotTest','List','Disconnect','Download'])el(id).disabled=false;schedule(300000)}}
 }
 el('Connect').onclick=()=>{if(!confirm('سيُربط مجلد خاص بحساب Dropbox الذي تختاره. لن يرفع الموقع أي نسخة قبل موافقتك على التشفير. هل تريد المتابعة؟'))return;action(async epoch=>{callbackError=null;const result=await server('connect',epoch);check(epoch);const dest=new URL(result.url);if(dest.origin!=='https://www.dropbox.com'||dest.pathname!=='/oauth2/authorize')throw Error('رابط التفويض غير صالح.');location.assign(dest.href)})};
 el('Enable').onclick=()=>action(async epoch=>{
  if(pilot)throw Error('الاختبار لا يقرأ أو يرفع البيانات الحقيقية.');
  if(!confirm('فعّل فقط إذا كانت سياسات الجهة تسمح بتخزين هذه البيانات لدى Dropbox. ستُحتفظ بنسخ مشفرة محلية البيانات، حتى سبع نسخ لكل جهاز. فقد عبارة الاستعادة يمنع فك التشفير. هل توافق؟')){ui(describe());return}
  const pass=prompt('اختر عبارة استعادة مستقلة، 16 حرفًا على الأقل. احتفظ بها في مكان آمن.');
  if(!pass){ui(describe());return}
  if(pass!==prompt('أعد إدخال عبارة الاستعادة للتأكد.'))throw Error('عبارتا الاستعادة غير متطابقتين.');
  const cryptoVault=await dbxVault(pass);check(epoch);
  const record={owner,linkId,device:dbxHex(crypto.getRandomValues(new Uint8Array(16))),...cryptoVault,revisions:{},lastSuccess:0,lastDigest:'',lastDay:''};
  await dbxLocal('put',owner,record);check(epoch);vault=record;setOptIn(owner,true);ui(describe());setTimeout(()=>runBackup(true),0)
 });
 async function runBackup(force){
  if(pilot)return;
  if(!vault||!connected||!guard()||document.visibilityState!=='visible'||!navigator.onLine){schedule(60000);return}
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
 el('List').onclick=()=>action(async epoch=>{if(pilot)throw Error('قائمة النسخ غير متاحة في وضع الاختبار.');
  const prefix=await dbxPrefix(owner),token=await access(epoch),matches=[];let data=await (await dbxFetch('list_folder',token,epoch,{path:'',recursive:false,limit:1000})).json();
  for(let page=0;page<10;page++){
   for(const entry of data.entries||[]){const name=String(entry.name||'');if(entry['.tag']==='file'&&name.startsWith(prefix)&&/^[a-f0-9]{32}-[1-7]\.json$/.test(name.slice(prefix.length))&&entry.path_lower==='/'+name&&entry.size>0&&entry.size<=DBX_SAFE_MAX&&/^[a-f0-9]{64}$/.test(entry.content_hash||''))matches.push(entry)}
   if(!data.has_more)break;if(page===9)throw Error('عدد النسخ كبير؛ راجع الملفات من Dropbox.');
   data=await (await dbxFetch('list_folder/continue',token,epoch,{cursor:data.cursor})).json()
  }
  check(epoch);lastFileList=matches.sort((a,b)=>String(b.server_modified).localeCompare(String(a.server_modified)));
  const select=el('Files');select.replaceChildren();
  lastFileList.forEach((entry,i)=>select.append(new Option(new Date(entry.server_modified).toLocaleString('ar-SA')+' · '+Math.ceil(entry.size/1024)+' KB',String(i))));
  el('Restore').hidden=!matches.length;ui(matches.length?'اختر نسخة لتنزيلها ومراجعتها محليًا.':'لا توجد نسخ متاحة لهذا الحساب.')
 });
 el('Download').onclick=()=>action(async epoch=>{if(pilot)throw Error('استعادة البيانات غير متاحة في وضع الاختبار.');
  const entry=lastFileList[Number(el('Files').value)];if(!entry)throw Error('اختر نسخة.');
  const token=await access(epoch),response=await dbxFetch('download',token,epoch,undefined,{path:'rev:'+entry.rev});
  const bytes=new Uint8Array(await response.arrayBuffer());check(epoch);
  if(bytes.length!==entry.size||await dbxContentHash(bytes)!==entry.content_hash)throw Error('النسخة لم تطابق بيانات التحقق.');
  const envelope=JSON.parse(new TextDecoder().decode(bytes));if(envelope.format!=='ATHAT-DOCS-ENCRYPTED-BACKUP'||envelope.version!==1)throw Error('صيغة غير مدعومة.');
  check(epoch);const url=URL.createObjectURL(new Blob([bytes],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='athat-dropbox-backup.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);ui('طُلب تنزيل النسخة. افتح «عندي نسخة قديمة» لمراجعة المحتوى قبل الاستعادة.')
 });
 el('Disconnect').onclick=()=>{if(!confirm('إلغاء تفويض Dropbox لهذا الحساب؟ لن تُحذف الملفات السحابية أو السجلات المحلية.'))return;action(async epoch=>{await server('disconnect',epoch);check(epoch);await dbxLocal('delete',owner);check(epoch);setOptIn(owner,false);connected=false;vault=null;linkId='';lastFileList=[];el('Restore').hidden=true;ui('تم فصل الحساب؛ النسخ السابقة لم تُحذف.')})};
 document.addEventListener('athat-docs-dropbox-settings',()=>{if(!connected)void enter()});
 document.addEventListener('athat-docs-login',()=>setTimeout(enter,500));
 document.addEventListener('athat-docs-logout',()=>{pendingOAuth=null;callbackError=null;invalidate()});
 window.addEventListener('online',()=>{if(owner&&connected)schedule(1000);else void enter()});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){if(owner&&connected)schedule(1000);else void enter()}});
 window.addEventListener('docs:local-status',e=>{if(e.detail?.state==='green'&&!busy&&connected&&vault)schedule(15000)});
 
 setTimeout(enter,1500);
}
