/* ATHAT Docs: automatic same-account discovery; content travels only through WebRTC. */
(()=>{'use strict';
const STATUS=(state,message)=>window.dispatchEvent(new CustomEvent('docs:peer-status',{detail:{state,message}}));
const PREFIX='athat-docs-unified-v2-', MAX=16*1024*1024, CHUNK=12000;
const DEVICE_KEY='athat-docs-auto-device-v1',devicePattern=/^dev_[a-f0-9]{32}$/,idPattern=/^[a-f0-9]{24}$/;
const rand=(size=12)=>Array.from(crypto.getRandomValues(new Uint8Array(size)),x=>x.toString(16).padStart(2,'0')).join('');
let device='';
try{device=localStorage.getItem(DEVICE_KEY)||'';}catch{}
if(!devicePattern.test(device)){
 device='dev_'+rand(16);
 try{localStorage.setItem(DEVICE_KEY,device)}catch{}
}
let lastPresence=0,userId='',live=false,generation=0,timer=null,polling=false,serverFailures=0,queued=false;
const connected=new Map(),seenMessages=new Map(),retryAfter=new Map();
async function api(action,data={}){
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),10000);
 try{
  const res=await fetch('/api/device-sync',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'content-type':'application/json'},body:JSON.stringify({action,device,...data}),signal:controller.signal});
  const payload=await res.json().catch(()=>({}));
  if(!res.ok||!payload.ok){const err=new Error(payload.code||'SYNC_UNAVAILABLE');err.code=payload.code;throw err;}
  return payload;
 }finally{clearTimeout(timeout)}
}
function isCurrent(s){return live&&s.owner===userId&&s.epoch===generation&&connected.get(s.peer)===s;}
function drop(s){
 if(connected.get(s.peer)===s)connected.delete(s.peer);
 try{s.channel?.close()}catch{}
 try{s.pc.close()}catch{}
}
function clearPeers(){for(const s of connected.values())drop(s);seenMessages.clear();retryAfter.clear();}
function stop(){
 live=false;generation++;clearTimeout(timer);timer=null;queued=false;clearPeers();userId='';serverFailures=0;
}
function dbOpen(owner=userId){
 return new Promise((resolve,reject)=>{
 const req=indexedDB.open(PREFIX+owner,3);
 req.onupgradeneeded=()=>{for(const name of ['documents','deletions','cloudSnapshots'])if(!req.result.objectStoreNames.contains(name))req.result.createObjectStore(name,{keyPath:'id'});};
 req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
 });
}
async function allDocs(owner=userId){
 const db=await dbOpen(owner);
 try{return await new Promise((ok,no)=>{const req=db.transaction('documents','readonly').objectStore('documents').getAll();req.onsuccess=()=>ok(req.result||[]);req.onerror=()=>no(req.error);});}finally{db.close()}
}
async function integrate(list,allow=()=>true){
 if(!Array.isArray(list)||list.length>3000)throw Error('حزمة غير صالحة');
 const owner=userId,db=await dbOpen(owner);
 let added=0,conflicts=0;
 try{
  for(const doc of list){
   if(!allow())throw Error('تغير الحساب أو الاتصال');
   if(!doc||typeof doc!=='object'||typeof doc.id!=='string'||doc.id.length>200||!Array.isArray(doc.photos||[]))continue;
   const hashBuffer=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(doc)));
   const conflictId='sync-'+Array.from(new Uint8Array(hashBuffer).slice(0,16),b=>b.toString(16).padStart(2,'0')).join('');
   await new Promise((ok,no)=>{
    const tx=db.transaction(['documents','deletions','cloudSnapshots'],'readwrite'),store=tx.objectStore('documents');
    const snapshots=tx.objectStore('cloudSnapshots');
    const isTrashed=(entry,id)=>entry?.kind==='work-table-local-trash'&&entry.owner===owner&&entry.record?.id===id;
    const trash=snapshots.get('work-table-trash-local:'+doc.id);
    trash.onsuccess=()=>{
     if(!allow()){tx.abort();return;}
     if(isTrashed(trash.result,doc.id))return;
     const removed=tx.objectStore('deletions').get(doc.id);
     removed.onsuccess=()=>{
      if(removed.result&&String(removed.result.deletedAt||'')>=String(doc.updated||doc.created||''))return;
      const query=store.get(doc.id);
      query.onsuccess=()=>{
       if(!allow()){tx.abort();return;}
       if(!query.result){store.put(doc);added++}
       else if(JSON.stringify(query.result)!==JSON.stringify(doc)&&doc.id!==conflictId){
        const conflictTrash=snapshots.get('work-table-trash-local:'+conflictId);
        conflictTrash.onsuccess=()=>{
         if(isTrashed(conflictTrash.result,conflictId))return;
         const copy=store.get(conflictId);
         copy.onsuccess=()=>{if(!copy.result){store.put({...doc,id:conflictId,title:String(doc.title||'مستند').slice(0,150)+' (نسخة جهاز آخر)'});conflicts++}};
        };
       }
      };
     };
    };
    tx.oncomplete=ok;tx.onerror=()=>no(tx.error);tx.onabort=()=>no(tx.error);
   });
  }
 }finally{db.close()}
 return {added,conflicts};
}
function waitIce(connection){
 if(connection.iceGatheringState==='complete')return Promise.resolve();
 return new Promise(resolve=>{
  const finish=()=>{clearTimeout(tid);connection.removeEventListener('icegatheringstatechange',check);resolve()};
  const tid=setTimeout(finish,8500);
  function check(){if(connection.iceGatheringState==='complete')finish()}
  connection.addEventListener('icegatheringstatechange',check);
 });
}
function badge(peers){
 if(!navigator.onLine){STATUS('yellow','بانتظار الإنترنت');return;}
 const sessions=[...connected.values()],ready=sessions.filter(s=>s.channel?.readyState==='open'&&s.lastSent&&s.receivedOnce).length;
 if(ready){STATUS('green',ready===1?'اكتملت مزامنة المستندات مع جهاز':'اكتملت مزامنة المستندات مع '+ready+' أجهزة');return;}
 if(sessions.some(s=>s.transferError)){STATUS('yellow','الاتصال قائم لكن حزمة المستندات كبيرة؛ استخدم النسخة الاحتياطية');return;}
 if(sessions.some(s=>s.channel?.readyState==='open')){STATUS('yellow','جارٍ تبادل المستندات');return;}
 if(sessions.length){STATUS('yellow','جارٍ الاتصال بالأجهزة');return;}
 STATUS('yellow',peers?'الأجهزة على الإنترنت؛ جارٍ إعادة محاولة الاتصال المباشر':'بانتظار فتح الموقع على جهاز آخر بنفس الحساب');
}
function failPeer(s){
 if(!isCurrent(s))return;
 drop(s);retryAfter.set(s.peer,Date.now()+14000);
 badge(1);
}
function attachChannel(s,channel){
 if(!isCurrent(s)){channel.close();return;}
 s.channel=channel;channel.bufferedAmountLowThreshold=65536;
 channel.onopen=()=>{if(isCurrent(s)){badge(1);transmit(s).catch(()=>failPeer(s))}};
 channel.onclose=()=>failPeer(s);
 channel.onerror=()=>failPeer(s);
 channel.onmessage=async event=>{
  if(!isCurrent(s))return;
  try{
   const msg=JSON.parse(event.data);
   if(msg.type==='begin'){
    if(s.receiving||!Number.isSafeInteger(msg.length)||msg.length<0||msg.length>MAX||!Number.isSafeInteger(msg.id))throw Error('حزمة نقل غير صالحة');
    s.receiving={size:msg.length,id:msg.id,buffer:''};badge(1);
   }else if(msg.type==='chunk'){
    if(!s.receiving||typeof msg.data!=='string'||s.receiving.buffer.length+msg.data.length>s.receiving.size)throw Error('تجاوز حجم النقل');
    s.receiving.buffer+=msg.data;
   }else if(msg.type==='end'){
    const received=s.receiving;s.receiving=null;
    if(!received||received.id!==msg.id||received.buffer.length!==received.size||s.applying)throw Error('استقبال غير مكتمل');
    const data=JSON.parse(received.buffer);
    if(data.user!==s.owner||!Array.isArray(data.docs))throw Error('حساب غير مطابق');
    s.applying=true;let results;
    try{results=await integrate(data.docs,()=>isCurrent(s));}finally{s.applying=false}
    if(!isCurrent(s)||channel.readyState!=='open')return;
    s.receivedOnce=true;channel.send(JSON.stringify({type:'ack',id:msg.id}));badge(1);
    if(results.added||results.conflicts)document.dispatchEvent(new CustomEvent('athat-docs-sync-import',{detail:results}));
   }else if(msg.type==='ack'&&s.pending?.id===msg.id){
    s.lastSent=s.pending.hash;s.pending=null;badge(1);
   }
  }catch{failPeer(s)}
 };
}
function createConnection(peer,role){
 if(connected.size>=8)return null;
 const pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
 const s={pc,peer,role,owner:userId,epoch:generation,channel:null,created:Date.now(),pending:null,receiving:null,applying:false,lastSent:'',lastTry:0,receivedOnce:false,offerId:'',counter:0,sending:false,transferError:false};
 connected.set(peer,s);
 pc.ondatachannel=e=>{if(e.channel.label==='docs-auto'&&!s.channel)attachChannel(s,e.channel);else e.channel.close()};
 pc.onconnectionstatechange=()=>{
  if(!isCurrent(s))return;
  if(pc.connectionState==='failed'||pc.connectionState==='closed')failPeer(s);
  if(pc.connectionState==='disconnected')setTimeout(()=>{if(pc.connectionState==='disconnected')failPeer(s)},5000);
 };
 return s;
}
async function offer(peer){
 const s=createConnection(peer,'offer');if(!s)return;
 try{
  s.offerId=rand();attachChannel(s,s.pc.createDataChannel('docs-auto',{ordered:true}));
  await s.pc.setLocalDescription(await s.pc.createOffer());await waitIce(s.pc);
  if(isCurrent(s))await api('signal',{to:peer,type:'offer',sdp:s.pc.localDescription.sdp,id:s.offerId});
 }catch{failPeer(s)}
}
async function onSignal(msg){
 if(!devicePattern.test(msg.from)||msg.from===device||!idPattern.test(msg.id)||typeof msg.sdp!=='string')return;
 let s=connected.get(msg.from);
 if(msg.type==='offer'){
  // Exactly one initiator per pair; an already open channel cannot be displaced by a stale offer.
  if(device<msg.from||s?.channel?.readyState==='open')return;
  if(s)drop(s);
  s=createConnection(msg.from,'answer');if(!s)return;
  try{
   await s.pc.setRemoteDescription({type:'offer',sdp:msg.sdp});
   await s.pc.setLocalDescription(await s.pc.createAnswer());await waitIce(s.pc);
   if(isCurrent(s))await api('signal',{to:msg.from,type:'answer',sdp:s.pc.localDescription.sdp,id:rand(),replyTo:msg.id});
  }catch{failPeer(s)}
 }else if(msg.type==='answer'&&s?.role==='offer'&&s.pc.signalingState==='have-local-offer'&&(!msg.replyTo||msg.replyTo===s.offerId)){
  try{await s.pc.setRemoteDescription({type:'answer',sdp:msg.sdp})}catch{failPeer(s)}
 }
}
async function transmit(s){
 const channel=s.channel,now=Date.now();
 if(!isCurrent(s)||!channel||channel.readyState!=='open'||s.sending||s.pending||now-s.lastTry<10000)return;
 s.sending=true;s.lastTry=now;
 try{
  const payload=JSON.stringify({user:s.owner,docs:await allDocs(s.owner)}),bytes=new TextEncoder().encode(payload);
  if(bytes.byteLength>MAX){s.transferError=true;badge(1);return;}
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join(',');
  if(!isCurrent(s)||channel.readyState!=='open'||s.lastSent===hash)return;
  s.transferError=false;
  const id=++s.counter;s.pending={id,hash,at:Date.now()};
  channel.send(JSON.stringify({type:'begin',length:payload.length,id}));
  for(let i=0;i<payload.length;i+=CHUNK){
   while(isCurrent(s)&&channel.readyState==='open'&&channel.bufferedAmount>1024*1024)await new Promise(resolve=>setTimeout(resolve,60));
   if(!isCurrent(s)||channel.readyState!=='open')return;
   channel.send(JSON.stringify({type:'chunk',data:payload.slice(i,i+CHUNK)}));
  }
  channel.send(JSON.stringify({type:'end',id}));
 }finally{s.sending=false}
}
function kick(delay=0){
 if(!live||!navigator.onLine)return;
 clearTimeout(timer);
 if(polling){queued=true;return;}
 const epoch=generation;timer=setTimeout(()=>tick(epoch),delay);
}
async function tick(epoch){
 if(!live||epoch!==generation||!navigator.onLine)return;
 if(document.visibilityState==='hidden'){kick(30000);return;}
 if(polling){queued=true;return;}
 polling=true;let next=18000;
 try{
  const now=Date.now(),heartbeat=now-lastPresence>120000;
  const result=await api('poll',{heartbeat});
  if(!live||epoch!==generation)return;
  if(heartbeat)lastPresence=Date.now();
  serverFailures=0;
  for(const [id,ts] of seenMessages)if(now-ts>120000)seenMessages.delete(id);
  for(const [id,ts] of retryAfter)if(now>=ts)retryAfter.delete(id);
  const peers=(result.peers||[]).map(r=>r.id).filter(id=>id!==device&&devicePattern.test(id)).sort();
  for(const s of connected.values()){
   if((s.channel?.readyState!=='open'&&now-s.created>35000)||(s.pending&&now-s.pending.at>45000))failPeer(s);
  }
  const tasks=[];
  for(const msg of result.messages||[]){
   if(seenMessages.has(msg.id))continue;seenMessages.set(msg.id,now);tasks.push(onSignal(msg));
  }
  // Prefer handling incoming signals before opening more peer sessions.
  await Promise.allSettled(tasks);
  if(!live||epoch!==generation)return;
  for(const peer of peers){
   if(connected.size>=8)break;
   if(!connected.has(peer)&&!retryAfter.has(peer)&&device<peer)offer(peer);
  }
  for(const s of connected.values())transmit(s).catch(()=>failPeer(s));
  badge(peers.length);
  next=[...connected.values()].some(s=>s.channel?.readyState!=='open')?5000:peers.some(p=>!connected.has(p))?8000:12000;
  if(!peers.length&&!connected.size)next=18000;
 }catch(err){
  if(!live||epoch!==generation||!navigator.onLine)return;
  if(err.code==='UNAUTHORIZED'){STATUS('red','سجّل الدخول للمتابعة');next=30000;}
  else{serverFailures++;next=Math.min(60000,6000*(2**Math.min(serverFailures,4)));
   if(serverFailures>=2)STATUS('yellow','تعذّر الاتصال مؤقتًا؛ تُعاد المحاولة تلقائيًا');}
 }finally{
  polling=false;
  if(live&&navigator.onLine){const pending=queued;queued=false;kick(pending?0:next)}
 }
}
function resume(){
 if(!live)return;
 lastPresence=0;
 if(navigator.onLine)kick();else STATUS('yellow','بانتظار الإنترنت');
}
function start(id){
 if(!/^usr_[\w-]{10,}$/.test(id))return;
 if(live&&userId===id)return;
 stop();if(typeof RTCPeerConnection!=='function'){STATUS('yellow','افتح الموقع في متصفح يدعم الاتصال المباشر');return;}lastPresence=0;userId=id;live=true;STATUS('yellow','جارٍ البحث عن أجهزتك');resume();
}
document.addEventListener('athat-docs-login',e=>start(String(e.detail?.userId||'')));
document.addEventListener('athat-docs-logout',()=>{stop();STATUS('red','سجّل الدخول للمزامنة')});
window.addEventListener('offline',()=>{generation++;clearTimeout(timer);clearPeers();STATUS('yellow','بانتظار الإنترنت')});
window.addEventListener('online',resume);
window.addEventListener('docs:auto-sync-now',resume);
window.addEventListener('pagehide',()=>{generation++;clearTimeout(timer);clearPeers()});
window.addEventListener('pageshow',resume);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')resume()});
const panel=document.getElementById('sessionPanel');
if(panel&&!panel.hidden)fetch('/api/auth/me',{credentials:'same-origin',cache:'no-store'}).then(r=>r.json()).then(d=>{if(d?.user?.id)start(d.user.id)}).catch(()=>{});
})();
