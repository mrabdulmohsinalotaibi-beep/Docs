// Opened only from Behavior or the student's private file.
function docsOpenBehaviorPdf(onlyStudent=''){
 if(!activeUser||!db||!docsCanReplaceEditor()||$('docsBehaviorPdf')?.open)return;
 const owner=activeUser,database=db,api=window.docsFieldwork;
 const node=(tag,value='')=>{const e=document.createElement(tag);e.textContent=value;return e;};
 const btn=(label,fn,primary=false)=>{const b=node('button',label);b.type='button';b.className=primary?'primary':'btn';b.onclick=fn;return b;};
 const dialog=node('dialog');dialog.id='docsBehaviorPdf';dialog.className='panel work-touch-dialog';dialog.dir='rtl';dialog.setAttribute('aria-labelledby','docsBehaviorPdfTitle');
 dialog.style.cssText='width:min(760px,calc(100vw - 24px));max-width:calc(100vw - 24px);max-height:86dvh;overflow:auto;box-sizing:border-box';
 const title=node('h2',onlyStudent?'مسودات سلوك الطالب':'استيراد كشف السلوك والمواظبة');title.id='docsBehaviorPdfTitle';
 const tools=node('div');tools.className='row';
 const body=node('div'),notice=node('p');notice.setAttribute('role','status');
 let ticket=0,reader=null,session=null,busy=false,rows=[],drafts=[],activeEdit=null,dirty=false,fallbackRoster=[];
 const base=()=>dialog.open&&dialog.isConnected&&owner===activeUser&&database===db&&!docsSessionLeaving&&!document.documentElement.hasAttribute('data-docs-screen-locked');
 const unlocked=()=>base()&&session&&session===docsFieldworkSession&&session.accountId===owner&&session.database===database;
 const liveRoster=()=>studentIndexOwner===owner&&studentIndexConnection===database?studentIndex:fallbackRoster;
 const validDate=v=>api.behaviorPdfDate(v,api.attendanceHijri);
 const repo=()=>api.behaviorPdfRepository({database,session,currentSession:()=>unlocked()?session:null,studentIds:()=>new Set(liveRoster().map(s=>s.key)),studentMatches:(id,row)=>api.behaviorPdfMatches(row,liveRoster()).some(s=>s.key===id),validDate});
 const closeHard=()=>{ticket++;rows=[];drafts=[];fallbackRoster=[];activeEdit=null;const loading=reader;reader=null;if(loading)void loading.destroy().catch(()=>{});if(dialog.open)dialog.close();body.replaceChildren();};
 const dismiss=()=>{if(busy)return;if(dirty&&!confirm('تغادر بدون حفظ تعديل هذه المسودة؟'))return;closeHard();};
 const observer=new MutationObserver(()=>{if(!base())closeHard();});
 dialog.addEventListener('cancel',e=>{e.preventDefault();dismiss();});
 dialog.addEventListener('close',()=>{observer.disconnect();document.removeEventListener('athat-docs-logout',closeHard);document.removeEventListener('athat-docs-fieldwork-lock',closeHard);dialog.remove();},{once:true});
 document.addEventListener('athat-docs-logout',closeHard);
 document.addEventListener('athat-docs-fieldwork-lock',closeHard);
 const close=btn('إغلاق',dismiss);tools.append(close);dialog.append(title,tools,notice,body);
 document.body.append(dialog);dialog.showModal();
 observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-docs-screen-locked']});
 function show(m=''){if(base())notice.textContent=m;}
 function setBusy(v){busy=v;close.disabled=v;dialog.setAttribute('aria-busy',String(v));}
 const heading=(s)=>node('h3',s);
 const section=()=>{const s=node('section');s.className='docs-section-frame';s.style.cssText='margin:.65rem 0;padding:.8rem;min-width:0';return s;};
 const explain=(v)=>node('p',v);
 const allowUnlocked=async()=>{if(!base())return;
  const candidate=docsFieldworkSession;
  if(candidate?.accountId!==owner||candidate.database!==database){unlockScreen();return;}
  session=candidate;await openList();
 };
 function unlockScreen(){
  body.replaceChildren();show('افتح التخزين المشفّر قبل قراءة الكشف؛ لا يُرفع الملف من جهازك.');
  const form=node('form'),label=node('label','كلمة مرور تشفير الحالات'),pw=node('input'),submit=node('button','فتح التشفير');
  pw.type='password';pw.required=true;pw.minLength=12;pw.maxLength=512;pw.autocomplete='off';
  submit.type='submit';submit.className='primary';label.append(pw);form.append(label,submit);body.append(form);
  form.onsubmit=async e=>{
   e.preventDefault();if(!base()||busy)return;
   setBusy(true);submit.disabled=true;const secret=pw.value;pw.value='';
   try{await docsFieldworkUnlock(secret);if(base())await allowUnlocked();}
   catch{show('تعذر فتح التشفير. استخدم كلمة مرور تشفير الحالات، وليست رمز تسجيل الدخول.');}
   finally{setBusy(false);submit.disabled=false;}
  };
  pw.focus();
 }
 async function ensureRoster(){
  if(liveRoster().length)return;
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),7000);
  try{
   if(navigator.onLine){
    const res=await fetch('/api/students',{credentials:'same-origin',cache:'no-store',signal:controller.signal});
    if(res.ok){const data=await res.json();if(unlocked()&&data.ok&&Array.isArray(data.students))fallbackRoster=data.students.map(cleanStudent).filter(st=>st.key&&st.name);}
   }
  }catch{}finally{clearTimeout(timeout);}
  if(!unlocked())throw Error('جلسة المستندات تغيرت.');
  if(!liveRoster().length){
   const cache=await docsCachedItem('index:students').catch(()=>null);
   if(unlocked()&&Array.isArray(cache?.students))fallbackRoster=cache.students.map(cleanStudent).filter(st=>st.key&&st.name);
  }
  if(!unlocked()||!liveRoster().length)throw Error('دليل الطلاب غير متاح. افتحه أولًا ليتمكن الموقع من مطابقة الاسم والصف والفصل.');
 }
 function readNotice(){return 'يتعرّف على عناوين الأعمدة في كشف السلوك النصّي، حتى لو ما فيه إطار كامل. الملف وصفوفه تُقرأ على جهازك فقط. لا تعتمد مسودة قبل مقارنتها بالكشف.';}
 async function openList(message=''){
  if(!unlocked())return;
  const k=++ticket;activeEdit=null;dirty=false;rows=[];body.replaceChildren();show('جارٍ فتح قائمة المسودات…');
  try{
   drafts=(await repo().list()).filter(d=>!onlyStudent||d.studentId===onlyStudent);
   if(!unlocked()||k!==ticket)return;
   if(!onlyStudent){
    const upload=section(),file=node('input'),label=node('label','اختيار كشف PDF');
    file.type='file';file.accept='.pdf,application/pdf';label.append(file);
    upload.append(heading('كشف جديد'),explain(readNotice()),label);body.append(upload);
    file.onchange=()=>{const f=file.files?.[0];file.value='';if(f)void readFile(f)};
   }
   const list=section(),pending=drafts.filter(d=>!d.reviewed).length;
   list.append(heading('قائمة المسودات'),explain('بانتظار المراجعة: '+pending+' · تمت مراجعتها وتظل مسودات: '+(drafts.length-pending)));
   if(!drafts.length)list.append(explain('لا توجد مسودات محفوظة على هذا الجهاز.'));
   else{
    const selector=node('select');selector.setAttribute('aria-label','اختيار مسودة سلوك');
    drafts.sort((a,b)=>Number(a.reviewed)-Number(b.reviewed)||b.createdAt-a.createdAt||a.index-b.index);
    for(const d of drafts)selector.add(new Option(d.row.name+' · '+d.row.date+' · '+d.row.type+(d.reviewed?' · تمت المراجعة':''),d.id));
    list.append(selector,btn('فتح المسودة',()=>{const d=drafts.find(r=>r.id===selector.value);if(d)openDraft(d);}),btn('متابعة أول مسودة',()=>openDraft(drafts.find(d=>!d.reviewed)||drafts[0])));
   }
   body.append(list);show(message);
  }catch{show('تعذّر فتح المسودات المشفّرة. لم يتغيّر أي سجل.');}
 }
 async function readFile(file){
  if(!unlocked()||busy)return;
  if(!/\.pdf$/i.test(file.name)||file.size<8||file.size>5*1024*1024){show('اختر ملف PDF نصيًا أصليًا لا يتجاوز ٥ ميجابايت.');return;}
  const k=++ticket;setBusy(true);show('جارٍ قراءة الكشف محليًا ومطابقة الصفوف…');body.replaceChildren();
  let task,timer;
  try{
   const data=new Uint8Array(await file.arrayBuffer());
   if(!unlocked()||k!==ticket)return;
   if(String.fromCharCode(...data.slice(0,5))!=='%PDF-')throw Error('هذا الملف ليس PDF صالحًا.');
   const mod=await import('/behavior-pdf-6.5.438/pdf.min.mjs');
   if(!unlocked()||k!==ticket)return;
   mod.GlobalWorkerOptions.workerSrc='/behavior-pdf-6.5.438/pdf.worker.min.mjs';
   task=mod.getDocument({data,disableFontFace:true,disableAutoFetch:true,disableStream:true,useSystemFonts:false,isEvalSupported:false,useWasm:false,maxImageSize:1,stopAtErrors:true});
   reader=task;
   const parsing=async()=>{
    const pdf=await task.promise;if(!pdf.numPages||pdf.numPages>25)throw Error('اختر كشفًا لا يتجاوز ٢٥ صفحة.');
    const result=[];
    for(let i=1;i<=pdf.numPages;i++){
     if(!unlocked()||k!==ticket)return [];
     const page=await pdf.getPage(i);const content=await page.getTextContent({disableNormalization:true});
     const operators=await page.getOperatorList().catch(()=>null);
     result.push(...api.behaviorPdfPage(content.items,operators,mod.OPS,page.view));
     page.cleanup();
     if(result.length>500)throw Error('الحد الأقصى ٥٠٠ صف في الملف الواحد.');
    }
    return result;
   };
   rows=await Promise.race([parsing(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('انتهت مهلة قراءة الملف. جرّب كشفًا بعدد صفحات أقل.')),30000);})]);
   if(!unlocked()||k!==ticket){rows=[];return;}
   let rosterReady=true;try{await ensureRoster();}catch{rosterReady=false;}
   if(unlocked()&&k===ticket)renderPreview(rows,rosterReady);
  }catch(e){
   if(unlocked()&&k===ticket)await openList(e.message?.startsWith('تعذّرت')||e.message?.startsWith('ال')||e.message?.startsWith('وُجد')||e.message?.startsWith('دليل')||e.message?.startsWith('اختر')||e.message?.startsWith('انتهت')||e.message?.startsWith('هذا')?e.message:'تعذرت قراءة الكشف. اختر PDF نصيًا بعناوين أعمدة واضحة.');
  }finally{clearTimeout(timer);if(reader===task)reader=null;if(task)await task.destroy().catch(()=>{});setBusy(false);}
 }
 function renderPreview(input,rosterReady=true){
  if(!unlocked())return;
  body.replaceChildren();show(rosterReady?'هذه معاينة من الكشف. ما حُفظ شيء حتى الآن.':'تمت قراءة الكشف، لكن دليل الطلاب غير متاح للمطابقة. افتح دليل الطلاب ثم أعد المحاولة. لم يُحفظ شيء.');
  const choices=[],list=section(),duplicates=new Set(drafts.map(x=>x.origin));
  let wrongDate=0,unknown=0,ambiguous=0;
  list.append(heading('معاينة الصفوف'),explain('راجع مطابقة الهوية قبل الحفظ. الصف غير المطابق أو بلا تاريخ صالح لا يتحول إلى مسودة.'));
  for(const [idx,row] of input.entries()){
   const matches=api.behaviorPdfMatches(row,liveRoster()),valid=Boolean(validDate(row.date)),wrap=node('details');
   if(!valid)wrongDate++;else if(!matches.length)unknown++;else if(matches.length>1)ambiguous++;
   const summary=node('summary',(idx+1)+' | '+row.name+' · '+row.grade+' / '+row.classroom+' · '+row.date+(matches.length===1&&valid?' · مطابق':' · يحتاج مراجعة'));
   const inner=node('div');inner.style.cssText='padding:.45rem .35rem;overflow-wrap:anywhere;white-space:pre-wrap';
   for(const [key,label] of api.behaviorPdfColumns)if(row[key])inner.append(explain(label+': '+row[key]));
   wrap.append(summary,inner);
   if(matches.length===1&&valid)choices.push({row,chosen:()=>matches[0].key});
   else if(matches.length>1&&valid){
    const select=node('select');select.setAttribute('aria-label','مطابقة الطالب في الصف '+(idx+1));select.add(new Option('لا تربط هذا الصف',''));
    const suffixes=matches.map(st=>String(st.student_no||'').slice(-4));
    if(suffixes.every(Boolean)&&new Set(suffixes).size===matches.length){
     for(const [i,st] of matches.entries())select.add(new Option(st.name+' / آخر أرقام الرقم المدرسي: '+suffixes[i],st.key));
     inner.append(explain('الاسم والصف والفصل متطابقة لأكثر من طالب. اختر فقط إذا عرفت رقم الطالب الصحيح.'),select);
     choices.push({row,chosen:()=>select.value});
     select.addEventListener('change',()=>updateSummary(true));
    }else inner.append(explain('لا يمكن تمييز الطلاب المتشابهين بأرقامهم المدرسية. لن يُحفظ هذا الصف.'));
   }else inner.append(explain(valid?'لم نجد تطابقًا بالاسم والصف والفصل. راجع دليل الطلاب ثم حاول من جديد.':'التاريخ في هذا الصف غير واضح أو غير صالح هجريًا.'));
   list.append(wrap);
  }
  const actions=node('div');actions.className='row';
  const overview=explain('');overview.setAttribute('role','status');overview.id='docsBehaviorPdfSummary';
  const confirmPartial=node('input');confirmPartial.type='checkbox';confirmPartial.id='docsBehaviorPdfPartial';
  const partialLabel=node('label');partialLabel.htmlFor=confirmPartial.id;
  partialLabel.append(confirmPartial,document.createTextNode(' أفهم أن الصفوف التي تحتاج مراجعة لن تُحفظ.'));
  confirmPartial.addEventListener('change',()=>updateSummary());
  function selection(){
   const roster=liveRoster();
   const records=choices.flatMap(x=>{
    const studentId=x.chosen();return studentId&&api.behaviorPdfMatches(x.row,roster).some(s=>s.key===studentId)?[{studentId,row:x.row}]:[];
   });
   const seen=new Set(duplicates);
   const repeats=records.filter(({studentId,row})=>{const id=api.behaviorPdfFingerprint(studentId,{...row,date:validDate(row.date)});if(seen.has(id))return true;seen.add(id);return false}).length;
   return {records,omitted:input.length-records.length,repeats};
  }
  function updateSummary(reset=false){
   if(reset)confirmPartial.checked=false;
   const {records,omitted,repeats}=selection();
   overview.textContent='صفوف مطابقة أو محددة: '+records.length+' · مكررة لن تُنشأ: '+repeats+' · ستبقى خارج الحفظ: '+omitted+' · الإجمالي: '+input.length+'.'+(omitted?' الأنواع في الكشف قبل المراجعة (غير مطابق: '+unknown+'، تطابق متعدد: '+ambiguous+'، تاريخ غير صالح: '+wrongDate+').':'');
   partialLabel.hidden=!omitted||!records.length;
   create.disabled=!rosterReady||!records.length||(omitted>0&&!confirmPartial.checked);
  }
  const create=btn('إنشاء المسودات وفتح الأولى',async()=>{
   if(!unlocked()||busy)return;
   const {records,omitted}=selection();
   if(!rosterReady||!records.length||(omitted&&!confirmPartial.checked)){updateSummary(true);show('راجع المطابقة وأكد الصفوف المستبعدة قبل المتابعة.');return;}
   setBusy(true);create.disabled=true;
   try{
    const result=await repo().create(records,{confirmed:true});
    if(!unlocked())return;
    if(!result.added.length){await openList('لم تُنشأ مسودات جديدة · مكرر '+result.skipped+' · لم يُستورد '+omitted+' · الإجمالي '+input.length+'.');return;}
    drafts=await repo().list();
    if(unlocked())openDraft(result.added[0], 'تم إنشاء '+result.added.length+' مسودة · مكرر '+result.skipped+' · لم يُستورد '+omitted+' · الإجمالي '+input.length+'.');
   }catch(e){show(e.message||'تعذر حفظ المسودات.');}
   finally{setBusy(false);if(create.isConnected)updateSummary()}
  },true);
  actions.append(create,btn('إلغاء المعاينة',()=>{if(!busy)void openList();}));list.prepend(overview,partialLabel,actions);body.append(list);
  updateSummary();

 }
 function openDraft(d,message=''){
  if(!unlocked())return;
  if(!liveRoster().length){void ensureRoster().then(()=>{if(unlocked())openDraft(d,message);},e=>show(e.message));return;}
  activeEdit=d;dirty=false;body.replaceChildren();show(message);
  const box=section(),form=node('form'),fields={};
  box.append(heading('مسودة · '+d.row.name),explain('الصف: '+d.row.grade+' · الفصل: '+d.row.classroom+' · صف الكشف: '+d.row.serial));
  form.style.cssText='display:grid;gap:.65rem';
  for(const [key,label] of api.behaviorPdfColumns.filter(([k])=>!['serial','name','grade','classroom'].includes(k))){
   const group=node('label',label),entry=node(['description','action','notes'].includes(key)?'textarea':'input');entry.maxLength=1700;
   entry.style.cssText='display:block;width:100%;box-sizing:border-box';
   if(entry.tagName==='TEXTAREA')entry.rows=3;
   entry.value=d.row[key]||'';entry.oninput=()=>{dirty=true;};
   group.append(entry);form.append(group);fields[key]=entry;
  }
  form.onsubmit=e=>e.preventDefault();
  const save=async next=>{
   if(!unlocked()||busy||activeEdit?.id!==d.id)return;
   setBusy(true);for(const b of actions.querySelectorAll('button'))b.disabled=true;
   try{
    const saved=await repo().save(d.id,d.revision,Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value])),{reviewed:next});
    if(!unlocked())return;
    dirty=false;drafts=drafts.map(x=>x.id===saved.id?saved:x);
    if(next){const i=drafts.findIndex(x=>x.id===saved.id);const pending=[...drafts.slice(i+1),...drafts.slice(0,i)].find(x=>!x.reviewed&&(!onlyStudent||x.studentId===onlyStudent));
     if(pending){openDraft(pending,'حُفظت المسودة السابقة. هذه المسودة التالية.');return;}
     await openList('حُفظت المراجعة. تظل السجلات مسودات ولم تُعتمد.');return;}
    openDraft(saved,'حُفظت المسودة. لم تُعتمد.');
   }catch(e){show(e.message||'تعذّر حفظ المسودة.');}
   finally{setBusy(false);for(const b of actions.querySelectorAll('button'))b.disabled=false;}
  };
  const actions=node('div');actions.className='row';
  actions.append(btn('حفظ والمراجعة التالية',()=>void save(true),true),btn('حفظ المسودة',()=>void save(false)),btn('العودة إلى المسودات',()=>{if(!busy&&(!dirty||confirm('ترجع للقائمة بدون حفظ التعديل؟')))void openList();}));
  box.append(form,actions);body.append(box);
 }
 void allowUnlocked();
}
