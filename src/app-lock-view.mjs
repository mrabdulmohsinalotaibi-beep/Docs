import {createScreenLock,screenLockStorageKey} from './app-lock-session.mjs';

export function mountDocsScreenLock({accountId,doc=document,storage,sessionReady=()=>true,onSignOut,onVerifyReset}){
 const win=doc.defaultView,root=doc.documentElement;
 const storageKey=screenLockStorageKey(accountId);
 const make=(tag,text)=>{const element=doc.createElement(tag);if(text)element.textContent=text;return element;};
 const button=(text,cls='btn',type='button')=>{const b=make('button',text);b.type=type;b.className=cls;return b;};
 const message=(id)=>{const p=make('p');p.id=id;p.className='ds-status';p.setAttribute('role','status');return p;};
 const credential=(text,autocomplete='off',maxLength=128)=>{
  const label=make('label',text),input=make('input');input.type='password';input.autocomplete=autocomplete;
  input.maxLength=maxLength;input.required=true;label.append(input);return [label,input];
 };
 const panel=make('article');panel.id='docsScreenLockSettings';panel.className='ds-card';
 panel.append(make('h3','قفل الشاشة'),make('p','اختياري لهذا الحساب على هذا الجهاز. يخفي محتويات الشاشة، ولا يشفّر البيانات أو يحل محل تسجيل الدخول.'));
 const form=make('form');
 const [settingLabel,secret]=credential('عبارة قفل الشاشة (٨ أحرف على الأقل)','new-password');secret.minLength=8;
 const [confirmLabel,confirmation]=credential('أعد إدخال عبارة القفل','new-password');confirmation.minLength=8;
 const durationLabel=make('label','القفل التلقائي عند عدم الاستخدام');
 const duration=make('select');
 for(const [n,label] of [[1,'دقيقة واحدة'],[5,'٥ دقائق (افتراضي)'],[10,'١٠ دقائق'],[15,'١٥ دقيقة'],[30,'٣٠ دقيقة']]){
  const o=make('option',label);o.value=String(n);duration.append(o);
 }
 duration.value='5';durationLabel.append(duration);
 const actions=make('div');actions.className='ds-quick';
 const settingsSubmit=button('تفعيل قفل الشاشة','primary','submit');
 const disable=button('إيقاف القفل');
 const immediate=button('قفل الشاشة الآن');
 actions.append(settingsSubmit,disable,immediate);
 const status=message('docsScreenLockSettingsStatus');
 form.append(settingLabel,confirmLabel,durationLabel,actions,status);panel.append(form);
 const shortcut=button('قفل الشاشة الآن');shortcut.id='docsScreenLockShortcut';shortcut.hidden=true;

 const dialog=make('dialog');dialog.id='docsScreenLockGate';dialog.setAttribute('aria-labelledby','docsScreenLockTitle');
 const heading=make('h2','الشاشة مقفلة');heading.id='docsScreenLockTitle';
 const reason=make('p','أدخل عبارة قفل الشاشة لعرض سجلاتك.');
 const unlockForm=make('form');
 const [unlockLabel,pass]=credential('عبارة قفل الشاشة','current-password');
 const unlock=button('فتح القفل','primary','submit');
 const notice=message('docsScreenLockNotice');
 unlockForm.append(unlockLabel,unlock);
 const recovery=make('details');
 recovery.append(make('summary','نسيت عبارة القفل؟'));
 const recoveryForm=make('form');
 recoveryForm.append(make('p','اتصل بالإنترنت وتحقق بكلمة مرور حساب مستندات الذات. يُزال قفل هذا الجهاز فقط وتبقى سجلاتك محفوظة.'));
 const [resetLabel,resetPass]=credential('كلمة مرور حساب مستندات الذات','current-password',1024);
 const reset=button('التحقق وإزالة القفل','btn','submit');
 recoveryForm.append(resetLabel,reset);recovery.append(recoveryForm);
 const signOut=button('تسجيل الخروج');
 dialog.append(heading,reason,unlockForm,notice,recovery,signOut);doc.body.append(dialog);
 let disposed=false,shown=false,previousFocus=null,resetBusy=false,signOutBusy=false,priorMinutes=5;
 const ready=Boolean(win.crypto?.subtle&&typeof dialog.showModal==='function');
 const session=createScreenLock({storage,accountId,onChange:render});

 function render(){
  if(disposed)return;
  const s=session.state();
  const retry=s.retryAt>Date.now(),pending=s.busy||resetBusy||signOutBusy;
  const active=sessionReady();
  const canEdit=ready&&!s.unavailable&&!s.locked&&!pending;
  if(s.enabled&&priorMinutes!==s.minutes){duration.value=String(s.minutes);priorMinutes=s.minutes;}
  const mode=s.enabled?'on':'off';
  if(panel.dataset.state!==mode){panel.dataset.state=mode;duration.value=String(s.minutes);priorMinutes=s.minutes;}
  panel.dataset.lockAvailable=String(ready&&!s.unavailable);
  confirmLabel.hidden=s.enabled;confirmation.disabled=s.enabled;
  secret.autocomplete=s.enabled?'current-password':'new-password';
  settingsSubmit.textContent=s.enabled?'حفظ مدة القفل':'تفعيل قفل الشاشة';
  settingsSubmit.disabled=!canEdit||retry;disable.disabled=!canEdit||retry;
  secret.disabled=!canEdit;duration.disabled=!canEdit;
  disable.hidden=immediate.hidden=shortcut.hidden=!s.enabled;
  immediate.disabled=shortcut.disabled=s.locked||pending;
  if(!ready||s.unavailable)status.textContent='قفل الشاشة غير متاح على هذا المتصفح أو تعذّر الوصول إلى إعداداته.';
  unlockForm.hidden=s.damaged||!ready;
  unlock.disabled=!ready||pending||retry||s.unavailable;
  pass.disabled=pending||s.unavailable;
  reset.disabled=!active||pending||s.unavailable;resetPass.disabled=!active||pending||s.unavailable;
  signOut.disabled=!active||pending;reason.textContent=s.damaged?'تعذّر قراءة إعداد القفل. تحقّق بكلمة مرور حسابك لإزالته، أو سجّل الخروج.':'أدخل عبارة قفل الشاشة لعرض سجلاتك.';
  if(s.locked){
   if(!shown){
    shown=true;previousFocus=doc.activeElement;
    root.dataset.docsScreenLocked='';
    secret.value=confirmation.value='';
    recovery.open=s.damaged||!ready;
    notice.textContent=retry?'محاولات متعددة. انتظر قليلًا ثم أعد المحاولة.':'';
    try{dialog.showModal();}catch{dialog.setAttribute('open','');dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');}
    (s.damaged||!ready?resetPass:pass).focus();
   }
  }else if(shown){
   shown=false;delete root.dataset.docsScreenLocked;
   if(typeof dialog.close==='function')dialog.close();else dialog.removeAttribute('open');
   pass.value=resetPass.value=notice.textContent='';recovery.open=false;
   if(previousFocus?.isConnected&&previousFocus!==doc.body)previousFocus.focus();
   previousFocus=null;
  }
 }
 function lockNow(){
  const menu=shortcut.closest('details');
  if(menu)menu.open=false;
  session.lock();
 }
 shortcut.onclick=immediate.onclick=lockNow;
 form.onsubmit=async e=>{
  e.preventDefault();
  const phrase=secret.value,check=confirmation.value,minutes=Number(duration.value);
  secret.value=confirmation.value='';
  if(!session.state().enabled&&phrase!==check){status.textContent='عبارتا القفل غير متطابقتين.';return}
  try{
   const enabled=session.state().enabled;
   const ok=enabled?await session.changeWithSecret(phrase,minutes):await session.enable(phrase,minutes);
   status.textContent=ok?(enabled?'تم حفظ مدة القفل.':'قفل الشاشة مفعّل. احتفظ بعبارة القفل في مكان آمن.'):'تعذّر حفظ إعداد القفل. تحقّق من العبارة وانتظر قبل المحاولة التالية.';
  }catch{status.textContent='لم يُحفظ إعداد القفل. تحقّق من العبارة وإمكانية حفظ إعدادات الموقع.';}
 };
 disable.onclick=async()=>{
  const phrase=secret.value;secret.value='';
  try{status.textContent=await session.changeWithSecret(phrase,'disable')?'تم إيقاف قفل الشاشة.':'لم يُوقف القفل. تحقّق من العبارة وانتظر قليلًا.';}
  catch{status.textContent='لم يُوقف القفل.';}
 };
 dialog.addEventListener('cancel',e=>e.preventDefault());
 unlockForm.onsubmit=async e=>{
  e.preventDefault();
  const phrase=pass.value;pass.value='';
  try{if(!await session.changeWithSecret(phrase,'unlock'))notice.textContent='تعذّر فتح القفل. تحقّق من العبارة وانتظر قبل المحاولة التالية.';}
  catch{notice.textContent='تعذّر فتح القفل أو حفظ حالة المحاولات. يمكنك التحقق من الحساب أو تسجيل الخروج.';}
 };
 recoveryForm.onsubmit=async e=>{
  e.preventDefault();if(!sessionReady()||resetBusy||signOutBusy||!session.state().locked)return;
  const password=resetPass.value;resetPass.value='';
  if(!win.navigator.onLine){notice.textContent='يلزم الاتصال بالإنترنت لإزالة القفل بكلمة مرور الحساب.';return}
  resetBusy=true;render();
  try{
   if(await onVerifyReset(password,accountId)&&!disposed&&session.resetVerified()){
    status.textContent='تمت إزالة قفل الشاشة من هذا الجهاز. لم تُحذف أي سجلات.';
   }else if(!disposed)notice.textContent='لم يجرِ التحقق من الحساب، وبقيت الشاشة مقفلة.';
  }catch{if(!disposed)notice.textContent='لم يجرِ التحقق من الحساب. تأكد من الاتصال وكلمة المرور أو حاول لاحقًا.';}
  finally{resetBusy=false;render();}
 };
 signOut.onclick=async()=>{
  if(!sessionReady()||resetBusy||signOutBusy)return;
  signOutBusy=true;render();
  try{await onSignOut();if(!disposed)notice.textContent='لم يكتمل تسجيل الخروج؛ لم تُحذف سجلاتك. افتح القفل أولًا إذا احتجت حفظ تعديل مفتوح.';}
  catch{if(!disposed)notice.textContent='لم يكتمل تسجيل الخروج. لم يُمسح أرشيفك المحلي.';}
  finally{signOutBusy=false;render();}
 };
 const activity=()=>session.activity();
 const tick=()=>{session.tick();render();};
 const sync=e=>{if(e.key===storageKey||e.key===null)session.reload();};
 const events=['pointerdown','keydown','wheel','focusin'];
 for(const name of events)doc.addEventListener(name,activity,{capture:true,passive:true});
 doc.addEventListener('visibilitychange',tick);win.addEventListener('pageshow',tick);win.addEventListener('storage',sync);
 const timer=win.setInterval(tick,1000);
 render();
 return {
  attach(settings,menu){if(settings&&!panel.isConnected)settings.prepend(panel);if(menu&&!shortcut.isConnected)menu.append(shortcut);render();},
  dispose(){
   disposed=true;session.dispose();win.clearInterval(timer);
   for(const name of events)doc.removeEventListener(name,activity,true);
   doc.removeEventListener('visibilitychange',tick);win.removeEventListener('pageshow',tick);win.removeEventListener('storage',sync);
   delete root.dataset.docsScreenLocked;dialog.remove();panel.remove();shortcut.remove();
  }
 };
}
