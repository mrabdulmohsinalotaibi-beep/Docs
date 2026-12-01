// Recovery workspace. Partial add-only migration requires a verified saved file and fresh account export.
export function mountAccountRecoveryPreview({root,getSession,readLocal,catalog,encrypt,decrypt,api,onCommitted}){
 if(!root||root.querySelector('#docsAccountRecoveryPreview'))return;
 const card=document.createElement('article');card.id='docsAccountRecoveryPreview';card.className='ds-card';
 card.innerHTML='<h3>معالجة بيانات الحساب واستعادتها</h3><p>جرد الحساب، وحفظ نسخة مشفرة، ثم تحويل السجلات المؤكدة فقط. تبقى السجلات غير المحسومة وأصول A4 محفوظة دون حذف.</p><label>كلمة مرور مستقلة لملف الاستعادة <input type="password" autocomplete="new-password" minlength="12" data-recovery-password></label><div class="ds-quick"><button type="button" class="btn" data-recovery-create>جرد الحساب وإنشاء حزمة مشفرة</button><button type="button" class="btn" data-recovery-download disabled>تحميل الحزمة</button><button type="button" class="btn" data-recovery-check>فحص ملف محفوظ</button><button type="button" class="btn" data-recovery-apply>تحويل الجاهز من ملف محفوظ</button></div><input type="file" accept=".json,application/json" hidden data-recovery-file><p role="status" aria-live="polite" class="ds-status">لم يبدأ الجرد.</p>';
 root.append(card);
 const q=s=>card.querySelector(s),password=q('[data-recovery-password]'),create=q('[data-recovery-create]'),download=q('[data-recovery-download]'),check=q('[data-recovery-check]'),apply=q('[data-recovery-apply]'),file=q('[data-recovery-file]'),notice=q('[role=status]');
 let epoch=0,busy=false,artifact=null,url='',mode='check';
 const clear=()=>{if(url)URL.revokeObjectURL(url);url='';artifact=null;download.disabled=true;};
 const reset=()=>{epoch++;busy=false;clear();password.value='';file.value='';create.disabled=check.disabled=apply.disabled=false;notice.textContent='لم يبدأ الجرد.';};
 document.addEventListener('athat-docs-logout',reset);
 document.addEventListener('athat-docs-login',reset);
 function start(){
  if(busy)return null;
  const session=getSession(),secret=password.value;password.value='';
  if(!session?.accountId||!session?.connection){notice.textContent='سجّل الدخول أولًا.';return null;}
  if(secret.length<12){notice.textContent='اختر كلمة مرور للنسخة لا تقل عن 12 حرفًا.';return null;}
  const token=++epoch;busy=true;create.disabled=check.disabled=apply.disabled=true;clear();
  const guard=()=>{const current=getSession();return epoch===token&&current?.accountId===session.accountId&&current?.connection===session.connection&&current?.ready===true;};
  const finish=()=>{if(epoch===token){busy=false;create.disabled=check.disabled=apply.disabled=false;}};
  return {session,secret,guard,finish,token};
 }
 function report(payload,plan,verified){
  const snapshots=payload.snapshots;
  const planned=plan?['مرشحة للتحويل: '+plan.candidates.length,'موجودة محليًا: '+plan.existing.length,'تحتاج مراجعة: '+plan.review.length]:['تعذر تصنيف بعض السجلات؛ الحزمة محفوظة للمراجعة دون تحويل.'];
  return ['السجلات الإرشادية: '+snapshots.docs_guidance_entries.rows.length,'سجلات A4: '+snapshots.docs_a4_records.rows.length,'روابط الطلاب: '+snapshots.docs_guidance_links.rows.length,'المرفقات المحفوظة في الحزمة: '+payload.evidence.length,...planned,verified?'نجح التحقق من تشفير الحزمة ومحتواها.':'','هذا التقرير للمعاينة؛ لا يُحذف أي أصل.'].filter(Boolean).join('\n');
 }
 const planFor=(accountId,remote,local)=>api.stageGuidanceRecovery({accountId,entries:remote.snapshots.docs_guidance_entries,links:remote.snapshots.docs_guidance_links,students:remote.snapshots.docs_students,evidence:remote.snapshots.docs_evidence_files,verifiedEvidence:remote.evidence,a4:remote.snapshots.docs_a4_records,local,catalog});
 create.onclick=async()=>{
  const job=start();if(!job)return;
  const {session,secret,guard,finish,token}=job;
  try{
   if(!guard())throw Error('session');
   notice.textContent='جارٍ جلب الجداول والمرفقات والتحقق منها. لا تغادر الحساب.';
   const remote=await api.collectRecoveryExport({accountId:session.accountId,guard,...api.browserRecoveryReaders()});
   if(!guard())throw Error('session');
   const localBackup=await readLocal(session,guard);if(!guard())throw Error('session');
   const plan=await planFor(session.accountId,remote,localBackup.documents).catch(()=>null);
   notice.textContent='جارٍ تشفير الحزمة والتحقق من فك تشفيرها…';
   const sealed=await api.sealRecoveryStaging({accountId:session.accountId,localBackup,remote,password:secret,guard,encrypt,decrypt});
   if(!guard())throw Error('session');
   artifact=new Blob([JSON.stringify(sealed.envelope)],{type:'application/json'});
   download.disabled=false;
   notice.textContent=report(remote,plan,true)+'\nحمّل الحزمة إلى مكان آمن ثم أعد اختيار الملف للتحقق منه.';
  }catch{if(epoch===token){clear();notice.textContent='توقف الجرد أو التحقق. تأكد من الاتصال وثبات الحساب وكفاية مساحة الجهاز. لم تُعدّل المستندات.';}}
  finally{finish();}
 };
 download.onclick=()=>{
  if(!artifact||busy)return;
  if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(artifact);
  const a=document.createElement('a');a.href=url;a.download='athat-docs-recovery-'+new Date().toISOString().slice(0,10)+'.json';document.body.append(a);a.click();a.remove();
  notice.textContent+='\nطُلب تنزيل الملف؛ تحقق من وجوده خارج المتصفح.';
 };
 check.onclick=()=>{if(!busy){mode='check';file.click();}};
 apply.onclick=()=>{if(!busy){mode='apply';file.click();}};
 file.onchange=async()=>{
  const selected=file.files?.[0],intent=mode;file.value='';if(!selected)return;
  const job=start();if(!job)return;
  const {session,secret,guard,finish,token}=job;
  try{
   if(selected.size>256*1024*1024)throw Error('size');
   notice.textContent='جارٍ فحص الملف المحفوظ…';
   const envelope=JSON.parse(await selected.text());
   const payload=await api.openRecoveryStaging({accountId:session.accountId,envelope,password:secret,guard,decrypt});
   const plan=await planFor(session.accountId,payload.remote,payload.localBackup.documents).catch(()=>null);
   if(!guard())throw Error('session');
   notice.textContent=report(payload.remote,plan,true)+'\nتم فتح الملف المختار بنجاح.';
   if(intent==='apply'){
    if(!plan?.candidates.length){notice.textContent+='\nلا توجد سجلات جاهزة للتحويل.';return;}
    if(!confirm('تحويل '+plan.candidates.length+' سجلًا مؤكدًا فقط؟ سيبقى '+plan.review.length+' سجلًا للمراجعة، وتبقى أصول A4 والمرفقات غير المحسومة محفوظة. لن يتم حذف أو استبدال أي بيانات.'))return;
    notice.textContent='جارٍ مقارنة الحساب بالنسخة المحفوظة ثم حفظ السجلات الجاهزة…';
    const result=await api.commitRecoveryFromVerifiedFile({accountId:session.accountId,database:session.connection,file:selected,password:secret,guard,decrypt,catalog,approve:true,allowPartial:true,readFresh:()=>api.collectRecoveryExport({accountId:session.accountId,guard,...api.browserRecoveryReaders()})});
    if(!guard())return;
    notice.textContent='تمت إضافة '+result.added+' سجلًا، موجودة سابقًا: '+result.existing+'، للمراجعة: '+result.review+'، أصول A4 غير المحوّلة: '+result.a4Pending+'. لا يوجد حذف أو استبدال.';
    try{await onCommitted?.();}catch{if(guard())notice.textContent+='\nحُفظت البيانات؛ تعذر تحديث العرض، أعد فتح التطبيق.';}
   }
  }catch{if(epoch===token)notice.textContent='تعذر إكمال العملية. تحقق من كلمة المرور والحساب وسلامة الملف، وأن البيانات لم تتغير منذ إنشاء الحزمة. لم يتم تأكيد أي تحويل جديد.';}
  finally{finish();}
 };
}
