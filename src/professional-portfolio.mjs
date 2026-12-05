const professionalDomains=['التخطيط والإدارة','البرامج والمبادرات','الانضباط والمواظبة','الرعاية والمتابعة','التحصيل الدراسي','اللجان والتواصل','الشواهد والتوثيق','أعمال أخرى'];
const professionalTypes=new Map([
 ['plan_tasks',0],['programs',1],['attendance',2],['interviews',3],['counseling_cases',3],['referrals',3],['committees',5],
 ['reports',0],['initiatives',1],['behavior',2],['achievement',4],['outgoing_messages',5],['evidences',6],
 ['خطة التوجيه الطلابي',0],['سجل العمل اليومي',0],['التقارير الإرشادية',0],['برامج الوزارة',1],['المبادرات',1],['الحضور والاستبانات',1],['تقرير التنفيذ',1],['البرامج والأعمال',1],
 ['جلسة فردية',3],['سجل الانضباط',2],['الغياب والتأخر',2],['المخالفات السلوكية',2],['السلوك الإيجابي',2],['المواظبة',2],['سجل الانضباط المدرسي',2],['سجل حصر الغياب والتأخير',2],
 ['فتح الحالة الفردية',3],['الجلسات الفردية',3],['الجلسات الجماعية',3],['الخطة العلاجية',3],['الإغلاق والمتابعة',3],['الإحالات',3],['الحالات الطارئة',3],['الحالات والمتابعة',3],['المقابلات والاستشارات',3],
 ['تحليل النتائج',4],['الضعف الدراسي',4],['خطة الدعم',4],['لجنة التوجيه الطلابي',5],['مجلس الطلاب',5],['المراسلات',5],['الشواهد والتوثيق',6]]);

function professionalDomain(row){
 return professionalTypes.get(row.accountSourceTable)??professionalTypes.get(row.kind)??7;
}

function professionalSafeCount(count){
 return count===0?'0':count<5?'أقل من 5':String(Math.floor(count/5)*5)+'+';
}

/* Public report returns only fixed labels and aggregate counts, never record content. */
export function buildProfessionalPortfolio(rows,classify,{signedIn=false,indexReady=false}={}){
 if(!signedIn)return {coverage:'unavailable',groups:[],total:null,completed:null};
 const groups=professionalDomains.map(label=>({label,total:0,completed:0}));
 for(const row of rows){
  if(!row||row.kind==='ملف الإنجاز')continue;
  const g=groups[professionalDomain(row)];
  const status=classify(row.status);g.total++;
  if(status==='done'||status==='approved')g.completed++;
 }
 const total=groups.reduce((n,g)=>n+g.total,0),completed=groups.reduce((n,g)=>n+g.completed,0);
 return {coverage:indexReady?'indexed':'partial',total:professionalSafeCount(total),completed:professionalSafeCount(completed),groups:groups.map(g=>({label:g.label,total:professionalSafeCount(g.total),completed:professionalSafeCount(g.completed)}))};
}

