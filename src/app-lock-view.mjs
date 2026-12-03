import {createScreenLock} from './app-lock-session.mjs';

// Screen privacy only: does not replace account authorization or data encryption.
export function mountScreenLock({accountId,settings,menu,storage=localStorage,doc=document,onLock=()=>{}}){
 const win=doc.defaultView;
 const panel=doc.createElement('section');panel.id='docsScreenLockSettings';
 const title=doc.createElement('h2');title.textContent='قفل خصوصية التطبيق';
 const help=doc.createElement('p');help.textContent='قفل محلي لهذا الحساب على هذا الجهاز، لا يغيّر تشفير البيانات. احفظ كلمة مرور القفل في مكان آمن.';
 const secret=doc.createElement('input');secret.type='password';secret.autocomplete='off';secret.placeholder='كلمة مرور القفل (8 أحرف فأكثر)';secret.setAttribute('aria-label',secret.placeholder);
 const duration=doc.createElement('select');duration.setAttribute('aria-label','مدة الخمول');
 for(const n of [1,5,10,15,30]){const o=doc.createElement('option');o.value=String(n);o.textContent=n+' دقيقة';duration.append(o);}
 duration.value='5';
 const toggle=doc.createElement('button');toggle.type='button';
 const lock=doc.createElement('button');lock.type='button';lock.textContent='قفل التطبيق الآن';
 const status=doc.createElement('p');status.setAttribute('role','status');
 panel.append(title,help,secret,duration,toggle,status);settings.append(panel);menu.append(lock);
 const gate=doc.createElement('dialog');gate.id='docsScreenLockGate';gate.setAttribute('aria-label','التطبيق مقفل');
 const heading=doc.createElement('h2');heading.textContent='التطبيق مقفل';
 const form=doc.createElement('form');const pass=doc.createElement('input');pass.type='password';pass.autocomplete='off';pass.required=true;pass.setAttribute('aria-label','كلمة مرور القفل');
 const submit=doc.createElement('button');submit.type='submit';submit.textContent='فتح التطبيق';
 const notice=doc.createElement('p');notice.setAttribute('role','status');
 form.append(pass,submit,notice);gate.append(heading,form);doc.body.append(gate);
 let session,disposed=false,wasLocked=false;
 function render(){
  if(disposed||!session)return;
  const s=session.state();toggle.textContent=s.enabled?'إلغاء القفل':'تفعيل القفل';if(s.enabled)duration.value=String(s.minutes);
  toggle.disabled=s.busy||s.locked;duration.disabled=s.busy||s.locked;lock.hidden=!s.enabled;submit.disabled=s.busy||Date.now()<s.retryAt;
  if(s.locked){if(!wasLocked){wasLocked=true;doc.documentElement.dataset.docsScreenLocked='true';secret.value='';onLock();}if(!gate.open)gate.showModal();notice.textContent=Date.now()<s.retryAt?'انتظر قبل المحاولة التالية.':notice.textContent;}
  else {wasLocked=false;delete doc.documentElement.dataset.docsScreenLocked;if(gate.open)gate.close();pass.value='';notice.textContent='';}
 }
 const style=doc.createElement('style');style.textContent='#docsScreenLockGate{width:min(90vw,420px);padding:24px;border:1px solid #dedbd4;border-radius:16px;background:#fff;color:#484443}#docsScreenLockGate::backdrop{background:#484443}#docsScreenLockGate form,#docsScreenLockSettings{display:grid;gap:10px}html[data-docs-screen-locked] body>*:not(#docsScreenLockGate){visibility:hidden!important}@media print{html[data-docs-screen-locked] body{display:none!important}}';doc.head.append(style);
 try{session=createScreenLock({storage,accountId,onChange:render});}catch(e){panel.remove();lock.remove();gate.remove();style.remove();throw e;}
 gate.addEventListener('cancel',e=>e.preventDefault());
 form.onsubmit=async e=>{e.preventDefault();const value=pass.value;pass.value='';try{if(!await session.unlock(value))notice.textContent='تعذر فتح القفل. تحقق من كلمة المرور ومدة الانتظار.';}catch{notice.textContent='تعذر فتح القفل.';}render();};
 toggle.onclick=async()=>{const value=secret.value;secret.value='';try{const ok=session.state().enabled?await session.disable(value):await session.enable(value,Number(duration.value));status.textContent=ok?'تم تحديث إعداد القفل.':'تعذر تحديث القفل.';}catch{status.textContent='تعذر تحديث القفل. تحقق من كلمة المرور.';}render();};
 duration.onchange=()=>{if(session.state().enabled)session.setMinutes(Number(duration.value));};
 lock.onclick=()=>session.lock();
 const activity=()=>session.activity(),tick=()=>{session.tick();render();};
 const events=['pointerdown','keydown','touchstart'];
 for(const event of events)doc.addEventListener(event,activity,true);
 doc.addEventListener('visibilitychange',tick);
 const timer=win.setInterval(tick,1000);
 render();
 return {dispose(){disposed=true;session.dispose();win.clearInterval(timer);for(const event of events)doc.removeEventListener(event,activity,true);doc.removeEventListener('visibilitychange',tick);delete doc.documentElement.dataset.docsScreenLocked;gate.remove();panel.remove();lock.remove();style.remove();}};
}
