// Deliberately limited to work relationships and scheduling. Never copy notes or other record content.
const workdayKeys={
 link:/^(?:مرجع مهمة الخطة|معرف مهمة الخطة|plan_task_id|plan_task_ref|plan_task_reference)$/u,
 week:/^(?:الاسبوع|الاسبوع التنفيذي|اسبوع التنفيذ|رقم الاسبوع|week|week_number|implementation_week)$/u,
 period:/^(?:الفترة|فترة التنفيذ|الفترة الزمنية|period|execution_period|implementation_period)$/u,
 term:/^(?:الفصل الدراسي|term|academic_term)$/u,
 weekStart:/^(?:بداية الاسبوع الهجري|week_start_hijri)$/u,
 weekEnd:/^(?:نهاية الاسبوع الهجري|week_end_hijri)$/u,
 year:/^(?:العام الدراسي|السنة الدراسية|academic_year|year)$/u,
 date:/^(?:موعد التنفيذ حسب الخطة \(هجري\)|موعد التنفيذ الهجري|موعد التنفيذ|تاريخ التنفيذ الهجري|تاريخ التنفيذ|تاريخ الاستحقاق الهجري|تاريخ الاستحقاق|الموعد النهائي الهجري|الموعد النهائي الاصلي|الموعد النهائي|due_date|due_hijri)$/u
};
function workdayWords(value){
 return String(value??'').normalize('NFKC').replace(/[\u064b-\u065f\u0670ـ]/gu,'')
  .replace(/[أإآٱ]/gu,'ا').replace(/[ى]/gu,'ي')
  .replace(/[٠-٩۰-۹]/gu,c=>String(c.charCodeAt(0)-(c<='٩'?0x660:0x6f0)))
  .replace(/\s+/gu,' ').trim().toLowerCase();
}
export function workdayMetadata(fields){
 const out={};
 for(const [key,value] of Object.entries(fields||{})){
  if(!['string','number'].includes(typeof value))continue;
  const v=String(value).trim();if(!v||v.length>70)continue;
  const label=workdayWords(key).replace(/^duedate$/u,'due_date');
  for(const [slot,pattern] of Object.entries(workdayKeys)){
   if(!pattern.test(label))continue;
   if(slot==='link'){
    if(/^[a-z\d_-]{1,180}$/i.test(v))out.link=out.link&&out.link!==v?'!':v;
   }else if(!out[slot])out[slot]=v;
  }
 }
 return out;
}
const workdayOrdinals=['اول','ثاني','ثالث','رابع','خامس','سادس','سابع','ثامن','تاسع','عاشر'];
function workdayPeriodKey(value){
 let s=workdayWords(value).replace(/^(?:الاسبوع|اسبوع|الفترة|فترة|الفصل الدراسي|week|period|term)\s*[:\-]?\s*/u,'');
 if(/^\d{1,2}$/u.test(s))return String(Number(s));
 s=s.replace(/^(?:ال|رقم\s+)/u,'').replace(/(?:ة|ه)$/u,'');
 const order=workdayOrdinals.indexOf(s==='اولي'?'اول':s);
 return order>=0?String(order+1):s;
}
export function workdayTiming(metadata,title){
 const out={};
 for(const slot of ['week','period','term','year']){
  if(metadata[slot])out[slot]=workdayPeriodKey(metadata[slot]);
 }
 for(const slot of ['weekStart','weekEnd']){
  const date=workdayWords(metadata[slot]).match(/^(14\d{2})[-/](\d{1,2})[-/](\d{1,2})(?:\s*ه)?$/u);
  if(date)out[slot]=date[1]+'/'+date[2].padStart(2,'0')+'/'+date[3].padStart(2,'0');
 }
 // Recognize only explicit scheduling labels in a title, not its leading serial number.
 const ordinal='(?:\\d{1,2}|الاول(?:ي)?|الثاني(?:ة)?|الثالث(?:ة)?|الرابع(?:ة)?|الخامس(?:ة)?|السادس(?:ة)?|السابع(?:ة)?|الثامن(?:ة)?|التاسع(?:ة)?|العاشر(?:ة)?)';
 for(const [slot,label] of [['week','الاسبوع'],['period','الفترة'],['term','الفصل الدراسي']]){
  const mention=workdayWords(title).match(new RegExp('(?:^|[^\\p{L}\\p{N}])'+label+'\\s*[:\\-]?\\s*('+ordinal+')(?=$|[^\\p{L}\\p{N}])','u'));
  if(mention){
   const key=workdayPeriodKey(mention[1]);
   out[slot]=out[slot]&&out[slot]!==key?'!':key;
  }
 }
 return out;
}