export function buildProfessionalHighlights(rows,{selectedKeys=[],max=8}={}){
 const selected=new Set((selectedKeys||[]).map(value=>String(value)));
 const keysOf=row=>{
  const id=String(row?.source_record_id||row?.id||'');
  const keys=[id];
  if(row?.source_table&&id)keys.push('guidance:'+row.source_table+':'+id);
  if(row?.accountSourceTable&&row.accountSourceTable!=='local'&&id)keys.push('a4:'+id);
  return keys;
 };
 const evidenceCount=row=>{
  const fields=row?.fields&&typeof row.fields==='object'?row.fields:{};
  return (Array.isArray(row?.photos)?row.photos.length:0)+(Array.isArray(row?.evidence)?row.evidence.length:0)+Object.values(fields).filter(value=>typeof value==='string'&&/^data:image\//.test(value)).length;
 };
 return rows.filter(row=>keysOf(row).some(key=>selected.has(key))||selected.has(String(row?.id||''))).slice(0,max).map(row=>{
  const linked=Boolean(row?.studentKey||row?.student_key||row?.studentName||row?.student_name||row?.linked);
  const title=linked?(professionalTypes.has(row?.kind)?row.kind:'عمل موثق'):String(row?.title||row?.kind||'عمل موثق').slice(0,160);
  return {title,kind:String(row?.kind||row?.accountSourceTable||'عمل توجيهي').slice(0,100),date:String(row?.hijriDate||row?.date_hijri||row?.date_text||'غير محدد').slice(0,60),status:String(row?.status||'غير محدد').slice(0,40),evidence:evidenceCount(row),linked};
 });
}

function termPortfolioEvidence(row){
 // Evidence indicators are not a file-integrity or availability check.
 const records=[row,row.localRecord].filter(value=>value&&typeof value==='object');
 for(const record of records){
  const payload=record.payload||{};
  const files=[record.photos,record.attachments,record.evidence,payload.attachments,payload.photos,payload.evidence];
  const fields=[record.fields,payload.form_fields].filter(value=>value&&typeof value==='object');
  const hasItem=value=>typeof value==='string'?Boolean(value.trim()):Boolean(value&&typeof value==='object'&&Object.keys(value).length);
  if(Number(record.has_evidence)>0||files.some(value=>Array.isArray(value)&&value.some(hasItem))||
     fields.some(group=>Object.values(group).some(value=>typeof value==='string'&&/^data:(?:image\/|application\/pdf;)/i.test(value))))return true;
 }
 if(row.has_evidence===0||row.accountSourceTable==='local')return false;
 // A partial payload or local copy cannot prove that remote evidence is absent.
 return null;
}

export function termPortfolioDetails(row,plan={}){
 const fields=row.fields||row.payload?.form_fields||{};
 const read=(...keys)=>{
  const value=keys.map(key=>fields[key]).find(item=>typeof item==='string'&&item.trim());
  return value?.trim().slice(0,420)||'';
 };
 const observation=read('وش لاحظت','الملاحظة','الملاحظات','الوضع قبل التدخل','وصف الحاجة','سبب التنفيذ','سبب اختيار البرنامج','needs','observation');
 const goal=read('الهدف','الهدف التربوي','أهداف البرنامج','الأهداف','goals','goal')||String(plan.goal||'').trim().slice(0,420);
 const action=read('الإجراء','الإجراءات','ما تم تنفيذه','العمل المنفذ','آلية التنفيذ','خطوات التنفيذ','الأعمال المنفذة','تفاصيل البرنامج','action','actions','implementation')||
  (plan.status==='approved'?String(plan.action||'').trim().slice(0,420):'');
 const result=read('النتيجة','النتائج','النتائج الفعلية','المخرجات','نتيجة المتابعة','result','results')||
  (plan.status==='approved'?String(plan.result||'').trim().slice(0,420):'');
 return {observation,goal,action,result,evidence:termPortfolioEvidence(row)};
}

export function buildTermPortfolio(rows,{period,normalizeDate,classify,followups,linkKey,indexReady=false,measurementReady=true}){
 const groups=professionalDomains.map(label=>({label,entries:[]}));
 const entries=[],undated=[];
 for(const row of rows){
  if(!row||row.kind==='ملف الإنجاز')continue;
  const date=normalizeDate(row.date_text||row.date_hijri||row.hijriDate||(row.accountSourceTable==='local'&&!row.sourceA4&&!row.accountOrigin&&!row.recoveredAt?row.created:''));
  const hasDay=date.length===10;
  if(!hasDay)undated.push(row);
  if(period.start&&(!hasDay||date<period.start||date>period.end))continue;
  const domain=professionalDomain(row),status=classify(row.status);
  const plan=followups.get(linkKey(row));
  const details=termPortfolioDetails(row,plan);
  const completed=status==='done'||status==='approved';
  const measurement=plan?.status==='approved'&&String(plan.metric||'').trim()&&
   Number.isFinite(plan.before)&&Number.isFinite(plan.after)?{label:plan.metric,before:plan.before,after:plan.after}:null;
  const planTask=row.accountSourceTable==='plan_tasks';
  const review=[];
  if(!hasDay)review.push('يحتاج تاريخ تنفيذ كامل');
  if(completed&&details.evidence===false)review.push('لم يظهر شاهد مرفق');
  if(completed&&details.evidence===null)review.push('يحتاج مراجعة الشواهد من الأصل');
  if(completed&&domain===1&&measurementReady&&!measurement)review.push('لم يُسجّل قياس أثر معتمد');
  if(completed&&domain===1&&row.accountSourceTable==='local'&&(!details.goal||!details.action))review.push('تحتاج بيانات التنفيذ إلى مراجعة');
  if(plan&&plan.status!=='approved'&&Number.isFinite(plan.before)&&!Number.isFinite(plan.after))review.push('القياس البعدي قيد الاستكمال');
  const entry={row,date,domain,status,completed,measurement,planTask,details,plan,review};
  entries.push(entry);groups[domain].entries.push(entry);
 }
 const completed=entries.filter(entry=>entry.completed);
 const evidence=entries.filter(entry=>entry.details.evidence===true);
 const measured=entries.filter(entry=>entry.measurement);
 const plan=entries.filter(entry=>entry.planTask&&!['unknown','archived'].includes(entry.status));
 const rank=entry=>Number(Boolean(entry.measurement))*4+Number(entry.details.evidence===true)*2+Number(Boolean(entry.details.action));
 const highlights=completed.slice().sort((a,b)=>rank(b)-rank(a)||b.date.localeCompare(a.date)).slice(0,3);
 return {period,indexReady,measurementReady,entries,groups,undated,completed,evidence,measured,plan,highlights,review:entries.filter(entry=>entry.review.length)};
}

// The printable view receives fixed domain labels and aggregate ranges only.
export function buildTermPortfolioShare(model){
 const safe=professionalSafeCount;
 // Exact filter dates can reveal details about a small group. Only a known term label
 // or a generic range label reaches the share payload, never a private date or label.
 const periodKey=['1447-2','1448-1','custom','all'].includes(model.period.key)?model.period.key:'all';
 const groups=model.groups.map(({entries},index)=>{
  const documentedCount=entries.filter(entry=>entry.completed&&entry.details.evidence===true).length;
  const measuredCount=entries.filter(entry=>entry.completed&&entry.measurement).length;
  return {label:professionalDomains[index],total:safe(entries.length),completed:safe(entries.filter(entry=>entry.completed).length),
   documented:safe(documentedCount),documentedCount,measuredCount};
 });
 // Only publish enough aggregated works to avoid implying the outcome of an individual.
 const highlights=groups.filter(group=>group.documentedCount>=5)
  .sort((a,b)=>Number(b.measuredCount>=5)-Number(a.measuredCount>=5)||b.documentedCount-a.documentedCount)
  .slice(0,3).map(group=>({label:group.label,documented:group.documented,
   measured:model.measurementReady&&group.measuredCount>=5?safe(group.measuredCount):null}));
 return {
  period:{key:periodKey,start:'',end:''},
  indexReady:model.indexReady===true,
  total:safe(model.entries.length),
  completed:safe(model.completed.length),
  evidence:safe(model.evidence.length),
  measured:model.measurementReady?safe(model.measured.length):'غير متاح',
  planTotal:safe(model.plan.length),
  planCompleted:safe(model.plan.filter(entry=>entry.completed).length),
  groups:groups.map(({label,total,completed,documented})=>({label,total,completed,documented})),
  highlights
 };
}

// Local, non-student images are only candidates; none are part of the public summary.
export function termPortfolioPublicEvidence(entry){
 if(!entry?.completed||![0,1,5,6].includes(entry.domain))return [];
 const row=entry.row||{};
 const records=[row,row.localRecord].filter(Boolean);
 if(entry.plan?.studentKey||entry.plan?.studentName||records.some(value=>
  value.student_key||value.studentKey||value.student_name||value.studentName||value.source_student_name||
  value.linked||value.source_student_id||value.studentId||value.student_no||value.payload?.student_id||value.payload?.studentId||value.payload?.student_key||
  value.payload?.student_name||value.payload?.student_no||value.payload?.student||(value.studentKeys?.length>0)||(value.student_keys?.length>0)||(value.payload?.students?.length>0)))return [];
 if(records.some(value=>[value.fields,value.payload?.form_fields].some(fields=>Object.entries(fields||{}).some(([k,v])=>
  /(?:اسم|رقم|هوية|معرف)\s*(?:الطالب|الطالبة|ولي الأمر)|^student(?:_|[A-Z])|^guardian(?:_|[A-Z])/u.test(k)&&typeof v!=='object'&&String(v??'').trim()!==''))))return [];
 const formats=/^data:image\/(?:png|jpeg|webp);base64,[a-z\d+/]+={0,2}$/i;
 const seen=new Set(),items=[];
 for(const item of records){
  for(const candidate of [...(Array.isArray(item.photos)?item.photos:[]),...(Array.isArray(item.attachments)?item.attachments:[])]){
   const value=typeof candidate==='string'?candidate:candidate?.data_url||candidate?.dataUrl||candidate?.url||'';
   if(typeof value!=='string'||value.length>7000000||!formats.test(value)||seen.has(value))continue;
   seen.add(value);items.push({domain:professionalDomains[entry.domain],image:value});
   if(items.length>=3)return items;
  }
 }
 return items;
}