// Settings on the workday board are separate from original records and from follow-ups.
export function parseWorkdaySchedule(input){
 const value=workdayWords(input?.due);
 const rawWeek=workdayWords(input?.week);
 const parsed=value.match(/^(14\d{2})[/-](\d{1,2})[/-](\d{1,2})$/u);
 if(value&&(!parsed||Number(parsed[2])<1||Number(parsed[2])>12||Number(parsed[3])<1||Number(parsed[3])>30))
  throw Error('أدخل موعدًا هجريًا بصيغة 1448/06/15، أو اتركه فارغًا.');
 if(rawWeek&&(!/^\d{1,2}$/u.test(rawWeek)||Number(rawWeek)<1||Number(rawWeek)>53))
  throw Error('رقم الأسبوع من 1 إلى 53، أو اتركه فارغًا.');
 return {due:parsed?[parsed[1],parsed[2].padStart(2,'0'),parsed[3].padStart(2,'0')].join('/'):'',week:rawWeek?String(Number(rawWeek)):''};
}

// Use the same baseline as the editor. Applying these rules never saves or changes a status.
export function workRecordBasics({title,date,school,fields={},required=[],program=false}){
 const issues=[],clean=v=>String(v||'').trim();
 const content=Object.values(fields).filter(v=>clean(v).length>=3);
 if(clean(title).length<4)issues.push('أكمل عنوان السجل');
 if(!clean(date))issues.push('أدخل تاريخ السجل');
 if(!clean(school))issues.push('أدخل اسم المدرسة');
 if(!content.length)issues.push('أدخل تفاصيل السجل');
 else if(!content.some(v=>clean(v).length>=20))issues.push('أضف وصفًا كافيًا للإجراءات أو النتائج');
 const essential=required.map(f=>f.split('|')[0]).filter(f=>!program&&/اسم الطالب|اسم البرنامج|موضوع الجلسة|سبب الإحالة|وصف الحالة|الإجراءات المتخذة|العمل المسجل|الأعمال المنفذة|مجريات الجلسة|الأهداف|النتائج الفعلية|موضوع العمل|الواقعة/.test(f));
 for(const f of essential)if(!clean(fields[f]))issues.push('حقل يحتاج استكمالًا: '+f);
 if(program&&!clean(fields['ما تم تنفيذه']))issues.push('اكتب ما تم تنفيذه');
 return {issues,canComplete:issues.length===0};
}
export function workReadinessIssues(record,{status,school,required,program=false,compactProgram=program,minutes=false}) {
 // A partial account index, approved document or archived record is not a finding.
 if(!record||!record.fields||typeof record.fields!=='object'||Array.isArray(record.fields)||!Array.isArray(required)||!required.length||['archived','approved'].includes(status))return null;
 const fields={...record.fields};
 if(compactProgram&&!String(fields['ما تم تنفيذه']||'').trim())fields['ما تم تنفيذه']=fields['آلية التنفيذ']||fields['الأعمال المنفذة']||'';
 const checks=workRecordBasics({title:record.title,date:record.hijriDate||(compactProgram?fields['تاريخ التنفيذ الهجري']:''),school:school||record.school,fields,required,program:compactProgram}).issues;
 const has=items=>Array.isArray(items)&&items.some(x=>typeof x==='string'?Boolean(x.trim()):!!(x&&typeof x==='object'&&(x.path||x.url||x.data||x.id||x.file||x.blob)));
 const hasProof=[record.photos,record.evidence,record.attachments,record.recoveryFiles].some(has)
  ||Object.entries(fields).some(([k,v])=>/شاهد|مرفق|توثيق/u.test(k)&&typeof v==='string'&&/^data:image\//u.test(v));
 if(program&&status==='done'&&!hasProof)checks.push('أرفق شاهدًا للتنفيذ');
 // Do not assume every template needs signatures or that a blank signer row is mandatory.
 if(minutes&&status==='done'&&Array.isArray(record.signers)&&record.signers.some(s=>s?.name?.trim?.()&&s?.role?.trim?.()&&!String(s.signatureUrl||s.signature||s.signatureText||'').trim())){
  if(!record.signature||record.signers.length>1)checks.push('أكمل توقيع أحد الموقّعين المحددين');
 }
 return [...new Set(checks)];
}
