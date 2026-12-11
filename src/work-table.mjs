export const WORK_TABLE_FIELDS=Object.freeze({
 term:{label:'الفصل الدراسي',ops:['is','is-not','empty']},
 section:{label:'تقسيم المستندات',ops:['is','is-not','empty']},
 kind:{label:'نوع العمل',ops:['is','is-not','empty']},
 status:{label:'الحالة',ops:['is','is-not','empty']},
 date:{label:'التاريخ الهجري',ops:['is','before','after','empty']},
 source:{label:'مصدر السجل',ops:['is','is-not']},
 linked:{label:'الارتباط بملف طالب',ops:['is','is-not']}
});
export const WORK_TABLE_OPS=Object.freeze({is:'يعرض','is-not':'يستبعد',before:'قبل',after:'بعد',empty:'بدون قيمة','one-of':'اختيارات العمود'});
const WORK_TABLE_MAX_PICKED=500;
export const WORK_TABLE_BATCH_LIMIT=1000;
function workTableRuleActive(rule){return rule.op==='empty'||(rule.op==='one-of'?Boolean(rule.values?.length):Boolean(rule.value));}
function workFieldDefinition(field,columns,unknown=false){
 if(Object.hasOwn(WORK_TABLE_FIELDS,field))return WORK_TABLE_FIELDS[field];
 const custom=columns?.custom?.find(c=>c.id===field&&!c.archived);
 if(custom)return {...custom,ops:['is','is-not','empty',...(['date','number'].includes(custom.type)?['before','after']:[])]};
 if(unknown&&workColumnId(field))return {label:'عمود مخصص',ops:['is','is-not','empty','before','after']};
 return null;
}
function workFieldValues(row,field,columns){
 if(!workColumnId(field))return [String(row[field]??'').trim()];
 const custom=workFieldDefinition(field,columns);if(!custom)return [''];
 const value=workColumnValue(custom.type,row.properties?.[field]);
 return custom.type==='multi'?(value?JSON.parse(value):['']):[value];
}
function workFieldLabel(row,field,value,columns){
 const type=workFieldDefinition(field,columns)?.type;
 if(!value)return field==='date'||type==='date'?'بدون تاريخ':field==='term'?'فصل دراسي غير محدد':type==='check'?'غير مؤشّر':'غير محدد';
 if(field==='date'||type==='date')return value.replaceAll('-','/')+' هـ';
 if(type==='check')return 'مؤشّر';
 return String(row.labels?.[field]||value);
}
export function workTableAvailableValues(rows,field,columns){
 if(!workFieldDefinition(field,columns))return [];
 const result=new Map();
 for(const row of rows)for(const value of new Set(workFieldValues(row,field,columns))){
  const old=result.get(value);
  if(old)old.count++;else result.set(value,{value,label:workFieldLabel(row,field,value,columns),count:1});
 }
 return [...result.values()].sort((a,b)=>{
  if(!a.value)return b.value?1:0;if(!b.value)return -1;
  const type=workFieldDefinition(field,columns)?.type;
  return field==='date'||type==='date'?b.value.localeCompare(a.value):type==='number'?Number(a.value)-Number(b.value):a.label.localeCompare(b.label,'ar');
 });
}
export function workTableDefaults(){
 return {match:'all',rules:['term','kind','status'].map(field=>({field,op:'is',value:''}))};
}
export function workTableDate(value){
 const s=String(value??'').trim().replace(/[٠-٩]/g,ch=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch)));
 const m=s.match(/^(14\d\d)[/-](\d{1,2})[/-](\d{1,2})(?:\s*هـ)?$/);
 if(!m||+m[2]<1||+m[2]>12||+m[3]<1||+m[3]>30)return '';
 return m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');
}
export function workTableNormalize(input){
 const rules=[];
 for(const r of Array.isArray(input?.rules)?input.rules.slice(0,16):[]){
  if(!r)continue;
  const f=workFieldDefinition(r.field,null,true);if(!f)continue;
  const op=r.op==='one-of'||f.ops.includes(r.op)?r.op:f.ops[0];
  if(op==='one-of'){
   const clean=(Array.isArray(r.values)?r.values:[]).slice(0,WORK_TABLE_MAX_PICKED).filter(x=>typeof x==='string');
   const values=[...new Set(clean.flatMap(value=>{
    const cleanValue=value.trim().slice(0,workColumnId(r.field)?400:180);
    if(r.field!=='date'||!cleanValue)return [cleanValue];
    const date=workTableDate(cleanValue);return date?[date]:[];
   }))];
   rules.push({field:r.field,op,value:'',values});continue;
  }
  const value=op==='empty'?'':r.field==='date'?workTableDate(r.value):String(r.value??'').trim().slice(0,workColumnId(r.field)?400:180);
  rules.push({field:r.field,op,value});
 }
 const view={match:input?.match==='any'?'any':'all',rules};
 const validField=f=>f==='title'||Object.hasOwn(WORK_TABLE_FIELDS,f)||workColumnId(f);
 if(Array.isArray(input?.sorts)){
  const seen=new Set();
  view.sorts=input.sorts.slice(0,3).filter(s=>s&&validField(s.field)&&!seen.has(s.field)&&seen.add(s.field)).map(s=>({field:s.field,dir:s.dir==='desc'?'desc':'asc'}));
 }
 if(input?.groupBy&&validField(input.groupBy)&&input.groupBy!=='title')view.groupBy=input.groupBy;
 if(Array.isArray(input?.shown))view.shown=[...new Set(input.shown.filter(f=>['title','kind','date','status'].includes(f)||workColumnId(f)))].slice(0,16);
 return view;
}
const workTableText=s=>String(s??'').normalize('NFKC').replace(/[\u064b-\u065f\u0670\u0640]/g,'').replace(/[أإآ]/g,'ا').toLocaleLowerCase('ar').trim();
export function workTableFilter(rows,config,search='',columns){
 const c=workTableNormalize(config),rules=c.rules.filter(r=>workTableRuleActive(r)&&workFieldDefinition(r.field,columns)),needle=workTableText(search);
 const meets=(row,rule)=>{
  const values=workFieldValues(row,rule.field,columns),type=workFieldDefinition(rule.field,columns)?.type;
  const target=type==='date'?workTableDate(rule.value):type==='number'?workColumnValue('number',rule.value):rule.value;
  if(rule.op==='empty')return values.every(v=>!v);
  if(rule.op==='one-of')return values.some(v=>rule.values.includes(v));
  if(rule.op==='is')return values.includes(target);
  if(rule.op==='is-not')return !values.includes(target);
  if(!target)return false;
  return values.some(v=>v&&(rule.op==='before'?(type==='number'?Number(v)<Number(target):v<target):(type==='number'?Number(v)>Number(target):v>target)));
 };
 return rows.filter(row=>(!needle||workTableText(row.title).includes(needle))&&(!rules.length||(c.match==='any'?rules.some(r=>meets(row,r)):rules.every(r=>meets(row,r)))));
}
export function workTableSortRows(rows,state,columns){
 const sorts=(state?.sorts||[]).filter(s=>s.field==='title'||workFieldDefinition(s.field,columns));
 if(!sorts.length)return rows;
 const sortValues=(r,f)=>workFieldValues(r,f,columns).filter(Boolean).sort((a,b)=>a.localeCompare(b,'ar',{numeric:true})).join('، ');
 return [...rows].sort((a,b)=>{
  for(const {field,dir} of sorts){
   const av=sortValues(a,field),bv=sortValues(b,field);
   if(!av&&bv)return 1;if(av&&!bv)return -1;if(!av&&!bv)continue;
   const type=workFieldDefinition(field,columns)?.type,n=type==='number'?Number(av)-Number(bv):workFieldLabel(a,field,av,columns).localeCompare(workFieldLabel(b,field,bv,columns),'ar',{numeric:true});
   if(n)return (dir==='desc'?-1:1)*n;
  }
  return 0;
 });
}
export function workTableGroupRows(rows,field,columns){
 if(!workFieldDefinition(field,columns))return [{id:'',label:'',rows}];
 const groups=new Map();
 for(const row of rows){
  const values=workFieldValues(row,field,columns).sort((a,b)=>a.localeCompare(b,'ar'));
  const id=JSON.stringify(values),label=values.map(v=>workFieldLabel(row,field,v,columns)).join('، ');
  if(!groups.has(id))groups.set(id,{id,label,rows:[]});
  groups.get(id).rows.push(row);
 }
 return [...groups.values()];
}
export function workTableShownColumns(columns,shown){
 if(!Array.isArray(shown))return columns;
 return {builtins:Object.fromEntries(Object.entries(columns.builtins).map(([id,c])=>[id,{...c,hidden:id!=='title'&&!shown.includes(id)}])),custom:columns.custom.map(c=>({...c,hidden:!shown.includes(c.id)}))};
}
const workStarterViews=[
 {id:'d0c50001',name:'كل الأعمال',...workTableDefaults()},
 {id:'d0c50002',name:'أعمال مرتبطة بالطلاب',rules:[{field:'linked',op:'is',value:'linked'}]},
 {id:'d0c50003',name:'الخطط والبرامج',rules:[{field:'section',op:'is',value:'plans'}]}
];
export function workTableSaved(input){
 return (Array.isArray(input)?input:[]).slice(0,20).filter(v=>v&&typeof v.id==='string'&&/^[a-f0-9-]{8,50}$/.test(v.id)&&typeof v.name==='string'&&v.name.trim()).map(v=>({id:v.id,name:v.name.trim().slice(0,55),...workTableNormalize(v)}));
}
export const WORK_COLUMN_TYPES=Object.freeze({text:'نص',number:'رقم',date:'تاريخ هجري',choice:'تحديد',multi:'تحديد متعدد',status:'الحالة',check:'مربع اختيار',person:'شخص',url:'رابط',email:'بريد إلكتروني',phone:'هاتف'});
export const WORK_COLUMN_COLORS=Object.freeze({default:'لون الموقع',sand:'رملي',plum:'بنفسجي',sage:'أخضر',rose:'وردي'});
export const WORK_COLUMN_FONTS=Object.freeze({regular:'عادي',bold:'غامق',italic:'مائل'});
const WORK_BUILTIN_COLUMNS=Object.freeze({title:'العمل',kind:'النوع',date:'التاريخ الهجري',status:'الحالة'});
const workColumnId=id=>typeof id==='string'&&/^col-[a-f0-9-]{36}$/.test(id);
export function workColumnConfig(input){
 const builtins={},custom=[],seen=new Set();
 const style=c=>({label:typeof c?.label==='string'?c.label.trim().slice(0,50):'',color:Object.hasOwn(WORK_COLUMN_COLORS,c?.color)?c.color:'default',font:Object.hasOwn(WORK_COLUMN_FONTS,c?.font)?c.font:'regular'});
 for(const [id,label] of Object.entries(WORK_BUILTIN_COLUMNS)){
  const c=style(input?.builtins?.[id]);builtins[id]={...c,label:c.label||label,hidden:id!=='title'&&input?.builtins?.[id]?.hidden===true};
 }
 for(const item of Array.isArray(input?.custom)?input.custom.slice(0,12):[]){
  if(!workColumnId(item?.id)||seen.has(item.id)||!Object.hasOwn(WORK_COLUMN_TYPES,item.type))continue;
  const c=style(item);if(!c.label)continue;seen.add(item.id);
  const options=[...new Set((Array.isArray(item.options)?item.options:[]).slice(0,24).filter(x=>typeof x==='string').map(x=>x.trim().slice(0,70)).filter(Boolean))];
  custom.push({...c,id:item.id,type:item.type,options,hidden:item.hidden===true,archived:item.archived===true});
 }
 return {builtins,custom};
}
export function workColumnValue(type,input){
 if(type==='check')return input===true||input==='true'?'true':'';
 if(type==='multi'){
  let items=input;
  if(typeof input==='string')try{items=JSON.parse(input)}catch{return '';}
  if(!Array.isArray(items))return '';
  const values=[...new Set(items.slice(0,12).filter(x=>typeof x==='string').map(x=>x.trim().slice(0,70)).filter(Boolean))];
  const result=JSON.stringify(values);return values.length&&result.length<=400?result:'';
 }
 let value=typeof input==='string'?input.trim().slice(0,400):'';
 if(!value)return '';
 if(type==='date')return workTableDate(value);
 if(type==='number'){
  value=value.replace(/[٠-٩]/g,ch=>'٠١٢٣٤٥٦٧٨٩'.indexOf(ch)).replace('٫','.');
  return /^-?\d{1,12}(?:\.\d{1,6})?$/.test(value)?value:'';
 }
 if(type==='url'){try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password?value:'';}catch{return '';}}
 if(type==='email')return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)?value:'';
 if(type==='phone')return /^[+()0-9٠-٩ .-]{5,32}$/.test(value)?value:'';
 return ['choice','status'].includes(type)?value.slice(0,70):['text','person'].includes(type)?value:'';
}
export function workColumnSettingsValid(item,owner){
 return item?.id==='work-table-meta:columns'&&item.kind==='local-work-table-columns'&&item.owner===owner&&item.config&&typeof item.config==='object'&&Array.isArray(item.config.custom)&&item.config.custom.length<=12&&JSON.stringify(item.config).length<=24000;
}
export function workColumnProperties(input){
 if(!input||typeof input!=='object'||Array.isArray(input))return {};
 return Object.fromEntries(Object.entries(input).filter(([id,value])=>workColumnId(id)&&typeof value==='string'&&value.length>0&&value.length<=400).slice(0,12));
}

export const WORK_TABLE_METADATA_KIND='local-work-table-metadata';
export const WORK_TABLE_EDITABLE_STATUS=Object.freeze({unknown:'غير محدد',required:'مسودة أو مطلوب',active:'قيد التنفيذ',done:'مكتمل',overdue:'متأخر'});
export const WORK_TABLE_TRACKING_KINDS=Object.freeze(['البرامج والأعمال','المواظبة','متابعة','لقاء','المقابلات والجلسات','الحالات الفردية','الحالات الاجتماعية','الإحالات','لجنة التوجيه','مهام الخطة','التقارير','تواصل']);
export function workTableMetadataId(original){
 const source=String(original?.accountSourceTable??''),id=String(original?.source_record_id??'');
 const group=original?.accountRecordKind==='a4'||original?.sourceA4?'a4':original?.accountRecordKind==='guidance'?'guidance':'local';
 if(!/^[A-Za-z0-9_-]{1,48}$/.test(source)||!id||id.length>160||/[\u0000-\u001f\u007f]/.test(id))return '';
 // An A4 index can later gain a local editor copy; its canonical identifier stays stable.
 return 'work-table-meta:'+group+':'+(group==='guidance'?source+':':'')+id;
}
export function workTableMetadataValid(item,owner){
 return item?.kind===WORK_TABLE_METADATA_KIND&&item.owner===owner&&typeof item.id==='string'&&
  /^work-table-meta:(?:local|a4|guidance):.*/.test(item.id)&&item.id.length<=240&&
  typeof item.workKind==='string'&&item.workKind.length<=180&&
  typeof item.workStatus==='string'&&(!item.workStatus||Object.hasOwn(WORK_TABLE_EDITABLE_STATUS,item.workStatus))&&
   (item.workProperties===undefined||JSON.stringify(item.workProperties)===JSON.stringify(workColumnProperties(item.workProperties)));
}
const WORK_ANALYSIS_GROUPS={kind:'نوع السجل',section:'التقسيم',status:'الحالة',term:'الفصل الدراسي',source:'المصدر',linked:'الارتباط'};
const WORK_SHARE_STATUS={approved:'معتمد',done:'مكتمل',active:'قيد التنفيذ',required:'مسودة أو مطلوب',overdue:'متأخر',archived:'مؤرشف',unknown:'غير محدد'};
export function workTableAnalysis(rows,field='kind'){
 const groups=workTableAvailableValues(rows,Object.hasOwn(WORK_ANALYSIS_GROUPS,field)?field:'kind').sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,'ar'));
 const months=new Map(),statuses=new Map();
 let undated=0,done=0;
 for(const row of rows){
  const date=workTableDate(row.date);
  if(date){const month=date.slice(0,7).replace('-','/');months.set(month,(months.get(month)||0)+1);}else undated++;
  const status=Object.hasOwn(WORK_SHARE_STATUS,row.status)?row.status:'unknown';
  statuses.set(status,(statuses.get(status)||0)+1);
  if(status==='done'||status==='approved')done++;
 }
 return {total:rows.length,done,undated,groups,months:[...months].sort(([a],[b])=>a.localeCompare(b)),statuses:[...statuses].map(([k,n])=>[WORK_SHARE_STATUS[k],n]).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'ar'))};
}
// Analyze only canonical records already available to the table. Never infer a
// student's identity from a name, or execution from a title or an elapsed date.
const COUNSELOR_METRICS=Object.freeze({
 planned:'مجدولة بموعد',executed:'منفذة أو معتمدة',late:'متأخرة حسب الموعد',
 unscheduled:'غير مكتملة بلا موعد',programUnknown:'حالة البرنامج غير محددة',
 proof:'تنفيذ بشاهد ظاهر',noProof:'تنفيذ بلا شاهد ظاهر',proofUnknown:'الشواهد غير متاحة في الفهرس',
 followups:'سجلات متابعة الطلاب',students:'طلاب مختلفون مرتبطون',unlinked:'متابعات بلا معرّف طالب',
 attendance:'المواظبة',behavior:'السلوك',interviews:'المقابلات والجلسات',cases:'الحالات والمتابعة',referrals:'الإحالات',
 dateMissing:'بدون تاريخ مسجل',dateReview:'تاريخ يحتاج مراجعة'
});
const COUNSELOR_FOLLOWUP_KINDS=['attendance','behavior','interviews','cases','referrals'];
export function workTableCounselorAnalysis(rows,today){
 const buckets=Object.fromEntries(Object.keys(COUNSELOR_METRICS).map(k=>[k,[]])),ids=new Set();
 const day=workTableDate(today);
 for(const row of rows){
  const meta=row.counselor;
  if(!meta)continue;
  if(meta.dateQuality==='missing')buckets.dateMissing.push(row);
  if(meta.dateQuality==='review')buckets.dateReview.push(row);
  if(meta.status==='archived')continue;
  if(meta.type==='programs'){
   const due=workTableDate(meta.due),done=meta.status==='approved'||meta.status==='done';
   if(due)buckets.planned.push(row);
   if(done){
    buckets.executed.push(row);
    buckets[meta.proof==='yes'?'proof':meta.proof==='no'?'noProof':'proofUnknown'].push(row);
   }else if(['active','required','overdue'].includes(meta.status)){
    if(!due)buckets.unscheduled.push(row);
    else if(day&&due<day)buckets.late.push(row);
   }else buckets.programUnknown.push(row);
  }
  if(COUNSELOR_FOLLOWUP_KINDS.includes(meta.type)){
   buckets.followups.push(row);buckets[meta.type].push(row);
   const keys=Array.isArray(meta.studentKeys)?meta.studentKeys.filter(k=>typeof k==='string'&&k.trim()).map(k=>k.trim()):[];
   if(!keys.length)buckets.unlinked.push(row);
   else for(const k of keys)ids.add(k);
  }
 }
 return {buckets,uniqueStudents:ids.size};
}
function workShareRows(analysis){
 return [['المؤشر','القيمة','العدد'],['الإجمالي','الأعمال المطابقة',analysis.total],['الإنجاز','مكتمل أو معتمد',analysis.done],...analysis.statuses.map(([label,count])=>['الحالة',label,count]),...analysis.months.map(([month,count])=>['الشهر الهجري',month,count]),...(analysis.undated?[['التاريخ','بدون تاريخ هجري',analysis.undated]]:[])];
}
function workCsvCell(value){
 const text=String(value??'').replace(/\u0000/g,'');
 const safe=/^[\s\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(text)?"'"+text:text;
 return '"'+safe.replaceAll('"','""')+'"';
}
export function workTableCsv(rows,mode='summary',columns=null){
 const custom=mode==='table'?workColumnConfig(columns).custom.filter(c=>!c.hidden&&!c.archived):[];
 const cell=(r,c)=>{
  const value=workColumnValue(c.type,r.properties?.[c.id]);
  if(c.type==='check')return value?'نعم':'';
  if(c.type==='multi')return JSON.parse(value||'[]').join('، ');
  return c.type==='date'?value.replaceAll('-','/'):value;
 };
 const matrix=mode==='table'?[
  ['الموضوع','نوع السجل','التقسيم','الفصل الدراسي','التاريخ الهجري','الحالة','المصدر','الارتباط',...custom.map(c=>c.label)],
  ...rows.map(row=>[row.title,row.labels?.kind||row.kind,row.labels?.section||'',row.labels?.term||'',workTableDate(row.date).replaceAll('-','/'),row.labels?.status||'',row.labels?.source||'',row.labels?.linked||'',...custom.map(c=>cell(row,c))])
 ]:workShareRows(workTableAnalysis(rows));
 return '\ufeff'+matrix.map(row=>row.map(workCsvCell).join(',')).join('\r\n')+'\r\n';
}
const WORK_HOME_CARDS=Object.freeze({done:'مكتمل',active:'قيد العمل',draft:'مسودات',followup:'تحتاج متابعة'});
const WORK_HOME_DETAIL=Object.freeze({programs:'البرامج والخطط',interviews:'الجلسات والمقابلات',behavior:'السلوك',attendance:'المواظبة',cases:'الحالات والمتابعات',referrals:'الإحالات',committees:'اللجان والتواصل',measure:'القياس والتقويم',reports:'التقارير والتوثيق',other:'أعمال أخرى',due:'موعد حلّ أو تجاوز',proof:'شاهد تنفيذ ناقص'});
function workHomeMatch(row,scope,today){
 if(!scope||!Object.hasOwn(WORK_HOME_CARDS,scope.metric)||row.status==='archived'||row.originalStatus==='archived'||(scope.term!=='all'&&row.term!==scope.term))return '';
 const done=row.status==='done'||row.status==='approved';
 let detail=Object.hasOwn(WORK_HOME_DETAIL,row.homeCategory)&&!['due','proof'].includes(row.homeCategory)?row.homeCategory:'other';
 if(scope.metric==='done'&&!done)return '';
 if(scope.metric==='active'&&row.status!=='active')return '';
 if(scope.metric==='draft'&&!(row.status==='required'&&row.homeDraft))return '';
 if(scope.metric==='followup'){
  const due=workTableDate(row.counselor?.due),day=workTableDate(today);
  if(!done&&(row.status==='overdue'||(due&&day&&due<=day)))detail='due';
  else if(done&&row.counselor?.type==='programs'&&row.counselor?.proof==='no')detail='proof';
  else return '';
 }
 return !scope.detail||scope.detail===detail?detail:'';
}
export function workHomeSummary(rows,term,today){
 const result=Object.fromEntries(Object.keys(WORK_HOME_CARDS).map(key=>[key,{total:0,details:{}}]));
 for(const row of rows)for(const [metric,card] of Object.entries(result)){
  const detail=workHomeMatch(row,{metric,term},today);if(!detail)continue;
  card.total++;card.details[detail]=(card.details[detail]||0)+1;
 }
 return result;
}
export function mountWorkHomeSummary({root,periods,currentPeriod,readRows,readToday,coverage,isReady,openTable}){
 const h=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el};
 const digits=n=>n.toLocaleString('ar-SA');
 const top=h('div'),heading=h('h2','ملخص أعمال الموجّه الطلابي'),period=h('select'),grid=h('div'),panel=h('div'),notice=h('p');
 heading.id='docsWorkHomeSummaryTitle';heading.className='docs-frame-title';root.setAttribute('aria-labelledby',heading.id);
 top.className='docs-summary-top';grid.className='docs-summary-cards';panel.className='docs-summary-detail';panel.id='docsWorkHomeDetail';panel.hidden=true;
 notice.className='docs-summary-coverage';notice.setAttribute('role','status');
 period.setAttribute('aria-label','فترة ملخص الأعمال');
 period.add(new Option('جميع الفترات','all'));
 for(const item of [...periods].reverse())period.add(new Option(item.label,item.key));
 top.append(heading,period);root.append(top,grid,panel,notice);
 let selected='',started=false,result={};
 const cards=Object.fromEntries(Object.entries(WORK_HOME_CARDS).map(([metric,label])=>{
  const b=h('button');b.type='button';b.dataset.homeMetric=metric;b.setAttribute('aria-controls',panel.id);
  b.append(h('strong','—'),h('span',label));b.onclick=()=>{selected=selected===metric?'':metric;render()};grid.append(b);return [metric,b];
 }));
 function render(){
  const ready=isReady();
  for(const [id,b] of Object.entries(cards)){
   b.firstChild.textContent=ready?digits(result[id]?.total||0):'—';b.disabled=!ready;
   b.setAttribute('aria-expanded',String(id===selected&&ready));
  }
  panel.replaceChildren();panel.hidden=!selected||!ready;
  if(!panel.hidden){
   const card=result[selected],kindTitle=h('h3',WORK_HOME_CARDS[selected]+' · '+digits(card.total));panel.append(kindTitle);
   if(card.total){
    const list=h('div');list.className='docs-summary-breakdown';
    for(const [id,label] of Object.entries(WORK_HOME_DETAIL))if(card.details[id]){
     const b=h('button');b.type='button';b.dataset.summaryDetail=id;b.append(h('span',label),h('strong',digits(card.details[id])));b.onclick=()=>openTable({metric:selected,term:period.value,detail:id});list.append(b);
    }
    const all=h('button','فتح في جدول أعمالي');all.type='button';all.className='btn';all.onclick=()=>openTable({metric:selected,term:period.value});panel.append(list,all);
   }else panel.append(h('p','لا توجد أعمال مطابقة ضمن السجلات المتاحة.'));
  }
  notice.textContent=coverage(period.value);
 }
 function refresh(originals){
  const focusId=panel.contains(document.activeElement)?document.activeElement.dataset.summaryDetail||'all':'';
  if(!started&&isReady()){period.value=currentPeriod();started=true}
  root.hidden=!isReady();if(root.hidden)return;
  result=workHomeSummary(readRows(originals),period.value,readToday());render();
  if(focusId)(focusId==='all'?panel.querySelector('.btn'):panel.querySelector('[data-summary-detail="'+focusId+'"]'))?.focus({preventScroll:true});
 }
 period.onchange=()=>refresh();
 return {refresh,clear(){selected='';started=false;result={};panel.replaceChildren();panel.hidden=root.hidden=true;notice.textContent='';for(const b of Object.values(cards)){b.firstChild.textContent='—';b.setAttribute('aria-expanded','false');}}};
}

export function mountWorkTable({root,storage,key,readRows,openRow,newWork,importAttendance,importBehavior,openList,visit,coverage,saveRowMetadata,saveBatch,canEditMetadata,canTrash,trashScope,trashRow,listTrash,restoreRow,readColumns,saveColumns,saveProperty,readToday=()=>''}){
 const h=(tag,text)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;return x};
 const button=(label,action,style='btn')=>{const b=h('button',label);b.type='button';b.className=style;b.onclick=action;return b};
 const select=(label,options,value)=>{const el=h('select');el.setAttribute('aria-label',label);
  for(const [v,l] of options)el.add(new Option(l,v));el.value=value;return el};
 const read=(base,fallback)=>{try{return JSON.parse(storage.getItem(key()+base)??'null')??fallback}catch{return fallback}};
 const digits=n=>n.toLocaleString('ar-SA');
 let homeScope=null,homeState=null,quickStatus='',counselorFilter='',view='table',group='kind',showAllGroups=false,expandedChips=false;
 let state=workTableDefaults(),saved=[],chosen='',ownerKey='',limit=50,search='',opened=false;
 const foldedGroups=new Set(),selectedRows=new Set();
 let selecting=false,batchWorking=false,batchUndo=null;
 const top=h('div'),topActions=h('div'),heading=h('h2','جدول أعمالي');
 top.className='work-table-top';topActions.className='work-table-actions';
 const layoutDialog=h('dialog'),toolsDialog=h('dialog'),rowActionsDialog=h('dialog');
 for(const [dialog,name] of [[layoutDialog,'الأعمدة'],[toolsDialog,'أدوات الجدول'],[rowActionsDialog,'خيارات السجل']]){
  dialog.className='panel work-table-filter-dialog work-touch-dialog';dialog.setAttribute('aria-label',name);
 }
 const moreTools=button('المزيد ⋯',()=>{
  toolsDialog.replaceChildren(dialogTop(h('h3','أدوات الجدول'),toolsDialog),
   ...(openList?[button('عرض القائمة',()=>{toolsDialog.close();openList()})]:[]),button('عرض للزيارة',()=>{toolsDialog.close();visit(visible)}),
   ...(saveBatch&&canEditMetadata?.()?[button('تحديد صفوف',()=>{toolsDialog.close();view='table';selecting=true;renderRows();selectionBar.querySelector('button:not(:disabled)')?.focus()})]:[]),
   ...(listTrash?[button('سلة المحذوفات',()=>{toolsDialog.close();showTrash()})]:[]));
  toolsDialog.showModal();
 },'btn work-mobile-tool');
 moreTools.setAttribute('aria-haspopup','dialog');
 const layoutButton=button('الأعمدة',()=>{
  const list=h('div');list.className='work-mobile-column-list';
  const edit=id=>{layoutDialog.close();openColumnSettings(id)};
  for(const [id,c] of Object.entries(columnConfig.builtins))list.append(button(c.label+(c.hidden?' (مخفي)':''),()=>edit(id)));
  for(const c of columnConfig.custom)list.append(button(c.label+(c.archived?' (تمت إزالته)':c.hidden?' (مخفي)':''),()=>edit(c.id)));
  layoutDialog.replaceChildren(dialogTop(h('h3','الأعمدة'),layoutDialog),button('＋ إضافة عمود',()=>edit(''),'primary'),list);
  layoutDialog.showModal();
 },'btn work-mobile-tool');layoutButton.setAttribute('aria-haspopup','dialog');
 topActions.append(button('＋ عمل جديد',newWork,'primary work-main-action'),layoutButton,moreTools);
 top.append(heading,topActions);
 const importActions=h('div');importActions.className='work-table-actions work-import-actions';importActions.setAttribute('role','group');importActions.setAttribute('aria-label','استيراد الكشوف');
 if(importAttendance)importActions.append(button('استيراد كشف المواظبة',importAttendance));
 if(importBehavior){const b=button('استيراد كشف السلوك PDF',importBehavior);b.setAttribute('aria-haspopup','dialog');importActions.append(b)}
 const stats=h('div'),result=h('p'),grid=h('div'),foot=h('div'),menuBar=h('div'),criteria=h('details'),intro=h('summary','شروط متقدمة');
 menuBar.className='work-filter-bar';
 stats.className='work-table-stats';
 const doneQuick=addStat('مكتمل أو معتمد','done'),activeQuick=addStat('قيد التنفيذ','active');
 stats.append(doneQuick,activeQuick);
 result.setAttribute('role','status');result.className='muted';grid.className='work-table-grid';grid.id='docsWorkTableGrid';foot.className='work-table-actions';
 criteria.className='work-table-criteria';criteria.open=true;const controls=h('div'),rules=h('div'),views=h('div'),ruleStatus=h('p');
 controls.className='work-table-actions';rules.className='work-table-rules';views.className='work-table-actions';ruleStatus.setAttribute('role','status');
 criteria.append(intro,controls,rules);
 let columnConfig=workColumnConfig(null),columnSaving=false;
 const visibleColumns=()=>workTableShownColumns(columnConfig,state.shown);
 const columnDialog=h('dialog');
 columnDialog.id='docsWorkColumnSettings';columnDialog.className='panel work-table-filter-dialog work-column-settings';columnDialog.setAttribute('aria-label','إعدادات الأعمدة');
 function columnStyle(el,col){el.dataset.columnColor=col.color;el.dataset.columnFont=col.font;return el;}
 async function writeColumnConfig(next){
  const owner=key();if(!owner||owner!==ownerKey||columnSaving)return false;
  columnSaving=true;
  try{const clean=workColumnConfig(next);await saveColumns(clean);if(owner!==key())return false;columnConfig=clean;renderRows();return true;}
  finally{columnSaving=false;}
 }
 function openColumnSettings(id='',preset=null){
  const opening=key();if(!opening||opening!==ownerKey)return;
  const builtin=Object.hasOwn(WORK_BUILTIN_COLUMNS,id),old=builtin?columnConfig.builtins[id]:columnConfig.custom.find(c=>c.id===id);
  const panel=h('form'),heading=h('h3',id?'إعدادات الخاصية':'خاصية جديدة'),label=h('input');label.required=true;label.maxLength=50;label.value=old?.label||preset?.label||'';
  const type=select('نوع البيانات',Object.entries(WORK_COLUMN_TYPES),old?.type||preset?.type||'text');
  const color=select('لون العمود',Object.entries(WORK_COLUMN_COLORS),old?.color||'default');
  const font=select('تنسيق النص',Object.entries(WORK_COLUMN_FONTS),old?.font||'regular');
  const options=h('textarea');options.maxLength=1750;options.rows=4;options.value=(old?.options||preset?.options)?.join('\n')||'';options.placeholder='خيار في كل سطر';
  const error=h('p');error.setAttribute('role','status');
  const field=(text,control)=>{const l=h('label',text);l.append(control);return l;};
  const choices=field('خيارات القائمة',options);
  const filled=Boolean(old&&!builtin&&rows.some(row=>row.properties?.[id]));type.disabled=filled;
  const changed=()=>{choices.hidden=!['choice','multi','status'].includes(type.value)||builtin;if(type.value==='status'&&!options.value)options.value='لم يبدأ\nقيد التنفيذ\nمكتمل';};type.onchange=changed;changed();
  const typeList=h('details');typeList.className='work-column-types';
  const typeName=h('summary','النوع: '+WORK_COLUMN_TYPES[type.value]);typeList.append(typeName);
  for(const [kind,name] of Object.entries(WORK_COLUMN_TYPES))typeList.append(button(name,()=>{if(type.disabled)return;type.value=kind;typeName.textContent='النوع: '+name;typeList.open=false;changed();}));
  if(!id)typeList.open=true;
  const actions=h('div');actions.className='work-table-actions';
  const close=button('إلغاء',()=>columnDialog.close()),submit=h('button','حفظ');submit.type='submit';submit.className='primary';
  actions.append(close,submit);
  panel.append(field('اسم الخاصية',label));if(!builtin)panel.append(typeList,choices);
  panel.append(field('لون العمود',color),field('تنسيق النص',font));
  if(builtin||filled)panel.append(h('small',builtin?'نوع العمود الأساسي ثابت حتى يبقى مرتبطًا بالسجل.':'نوع البيانات لا يتغيّر بعد تعبئة العمود حتى لا تفقد قيمك.'));
  panel.append(actions,error);
  if(builtin&&id!=='title')actions.append(button(old.hidden?'إظهار العمود':'إخفاء العمود',async()=>{
    try{if(await writeColumnConfig({...columnConfig,builtins:{...columnConfig.builtins,[id]:{...old,hidden:!old.hidden}}}))columnDialog.close();}
    catch{error.textContent='ما انحفظ التغيير.';}
  }));
  if(old&&!builtin){
   const hidden=button(old.hidden?'إظهار العمود':'إخفاء العمود',async()=>{
    try{if(await writeColumnConfig({...columnConfig,custom:columnConfig.custom.map(c=>c.id===id?{...c,hidden:!old.hidden}:c)}))columnDialog.close();}
    catch{error.textContent='ما انحفظ التغيير.';}
   });
   actions.append(hidden,button(old.archived?'استرجاع الخاصية':'إزالة الخاصية',async()=>{
    if(!old.archived&&!confirm('إزالة خاصية «'+old.label+'» من الجدول؟ تقدر تسترجعها من إدارة الأعمدة.'))return;
    try{if(await writeColumnConfig({...columnConfig,custom:columnConfig.custom.map(c=>c.id===id?{...c,archived:!old.archived,hidden:false}:c)}))columnDialog.close();}
    catch{error.textContent='ما انحفظ التغيير.';}
   }));
   for(const [offset,text] of [[-1,'قدّم العمود'],[1,'أخّر العمود']]){
    const index=columnConfig.custom.findIndex(c=>c.id===id),target=index+offset;
    if(target<0||target>=columnConfig.custom.length)continue;
    actions.append(button(text,async()=>{
     const custom=[...columnConfig.custom];[custom[index],custom[target]]=[custom[target],custom[index]];
     try{if(await writeColumnConfig({...columnConfig,custom}))columnDialog.close();}catch{error.textContent='ما انحفظ الترتيب.';}
    }));
   }
  }
  if(!id){
   const all=h('details');all.className='work-column-manage';all.append(h('summary','إدارة الأعمدة'));
   const list=h('div');list.className='work-table-actions';
   for(const [k,c] of Object.entries(columnConfig.builtins))list.append(button(c.label,()=>openColumnSettings(k)));
   for(const c of columnConfig.custom)list.append(button(c.label+(c.archived?' (تمت إزالته)':c.hidden?' (مخفي)':''),()=>openColumnSettings(c.id)));
   const suggested=h('details');suggested.className='work-column-manage';suggested.append(h('summary','مقترحات للموجّه الطلابي'));
   for(const preset of [{label:'أسبوع التنفيذ',type:'number'},{label:'الفصل الدراسي',type:'choice',options:['الأول','الثاني','الثالث']},{label:'توثيق الشواهد',type:'check'},{label:'الفئة المستهدفة',type:'multi',options:['الطلاب','أولياء الأمور','منسوبو المدرسة']},{label:'حالة تنفيذ البرنامج',type:'status',options:['مخطط','قيد التنفيذ','نُفّذ','وُثّق']}]){
    suggested.append(button(preset.label,()=>openColumnSettings('',preset)));
   }
   panel.append(suggested);
   all.append(list);panel.append(all);
  }
  panel.onsubmit=async e=>{
   e.preventDefault();if(opening!==key()||opening!==ownerKey||columnSaving)return;
   const name=label.value.trim();if(!name){error.textContent='اكتب اسم العمود.';return;}
   if(!old&&columnConfig.custom.length>=12){error.textContent='الحد ١٢ عمودًا مخصصًا.';return;}
   const list=[...new Set(options.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean))];
   if(!builtin&&['choice','multi','status'].includes(type.value)&&(!list.length||list.length>24||list.some(x=>x.length>70))){error.textContent='اكتب من ١ إلى ٢٤ خيارًا قصيرًا، خيارًا في كل سطر.';return;}
   const draft={label:name,color:color.value,font:font.value,hidden:old?.hidden||false};
   const next=builtin?{...columnConfig,builtins:{...columnConfig.builtins,[id]:draft}}:{...columnConfig,custom:[...columnConfig.custom]};
   if(!builtin){
    const c={...draft,id:id||'col-'+crypto.randomUUID(),type:type.value,options:['choice','multi','status'].includes(type.value)?list:[],hidden:old?.hidden||false,archived:old?.archived||false};
    if(old)next.custom=next.custom.map(x=>x.id===id?c:x);else next.custom.push(c);
   }
   submit.disabled=true;
   try{if(await writeColumnConfig(next)){columnDialog.close();editStatus.textContent='تم حفظ العمود على هذا الجهاز.';layoutButton.focus();}}
   catch{error.textContent='ما انحفظ العمود. حاول مرة ثانية.';}
   finally{submit.disabled=false;}
  };
  columnDialog.replaceChildren(heading,panel);
  if(!columnDialog.open)columnDialog.showModal();label.focus();
 }
 function propertyCell(row,col){
  const td=columnStyle(h('td'),col),stored=row.properties?.[col.id]||'',label=col.label+' · '+row.title;
  td.classList.add('work-column-cell');td.dataset.label=col.label;
  const choice=['choice','status','multi'].includes(col.type),values=col.type==='multi'?JSON.parse(workColumnValue('multi',stored)||'[]'):stored?[stored]:[];
  const input=choice?select(label,[...(col.type==='multi'?[]:[['','بدون اختيار']]),...[...new Set([...col.options,...values])].map(x=>[x,x])],stored):h('input');
  if(col.type==='multi'){input.multiple=true;input.size=Math.min(3,Math.max(2,input.options.length));for(const option of input.options)option.selected=values.includes(option.value);}
  if(!choice){
   input.type=col.type==='check'?'checkbox':'text';input.setAttribute('aria-label',label);input.maxLength=['text','url','email','person'].includes(col.type)?400:32;
   if(col.type==='check')input.checked=stored==='true';
   else{input.value=col.type==='date'?stored.replaceAll('-','/'):stored;if(col.type==='date')input.placeholder='١٤٤٨/٠١/٠١';if(col.type==='number')input.inputMode='decimal';if(col.type==='phone')input.inputMode='tel';if(col.type==='email')input.inputMode='email';}
  }
  input.disabled=!canEditMetadata?.()||!row.metadataId;
  const raw=()=>col.type==='check'?input.checked:col.type==='multi'?[...input.selectedOptions].map(x=>x.value):input.value;
  input.onchange=async()=>{
   const owner=key(),value=workColumnValue(col.type,raw());
   if(!owner||owner!==ownerKey)return;
   if((col.type==='multi'?raw().length:raw())&&!value){input.setCustomValidity('القيمة لا تطابق نوع العمود.');input.reportValidity();return;}
   input.setCustomValidity('');input.disabled=true;
   try{
    await saveProperty(row,col.id,value);if(owner!==key())return;
    row.properties={...row.properties,[col.id]:value};editStatus.textContent='حُفظت قيمة العمود على هذا الجهاز.';
   }catch{if(owner===key()){if(col.type==='check')input.checked=stored==='true';else if(col.type==='multi'){const saved=JSON.parse(workColumnValue('multi',row.properties?.[col.id])||'[]');for(const o of input.options)o.selected=saved.includes(o.value);}else input.value=row.properties?.[col.id]||'';editStatus.textContent='ما انحفظت القيمة.';}}
   finally{input.disabled=false;}
  };
  input.oninput=()=>input.setCustomValidity('');
  td.append(input);return td;
 }

 const deleteDialog=h('dialog'),trashDialog=h('dialog');
 deleteDialog.className=trashDialog.className='panel work-table-filter-dialog work-record-action-dialog';
 deleteDialog.setAttribute('aria-label','تأكيد حذف السجل');trashDialog.setAttribute('aria-label','سلة محذوفات الأعمال');
 let working=false;
 async function showTrash(){
  const owner=key();if(!owner||owner!==ownerKey)return;
  const list=h('div'),status=h('p','جارٍ تحميل المحذوفات…');status.setAttribute('role','status');
  trashDialog.replaceChildren(h('h3','سلة محذوفات الأعمال'),button('إغلاق',()=>trashDialog.close()),status,list);
  if(!trashDialog.open)trashDialog.showModal();
  try{
   const entries=await listTrash();
   if(owner!==key()||!trashDialog.open)return;
   status.textContent=entries.length?'اختر السجل اللي تبي ترجّعه.':'السلة فاضية.';
   for(const entry of entries){
    const line=h('div'),restore=button('استرجاع',async()=>{
     if(owner!==key()||working)return;working=true;restore.disabled=true;
     try{await restoreRow(entry);if(owner===key()){editStatus.textContent='تم استرجاع السجل.';if(trashDialog.open)await showTrash()}}
     catch(e){if(owner===key())status.textContent=e.message||'تعذّر الاسترجاع.'}
     finally{working=false;restore.disabled=false;}
    });
    restore.setAttribute('aria-label','استرجاع: '+entry.title);
    line.className='work-record-trash-row';line.append(h('bdi',entry.title),h('small',entry.scope==='local'?'على هذا الجهاز':'في حسابك'),restore);list.append(line);
   }
  }catch{if(owner===key())status.textContent='تعذّر تحميل السلة. حاول مرة ثانية.'}
 }
 function confirmTrash(row,trigger){
  const owner=key();if(!owner||owner!==ownerKey||working||deleteDialog.open)return;
  const actions=h('div'),status=h('p'),title=h('p');
  title.append('هل تؤكد حذف «',h('bdi',row.title),'»؟');
  if(row.date)title.append(' · '+row.date.replaceAll('-','/')+' هـ');
  actions.className='work-table-actions';status.setAttribute('role','status');
  const cancel=button('لا، إلغاء',()=>deleteDialog.close()),yes=button('نعم، احذف',async()=>{
   if(owner!==key()||working)return;working=true;yes.disabled=cancel.disabled=true;
   try{await trashRow(row);if(owner===key()){deleteDialog.close();editStatus.textContent='نُقل السجل إلى سلة المحذوفات.';moreTools.focus({preventScroll:true})}}
   catch(e){if(owner===key())status.textContent=e.message||'تعذّر حذف السجل.'}
   finally{working=false;yes.disabled=cancel.disabled=false;}
  },'btn danger');
  actions.append(cancel,yes);
  const scope=trashScope?.(row);
  const impact=scope==='local'?'ينتقل إلى سلة هذا الجهاز فقط. النسخة على جهازك الآخر تبقى.':(scope==='a4'||scope==='guidance')?'ينتقل إلى سلة حسابك، ويختفي من الأجهزة الأخرى عند تحديثها.':'ينتقل هذا السجل وحده إلى السلة.';
  deleteDialog.replaceChildren(h('h3','تأكيد حذف السجل'),title,h('p',impact+' تقدر تسترجعه من السلة.'),actions,status);
  deleteDialog.showModal();cancel.focus();
  deleteDialog.addEventListener('close',()=>{if(trigger.isConnected)trigger.focus()},{once:true});
 }
 deleteDialog.addEventListener('cancel',e=>{if(working)e.preventDefault()});
 const query=h('input');query.className='work-table-search';query.type='search';query.placeholder='ابحث عن عمل بالعنوان';query.setAttribute('aria-label','ابحث عن عمل بالعنوان');query.maxLength=150;
 query.oninput=()=>{search=query.value;limit=50;selectedRows.clear();renderRows()};
 const editNote=h('p','غيّر النوع أو الحالة من القائمة في نفس الصف. تُحفظ التصنيفات على هذا الجهاز، ولا تغيّر المستند الأصلي أو اعتماده.');
 const selectionBar=h('div'),batchDialog=h('dialog');selectionBar.className='work-selection-bar work-table-actions';
 batchDialog.className='panel work-table-filter-dialog work-touch-dialog work-presentation-dialog';batchDialog.setAttribute('aria-label','معاينة التعديل الجماعي');
 const editStatus=h('p');editStatus.setAttribute('role','status');editStatus.className='muted work-filter-edit-status';
 const quickDialog=h('dialog'),viewsDialog=h('dialog'),filterDrawer=h('dialog'),helpDialog=h('dialog'),presentationDialog=h('dialog');
 presentationDialog.className='panel work-table-filter-dialog work-touch-dialog work-presentation-dialog';presentationDialog.setAttribute('aria-label','إعدادات العرض');
 quickDialog.id='docsWorkColumnFilter';quickDialog.className='panel work-table-filter-dialog';quickDialog.setAttribute('aria-label','فلتر العمود');
 viewsDialog.id='docsWorkSavedViews';viewsDialog.className='panel work-table-filter-dialog work-filter-sheet';viewsDialog.setAttribute('aria-label','العروض المحفوظة');
 const filterMain=h('div'),filterExtra=h('div'),customFilterSlot=h('div'),moreFilters=h('details'),filterTitle=h('h3','فلترة الأعمال');
 filterMain.className=filterExtra.className='work-filter-options';
 moreFilters.className='work-filter-more';moreFilters.append(h('summary','المزيد من الفلاتر'),filterExtra);
 filterDrawer.id='docsWorkFilterDrawer';filterDrawer.className='panel work-table-filter-dialog work-filter-sheet';filterDrawer.setAttribute('aria-label','فلترة الأعمال');
 function dialogTop(title,dialog){
  const bar=h('div');bar.className='work-filter-dialog-top';const close=button('إغلاق',()=>dialog.close());bar.append(title,close);return bar;
 }
 filterDrawer.append(dialogTop(filterTitle,filterDrawer),h('p','اختر عمودًا لتظهر القيم الموجودة في سجلاتك.'),filterMain,customFilterSlot,moreFilters,criteria,button('كيف أعدّل النوع والحالة؟',()=>helpDialog.showModal(),'btn work-mobile-filter-help'));
 viewsDialog.append(dialogTop(h('h3','العروض المحفوظة'),viewsDialog),h('p','احفظ الفلاتر والفرز والتجميع والأعمدة الظاهرة لكل عرض على هذا الجهاز.'),views,ruleStatus);
 helpDialog.className='panel work-table-filter-dialog';helpDialog.setAttribute('aria-label','التعديل من الجدول');helpDialog.append(dialogTop(h('h3','التعديل من الجدول'),helpDialog),editNote);
 criteria.open=false;
 const summaryLine=h('div'),chips=h('div'),showFilters=button('فلترة',()=>{renderCriteria();filterDrawer.showModal()}),showViews=button('العروض المحفوظة',()=>{renderCriteria();viewsDialog.showModal()});
 summaryLine.className='work-filter-summary';chips.className='work-filter-chips';
 for(const b of [showFilters,showViews])b.setAttribute('aria-haspopup','dialog');
 showFilters.setAttribute('aria-controls',filterDrawer.id);showViews.setAttribute('aria-controls',viewsDialog.id);
 summaryLine.append(showFilters,showViews,result);menuBar.append(summaryLine,chips);
 const viewBar=h('nav'),insights=h('div'),exportBox=h('section'),exportStatus=h('p'),exportCount=h('p');
 viewBar.className='work-report-tabs';viewBar.setAttribute('aria-label','طرق عرض جدول أعمالي');
 insights.className='work-report-insights';exportBox.className='work-report-card work-report-export';exportStatus.setAttribute('role','status');
 const tabButtons=[['table','الجدول'],['analysis','التحليل'],['export','التصدير']].map(([id,label])=>{
  const tab=button(label,()=>{if(id==='analysis'&&counselorFilter){counselorFilter='';limit=50;selectedRows.clear()}view=id;exportStatus.textContent='';renderRows()});tab.dataset.workView=id;return tab;
 });viewBar.append(...tabButtons);
 const exportSummary=button('تنزيل ملخص CSV',()=>downloadReport('summary'),'primary'),exportTable=button('تنزيل جدول الأعمال CSV',()=>{if(confirm('هذا الملف يشمل عناوين الأعمال والأعمدة المخصصة وقد تتضمن معلومات خاصة. احفظه لنفسك ولا تشاركه. تنزيل الملف؟'))downloadReport('table')});
 const print=button('فتح ملخص A4 للطباعة',printSummary);
 const safeCard=h('div'),privateCard=h('div'),safeActions=h('div');safeActions.className='work-table-actions';safeActions.append(exportSummary,print);
 safeCard.append(h('h3','ملخص إحصائي بدون أسماء'),h('p','أعداد بحسب الحالة والشهر الهجري، بدون عناوين أو ملاحظات أو مرفقات.'),safeActions);
 privateCard.append(h('h3','جدول الأعمال للاستخدام الخاص'),h('p','تصدير أعمدة الجدول في ملف يفتح في إكسل. يشمل عناوين الأعمال، ولا يشمل نصوص المستندات أو المرفقات. ليس نسخة احتياطية.'),exportTable);
 exportBox.append(h('h3','تصدير النتائج الحالية'),exportCount,safeCard,privateCard,exportStatus);
 const scrollHint=h('p','↔ اسحب الجدول يمينًا ويسارًا لعرض بقية الأعمدة.');scrollHint.className='work-scroll-hint muted';scrollHint.id='docsWorkScrollHint';
 grid.tabIndex=0;grid.setAttribute('role','region');grid.setAttribute('aria-label','أعمدة جدول الأعمال');grid.setAttribute('aria-describedby',scrollHint.id);
 root.append(top,...(importActions.childElementCount?[importActions]:[]),viewBar,query,stats,menuBar,selectionBar,editStatus,scrollHint,grid,foot,insights,exportBox,filterDrawer,quickDialog,viewsDialog,helpDialog,deleteDialog,trashDialog,columnDialog,layoutDialog,toolsDialog,rowActionsDialog,presentationDialog,batchDialog);
 let rows=[],visible=[];
 function updateScrollHint(){
  const overflow=view==='table'&&grid.scrollWidth>grid.clientWidth+2;
  scrollHint.hidden=!overflow;grid.tabIndex=overflow?0:-1;
 }
 if(typeof ResizeObserver==='function')new ResizeObserver(updateScrollHint).observe(grid);
 function saveStorage(){
  try{if(!homeScope)storage.setItem(key()+'active',JSON.stringify({state,chosen}));storage.setItem(key()+'views',JSON.stringify(saved));}
  catch{(viewsDialog.open?ruleStatus:editStatus).textContent='لم تُحفظ التعديلات بعد إغلاق الصفحة على هذا الجهاز.';}
 }
 function changed(rebuild=false){limit=50;selectedRows.clear();saveStorage();if(rebuild)renderCriteria();renderRows()}
 const dynamicFields=()=>columnConfig.custom.filter(c=>!c.archived);
 const fieldDef=field=>workFieldDefinition(field,columnConfig);
 const allFields=()=>[...Object.entries(WORK_TABLE_FIELDS).map(([id,d])=>[id,d.label]),...dynamicFields().map(c=>[c.id,c.label])];
 const realValues=field=>workTableAvailableValues(rows,field,columnConfig);
 function ruleValues(rule){
  const options=realValues(rule.field).filter(x=>x.value).map(x=>[x.value,x.label]);
  if(rule.value&&!options.some(([v])=>v===rule.value))options.push([rule.value,rule.value+' (غير ظاهر حاليًا)']);
  return [['','الكل'],...options];
 }
 function resetFilters(){quickStatus='';counselorFilter='';const defaults=workTableDefaults();state={...state,match:defaults.match,rules:defaults.rules};changed(true);}
 function fieldRules(field){return state.rules.filter(r=>r.field===field&&workTableRuleActive(r))}
 function openColumnFilter(field){
  if(quickDialog.open)return;
  const def=fieldDef(field);if(!def)return;
  const active=fieldRules(field),available=realValues(field);
  const actual=new Set(available.map(x=>x.value));
  const picked=new Set(active.flatMap(r=>r.op==='one-of'?r.values:r.op==='empty'?['']:r.op==='is'?[r.value]:[]).filter(v=>actual.has(v)));
  const heading=h('h3','فلترة '+def.label),form=h('form'),list=h('fieldset'),actions=h('div'),note=h('p'),status=h('p');
  actions.className='work-table-actions';list.className='work-table-pick-values';note.className='muted';status.setAttribute('role','status');
  const find=h('input');find.type='search';find.placeholder='ابحث في القيم المتاحة';find.setAttribute('aria-label','ابحث في القيم المتاحة');find.maxLength=100;
  const more=button('عرض قيم أكثر',()=>{limitValues+=100;showOptions()});let limitValues=100;
  const fold=s=>workTableText(s).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
  const count=()=>{status.textContent=picked.size?'محدد: '+picked.size+' من '+available.length:'بدون تحديد: تُعرض كل القيم.';};
  function showOptions(){
   const q=fold(find.value),matches=available.filter(item=>!q||fold(item.label).includes(q));
   list.replaceChildren();
   const legend=h('legend','القيم الموجودة في سجلاتك');list.append(legend);
   if(!matches.length)list.append(h('p',available.length?'ما فيه قيمة تطابق البحث.':'ما فيه قيم متاحة في هذا العمود.'));
   for(const item of matches.slice(0,limitValues)){
    const label=h('label'),check=h('input'),name=h('span',item.label),total=h('small',item.count.toLocaleString('ar-SA'));
    check.type='checkbox';check.checked=picked.has(item.value);check.setAttribute('aria-label',item.label);
    check.onchange=()=>{
     if(check.checked&&picked.size>=WORK_TABLE_MAX_PICKED){check.checked=false;status.textContent='حدد حتى '+WORK_TABLE_MAX_PICKED+' قيمة في الفلتر الواحد.';return;}
     if(check.checked)picked.add(item.value);else picked.delete(item.value);
     count();
    };
    total.setAttribute('aria-label',item.count+' سجل متاح');label.append(check,name,total);list.append(label);
   }
   more.hidden=matches.length<=limitValues;
  }
  find.oninput=()=>{limitValues=100;showOptions()};
  const apply=h('button','تطبيق');apply.type='submit';apply.className='primary';
  const clear=button('إزالة فلتر العمود',()=>{state.rules=state.rules.filter(r=>r.field!==field);quickDialog.close();changed(true);focusFilter(field)});
  clear.disabled=!active.length;
  actions.append(apply,clear,button('إلغاء',()=>quickDialog.close()));
  note.textContent='اختَر قيمة أو أكثر. الأعداد تحسب السجلات المتاحة لكل قيمة.';
  if(active.some(r=>!['is','empty','one-of'].includes(r.op)))note.textContent+=' تطبيق اختياراتك يستبدل الشرط الخاص بهذا العمود فقط.';
  showOptions();count();form.append(heading,note,find,list,more,status,actions);quickDialog.replaceChildren(form);quickDialog.showModal();
  form.onsubmit=e=>{
   e.preventDefault();
   const remaining=state.rules.filter(r=>r.field!==field);
   if(picked.size&&remaining.length>=16){status.textContent='احذف شرطًا قبل إضافة شرط جديد.';return;}
   if(picked.size)remaining.push({field,op:'one-of',value:'',values:[...picked]});
   state.rules=remaining;quickDialog.close();changed(true);focusFilter(field);
  };
 }
 function columnButton(field,label){
  const applied=fieldRules(field).reduce((total,r)=>total+(r.op==='one-of'?r.values.length:1),0);
  const b=button(label+' ▾'+(applied?' · '+digits(applied):''),()=>openColumnFilter(field),'btn work-table-column-filter');
  b.dataset.columnFilter=field;b.setAttribute('aria-label','فلترة '+label);b.setAttribute('aria-haspopup','dialog');b.setAttribute('aria-pressed',String(Boolean(applied)));return b;
 }
 function focusFilter(field){
  const surface=filterDrawer;
  const target=[...surface.querySelectorAll('[data-column-filter]')].find(b=>b.dataset.columnFilter===field);
  (target||(filterDrawer.open?filterDrawer.querySelector('button'):showFilters))?.focus({preventScroll:true});
 }
 function renderFilterBar(){
  const active=state.rules.map((rule,index)=>({rule,index})).filter(x=>fieldDef(x.rule.field)&&workTableRuleActive(x.rule));
  const count=new Set(active.map(x=>x.rule.field)).size;
  showFilters.textContent=count?'فلترة ('+digits(count)+')':'فلترة';
  showFilters.classList.toggle('work-filter-active',count>0);
  showFilters.setAttribute('aria-expanded',String(filterDrawer.open));showViews.setAttribute('aria-expanded',String(viewsDialog.open));
  const oldFilter=filterDrawer.open?document.activeElement?.dataset?.columnFilter:'';
  filterMain.replaceChildren(...[['kind','النوع'],['status','الحالة'],['term','الفصل الدراسي'],['date','التاريخ الهجري']].map(([key,text])=>columnButton(key,text)));
  filterExtra.replaceChildren(...[['section','التقسيم'],['source','المصدر'],['linked','الارتباط']].map(([key,text])=>columnButton(key,text)));
  const custom=dynamicFields();
  if(custom.length){
   const extra=h('details'),heading=h('summary','الأعمدة المخصصة'),buttons=h('div');buttons.className='work-filter-options';
   buttons.append(...custom.map(c=>columnButton(c.id,c.label)));extra.append(heading,buttons);
   // Preserve the expanded section across filter changes.
   const current=customFilterSlot.querySelector('details');extra.open=Boolean(current?.open||custom.some(c=>fieldRules(c.id).length));
   customFilterSlot.replaceChildren(extra);
  }else customFilterSlot.replaceChildren();
  if(oldFilter)focusFilter(oldFilter);
  const selections=[];
  for(const {rule,index} of active){
   const available=new Map(realValues(rule.field).map(x=>[x.value,x.label]));
   const values=rule.op==='one-of'?rule.values:[rule.value];
   for(const v of values){
    const value=rule.op==='empty'?'بدون قيمة':available.get(v)??(v||'بدون قيمة');
    const prefix=['before','after','is-not'].includes(rule.op)?WORK_TABLE_OPS[rule.op]+' ':'';
    selections.push({text:fieldDef(rule.field).label+': '+prefix+value,remove(){
     if(rule.op==='one-of'&&rule.values.length>1)rule.values=rule.values.filter(x=>x!==v);else state.rules.splice(index,1);
     changed(true);(chips.querySelector('button')||showFilters).focus({preventScroll:true});
    }});
   }
  }
  if(homeScope)selections.unshift({text:'الملخص: '+WORK_HOME_CARDS[homeScope.metric]+' · '+homeScope.periodLabel+(homeScope.detail?' · '+WORK_HOME_DETAIL[homeScope.detail]:''),remove(){
   removeHomeScope();renderCriteria();renderRows();(chips.querySelector('button')||showFilters).focus({preventScroll:true});
  }});
  if(counselorFilter)selections.unshift({text:'التحليل: '+COUNSELOR_METRICS[counselorFilter],remove(){
   counselorFilter='';limit=50;selectedRows.clear();renderRows();(chips.querySelector('button')||showFilters).focus({preventScroll:true});
  }});
  chips.hidden=!selections.length;chips.replaceChildren();
  for(const item of (expandedChips?selections:selections.slice(0,6))){
   const b=button('',item.remove,'btn work-filter-chip');
   const cross=h('span','×');cross.setAttribute('aria-hidden','true');b.append(h('span',item.text),cross);
   b.setAttribute('aria-label','إزالة '+item.text);chips.append(b);
  }
  if(selections.length>6){
   const show=button(expandedChips?'عرض أقل':'عرض '+digits(selections.length-6)+' أخرى',()=>{expandedChips=!expandedChips;renderFilterBar();chips.querySelector('.work-filter-expand')?.focus({preventScroll:true})},'btn work-filter-expand');
   chips.append(show);
  }else expandedChips=false;
  if(selections.length)chips.append(button('مسح كل الفلاتر',()=>{resetFilters();showFilters.focus({preventScroll:true})},'btn work-filter-clear'));
 }
 filterDrawer.addEventListener('close',()=>showFilters.setAttribute('aria-expanded','false'));
 viewsDialog.addEventListener('close',()=>showViews.setAttribute('aria-expanded','false'));
 showFilters.addEventListener('click',()=>showFilters.setAttribute('aria-expanded',String(filterDrawer.open)));
 showViews.addEventListener('click',()=>showViews.setAttribute('aria-expanded',String(viewsDialog.open)));
 function renderCriteria(){
  controls.replaceChildren();rules.replaceChildren();views.replaceChildren();
  const match=select('طريقة مطابقة الفلاتر',[['all','يطابق كل الشروط (و)'],['any','يطابق أي شرط (أو)']],state.match);
  match.onchange=()=>{state.match=match.value;changed()};
  const add=button('＋ إضافة فلتر',()=>{
   if(state.rules.length>=16)return;
   const field=allFields().map(([k])=>k).find(k=>!state.rules.some(r=>r.field===k))||'kind';
   state.rules.push({field,op:'is',value:''});changed(true);rules.lastElementChild?.querySelector('select')?.focus();
  });
  add.disabled=state.rules.length>=16;
  controls.append(match,add,button('إرجاع الفلاتر الأساسية',resetFilters));
  state.rules.forEach((rule,i)=>{
   const def=fieldDef(rule.field);
   const line=h('div');line.className='work-table-rule';
   if(!def){
    line.append(h('small','عمود غير متاح'),button('إزالة',()=>{state.rules.splice(i,1);changed(true)}));rules.append(line);return;
   }
   const field=select('حقل الفلتر '+(i+1),allFields(),rule.field);
   const ops=def.ops;
   const op=select('شرط الفلتر '+(i+1),[...ops,...(rule.op==='one-of'?['one-of']:[])].map(k=>[k,def.type==='number'&&k==='before'?'أقل من':def.type==='number'&&k==='after'?'أكبر من':WORK_TABLE_OPS[k]]),rule.op);
   field.onchange=()=>{state.rules[i]={field:field.value,op:'is',value:''};changed(true);rules.children[i]?.firstElementChild?.focus()};
   op.onchange=()=>{rule.op=op.value;rule.value='';delete rule.values;changed(true);rules.children[i]?.children[1]?.focus()};
   line.append(field,op);
   if(rule.op==='one-of'){line.append(button('تعديل القيم ('+rule.values.length+')',()=>openColumnFilter(rule.field)));}
   else if(rule.op!=='empty'){
    const dateField=rule.field==='date'||def.type==='date',numberRange=def.type==='number'&&['before','after'].includes(rule.op);
    const val=dateField||numberRange?h('input'):select('قيمة الفلتر '+(i+1),ruleValues(rule),rule.value);
    if(numberRange){val.inputMode='decimal';val.setAttribute('aria-label','قيمة الفلتر '+(i+1));val.value=rule.value;val.maxLength=24}
    if(dateField){val.setAttribute('aria-label','تاريخ الفلتر '+(i+1));val.placeholder='١٤٤٨/٠٥/٢٨';val.value=rule.value.replaceAll('-','/');val.maxLength=15}
    val.onchange=()=>{
     if(dateField){
      const next=workTableDate(val.value);
      if(val.value.trim()&&!next){val.setCustomValidity('أدخل تاريخًا هجريًا مثل ١٤٤٨/٠٥/٢٨.');val.reportValidity();return;}
      val.setCustomValidity('');rule.value=next;
     }else if(numberRange){
      const next=workColumnValue('number',val.value);
      if(val.value.trim()&&!next){val.setCustomValidity('أدخل رقمًا صالحًا.');val.reportValidity();return;}
      val.setCustomValidity('');rule.value=next;
     }else rule.value=val.value;
     changed();
    };
    if(dateField||numberRange)val.oninput=()=>val.setCustomValidity('');
    line.append(val);
   }
   const remove=button('إزالة',()=>{state.rules.splice(i,1);changed(true);controls.querySelector('button')?.focus()});
   remove.setAttribute('aria-label','إزالة الفلتر '+(i+1));line.append(remove);rules.append(line);
  });
  const v=select('العروض المحفوظة',[['','اختر عرضًا محفوظًا'],...saved.map(x=>[x.id,x.name])],chosen);
  v.onchange=()=>{const picked=saved.find(x=>x.id===v.value);chosen=picked?.id||'';if(picked){state=workTableNormalize(picked);foldedGroups.clear();}else{state=workTableDefaults();foldedGroups.clear();}changed(true)};
  const save=button('حفظ كعرض جديد',()=>{
   if(saved.length>=20)return;
   const name=prompt('اسم العرض، مثل: برامج الفصل الأول');if(!name?.trim())return;
   chosen=crypto.randomUUID();saved.push({id:chosen,name:name.trim().slice(0,55),...workTableNormalize(state)});
   saveStorage();renderCriteria();views.querySelector('select')?.focus();
  });
  save.disabled=saved.length>=20;
  const reload=button('إعادة تطبيق العرض',()=>{const view=saved.find(x=>x.id===chosen);if(view){state=workTableNormalize(view);foldedGroups.clear();changed(true)}});
  const update=button('تحديث العرض',()=>{saved=saved.map(x=>x.id===chosen?{id:x.id,name:x.name,...workTableNormalize(state)}:x);saveStorage();ruleStatus.textContent='حُفظت تعديلات العرض.'});
  const remove=button('إزالة العرض',()=>{if(!chosen)return;saved=saved.filter(x=>x.id!==chosen);chosen='';saveStorage();renderCriteria();ruleStatus.textContent='أُزيل العرض، ولم يُحذف أي سجل.'});
  reload.disabled=update.disabled=remove.disabled=!chosen;
  views.append(v,button('إعدادات العرض',openPresentation),save,reload,update,remove);
 }
 function openPresentation(){
  const owner=ownerKey;if(!owner||owner!==key())return;
  const form=h('form'),sortBox=h('fieldset'),columnBox=h('fieldset'),groupBox=h('label'),actions=h('div');
  sortBox.append(h('legend','الفرز (بالترتيب)'));columnBox.append(h('legend','الأعمدة الظاهرة'));actions.className='work-table-actions';
  const fields=allFields(),groupFields=fields.filter(([id])=>['kind','status','term','section','source','linked'].includes(id)||['choice','status','check'].includes(fieldDef(id)?.type));
  const choices=[['','بدون فرز إضافي'],['title','عنوان العمل'],...fields];
  const sortInputs=Array.from({length:3},(_,i)=>{
   const line=h('div');line.className='work-view-sort';
   const field=select('عمود الفرز '+(i+1),choices,state.sorts?.[i]?.field||'');
   const dir=select('اتجاه الفرز '+(i+1),[['asc','تصاعدي'],['desc','تنازلي']],state.sorts?.[i]?.dir||'asc');
   line.append(field,dir);sortBox.append(line);return {field,dir};
  });
  const groupSelect=select('تجميع الصفوف حسب',[['','بدون تجميع'],...groupFields],state.groupBy||'');
  groupBox.append(h('span','تجميع الصفوف حسب'),groupSelect);
  const shown=visibleColumns(),columnItems=[...Object.entries(shown.builtins).filter(([id])=>id!=='title'),...shown.custom.filter(c=>!c.archived).map(c=>[c.id,c])];
  const checks=columnItems.map(([id,c])=>{
   const l=h('label'),check=h('input');check.type='checkbox';check.checked=!c.hidden;l.append(check,h('span',c.label));columnBox.append(l);return [id,check];
  });
  const apply=h('button','تطبيق إعدادات العرض');apply.type='submit';apply.className='primary';
  actions.append(apply,button('إرجاع الإعدادات الأساسية',()=>{
   delete state.shown;delete state.sorts;delete state.groupBy;foldedGroups.clear();presentationDialog.close();changed(true);
  }));
  form.append(h('p','عمود الطالب والعمل يبقى ثابتًا. احفظ عرضك لتبقى إعداداته مستقلة.'),sortBox,groupBox,columnBox,actions);
  form.onsubmit=e=>{
   e.preventDefault();if(owner!==key())return;
   state=workTableNormalize({...state,sorts:sortInputs.filter(s=>s.field.value).map(s=>({field:s.field.value,dir:s.dir.value})),groupBy:groupSelect.value,shown:['title',...checks.filter(([,c])=>c.checked).map(([id])=>id)]});
   foldedGroups.clear();presentationDialog.close();changed(true);
  };
  presentationDialog.replaceChildren(dialogTop(h('h3','إعدادات العرض'),presentationDialog),form);presentationDialog.showModal();
 }
 function selectableResults(){return new Map(visible.filter(row=>row.metadataId).map(row=>[row.metadataId,row]));}
 function currentSelection(map=selectableResults()){
  for(const id of selectedRows)if(!map.has(id))selectedRows.delete(id);
  return [...selectedRows].map(id=>map.get(id));
 }
 function updateSelection(){
  const scope=selectableResults(),selected=currentSelection(scope);
  const filtered=Boolean(homeScope||quickStatus||counselorFilter||search.trim()||state.rules.some(r=>fieldDef(r.field)&&workTableRuleActive(r)));
  const offer=Boolean(saveBatch&&canEditMetadata?.()&&(selecting||filtered)&&scope.size);
  selectionBar.replaceChildren();selectionBar.hidden=view!=='table'||(!selecting&&!batchUndo&&!offer);
  if(selectionBar.hidden)return;
  if(offer){
   const all=button(filtered?'تحديد نتائج الفلتر':'تحديد جميع الأعمال',()=>{
    if(batchWorking||!ownerKey||ownerKey!==key()||!canEditMetadata?.())return;
    const matching=selectableResults();
    if(matching.size>WORK_TABLE_BATCH_LIMIT){editStatus.textContent='الحد '+digits(WORK_TABLE_BATCH_LIMIT)+' سجل في الدفعة. ضيّق الفلتر أولًا.';return;}
    selecting=true;selectedRows.clear();
    for(const id of matching.keys())selectedRows.add(id);
    editStatus.textContent=matching.size<visible.length?'حُددت السجلات القابلة للتعديل فقط.':'';
    renderRows();selectionBar.querySelector('.primary:not(:disabled)')?.focus({preventScroll:true});
   });
   all.disabled=batchWorking||selected.length===scope.size;
   selectionBar.append(all);
  }
  if(selecting){
   selectionBar.append(h('span',selected.length?'محدد '+digits(selected.length)+' سجل':'حدد السجلات اللي تبي تعدّلها'));
   const edit=button('تعديل المحدد',openBatch,'primary');edit.disabled=!selected.length||batchWorking||!canEditMetadata?.();
   const cancel=button('إلغاء التحديد',()=>{selecting=false;selectedRows.clear();renderRows();(selectionBar.querySelector('button')||moreTools).focus({preventScroll:true})});
   cancel.disabled=batchWorking;selectionBar.append(edit,cancel);
  }
  if(batchUndo){
   const undo=button('تراجع عن آخر تعديل جماعي',async()=>{
    if(batchWorking||!batchUndo||ownerKey!==key())return;
    const owner=ownerKey;batchWorking=true;updateSelection();
    try{
     await saveBatch(batchUndo);
     if(owner!==key())return;
     batchUndo=null;rows=readRows();renderCriteria();renderRows();editStatus.textContent='تم التراجع عن التعديل الجماعي.';
    }catch(error){if(owner===key())editStatus.textContent=error?.message||'تعذّر التراجع.'}
    finally{batchWorking=false;updateSelection()}
   });undo.disabled=batchWorking;selectionBar.append(undo);
  }
 }
 function openBatch(){
  const owner=ownerKey,selected=currentSelection();if(!owner||owner!==key()||!selected.length||batchWorking||!canEditMetadata?.())return;
  const form=h('form'),status=h('p'),preview=h('p'),actions=h('div'),list=h('ul');
  const field=select('الحقل للتعديل الجماعي',[['kind','نوع العمل'],['status','الحالة']],'kind');
  let value;
  const slot=h('div'),submit=h('button','اعتماد التعديل الجماعي');submit.type='submit';submit.className='primary';status.setAttribute('role','status');
  actions.className='work-table-actions';actions.append(submit,button('إلغاء',()=>{if(!batchWorking)batchDialog.close()}));
  function renderPreview(){
   const chosen=value.selectedOptions[0]?.textContent||'',count=selected.filter(r=>(field.value==='kind'?r.editKind:r.editStatus)!==value.value&&Boolean((field.value==='kind'?r.editKind:r.editStatus)||value.value)).length;
   preview.textContent='سيتغير '+digits(count)+' من '+digits(selected.length)+' سجل محدد إلى «'+chosen+'». التغيير في الجدول على هذا الجهاز فقط.';
   submit.disabled=!count;
  }
  function chooseValues(){
   const kinds=[...new Set([...WORK_TABLE_TRACKING_KINDS,...rows.map(r=>r.originalKind).filter(Boolean)])].slice(0,85).map(k=>[k,k]);
   value=select('القيمة الجديدة للجميع',[['','الرجوع لقيمة السجل الأصلية'],...(field.value==='kind'?kinds:Object.entries(WORK_TABLE_EDITABLE_STATUS))],'');
   value.onchange=renderPreview;slot.replaceChildren(value);renderPreview();
  }
  field.onchange=chooseValues;chooseValues();
  for(const r of selected.slice(0,5))list.append(h('li',r.title));
  if(selected.length>5)list.append(h('li','و'+digits(selected.length-5)+' أخرى'));
  form.append(field,slot,preview,list,h('small','لا يُعدل المستند الأصلي أو اعتماده ولا يُحذف أي سجل. التراجع متاح في هذه الجلسة.'),actions,status);
  form.onsubmit=async e=>{
   e.preventDefault();if(owner!==key()||batchWorking||submit.disabled)return;
   const kind=field.value,newValue=value.value,items=selected.map(r=>({id:r.metadataId,field:kind,expected:(kind==='kind'?r.editKind:r.editStatus)||'',value:newValue})).filter(r=>r.expected!==r.value);
   if(!items.length)return;
   batchWorking=true;submit.disabled=true;field.disabled=value.disabled=true;status.textContent='جارٍ الحفظ…';
   try{
    const undo=await saveBatch(items);
    if(owner!==key())return;
    batchUndo=undo;selecting=false;selectedRows.clear();batchDialog.close();rows=readRows();renderCriteria();renderRows();
    editStatus.textContent='تم تحديث '+digits(items.length)+' سجل في الجدول.';
   }catch(error){if(owner===key())status.textContent=error?.message||'لم تُحفظ التعديلات.'}
   finally{batchWorking=false;field.disabled=value.disabled=false;renderPreview();updateSelection()}
  };
  batchDialog.replaceChildren(h('h3','معاينة التعديل الجماعي'),form);batchDialog.showModal();
 }
 batchDialog.addEventListener('cancel',e=>{if(batchWorking)e.preventDefault()});
 function addStat(label,mode){
  const card=button(label,()=>{
   quickStatus=quickStatus===mode?'':mode;view='table';limit=50;selectedRows.clear();renderRows();
  },'btn work-status-shortcut');
  card.dataset.workQuickStatus=mode;card.setAttribute('aria-controls','docsWorkTableGrid');
  card.replaceChildren(h('strong','٠'),h('span',label));return card;
 }
 function updateStat(card,total){
  card.firstElementChild.textContent=digits(total);
  card.setAttribute('aria-pressed',String(quickStatus===card.dataset.workQuickStatus));
 }
 function rowEditCell(row,field,td,kindOptions){
  if(!row.metadataId||!saveRowMetadata||!canEditMetadata?.())return;
  const base=field==='kind'?row.originalKind:row.originalStatusLabel,override=field==='kind'?row.editKind:row.editStatus;
  const choices=field==='kind'?kindOptions:Object.entries(WORK_TABLE_EDITABLE_STATUS);
  const label=field==='kind'?'نوع العمل':'حالة العمل';
  const validOptions=choices.some(([v])=>v===override)||!override?choices:[[override,override],...choices];
  const control=select(label+' · '+row.title,[['',base||'غير محدد'],...validOptions.filter(([v])=>v!==base||v===override)],override||'');
  control.dataset.workMetaField=field;control.title='اختيار القيمة الأصلية يلغي تعديل هذا الحقل.';
  // A mutation is tied to the active account and the original row, never a position in a filtered list.
  control.onchange=async()=>{
   const account=ownerKey,requested=control.value;
   control.disabled=true;editStatus.textContent='جارٍ الحفظ على هذا الجهاز…';
   try{
    await saveRowMetadata(row,field,requested);
    if(account!==ownerKey)return;
    const hadFocus=control===document.activeElement;rows=readRows();renderCriteria();renderRows();
    editStatus.textContent='تم حفظ التعديل في الجدول.';
    const next=Array.from(grid.querySelectorAll('select')).find(x=>x.getAttribute('aria-label')===control.getAttribute('aria-label'));
    if(hadFocus)next?.focus({preventScroll:true});
   }catch(error){if(account===ownerKey&&control.isConnected){control.disabled=false;control.value=override||'';editStatus.textContent=error?.message||'تعذّر حفظ التعديل.'}}
  };
  td.replaceChildren(control);
 }
 function renderCounselorInsights(){
  const {buckets,uniqueStudents}=workTableCounselorAnalysis(visible,readToday());
  const box=h('div');box.className='work-report-grid work-counselor-grid';
  const card=(title,note,metrics)=>{
   const section=h('section'),list=h('ul');section.className='work-report-card';
   list.className='work-counselor-metrics';section.append(h('h3',title),h('p',note),list);
   for(const key of metrics){
    const total=key==='students'?uniqueStudents:buckets[key].length;
    const item=h('li'),contents=[h('span',COUNSELOR_METRICS[key]),h('strong',digits(total))];
    if(total&&key!=='students'){
     const filter=button('',()=>{
      counselorFilter=key;view='table';limit=50;selectedRows.clear();renderRows();grid.focus();
     },'btn work-counselor-drilldown');
     filter.dataset.counselorMetric=key;
     filter.setAttribute('aria-label','عرض سجلات '+COUNSELOR_METRICS[key]+' ('+digits(total)+')');filter.append(...contents);item.append(filter);
    }else{item.dataset.counselorMetric=key;item.className='work-counselor-count';item.append(...contents)}
    list.append(item);
   }
   box.append(section);
  };
  card('البرامج وتنفيذ الخطة','للبرامج الموجودة في الجدول فقط. التأخر يُحسب للبرنامج غير المكتمل بموعد سابق، ولا يُستنتج من تاريخ السجل. وقد يكون البرنامج مجدولًا ومنفذًا معًا.',
   ['planned','executed','late','unscheduled','programUnknown']);
  card('شواهد تنفيذ البرامج','للبرامج المنفذة أو المعتمدة. غياب الشاهد من الفهرس لا يعني أنه غير موجود.',
   ['proof','noProof','proofUnknown']);
  card('متابعة الطلاب','سجل المتابعة يُعدّ مرة واحدة، والطالب مرة واحدة بمعرّفه عبر السجلات. لا تدخل السجلات غير المرتبطة في عدد الطلاب.',
   ['followups','students','unlinked','attendance','behavior','interviews','cases','referrals']);
  card('جودة تواريخ السجلات','التاريخ الناقص أو غير الصالح يحتاج مراجعة. لا يُضاف تاريخ مفقود تلقائيًا إلى السجل.',
   ['dateMissing','dateReview']);
  return box;
 }
 function renderInsights(){
  const a=workTableAnalysis(visible,group);insights.replaceChildren();
  if(!a.total){insights.append(h('p','لا توجد نتائج للتحليل. غيّر الفلاتر أو كلمة البحث.'));return;}
  const summary=h('div');summary.className='work-report-card';
  summary.append(h('h3','تحليل الموجّه الطلابي'),
   h('p','ملخص لأعمال التوجيه المطابقة للفلاتر الحالية. اضغط على أي مؤشر متاح لفتح سجلاته في الجدول.'));
  const dataStatus=coverage();
  if(dataStatus)summary.append(h('p',dataStatus+'.'));
  insights.append(summary,renderCounselorInsights());
  const toolbar=h('div'),pick=select('تجميع التحليل حسب',Object.entries(WORK_ANALYSIS_GROUPS),group);
  toolbar.className='work-table-actions';toolbar.append(h('strong','جمّع الأعمال حسب'),pick);
  pick.onchange=()=>{group=pick.value;showAllGroups=false;renderInsights();insights.querySelector('select')?.focus()};
  const percent=Math.round(a.done/a.total*100);
  const completion=h('section');completion.className='work-report-card work-report-completion';
  const dial=h('div');dial.className='work-report-dial';dial.style.setProperty('--work-percent',percent+'%');dial.append(h('strong',digits(percent)+'٪'));
  const desc=h('div');desc.append(h('h3','نسبة الإنجاز'),h('p',digits(a.done)+' مكتمل أو معتمد من '+digits(a.total)+' عمل مطابق.'),h('p','تعكس حالات المتابعة الظاهرة في الجدول.'));
  completion.append(dial,desc);
  const charts=h('div');charts.className='work-report-grid';
  const bars=h('section');bars.className='work-report-card';bars.append(h('h3','توزيع الأعمال حسب '+WORK_ANALYSIS_GROUPS[group]),toolbar);
  const list=h('ul');list.className='work-report-bars';
  for(const bucket of showAllGroups?a.groups:a.groups.slice(0,8)){
   const item=h('li'),caption=h('span',bucket.label),n=h('strong',digits(bucket.count)),track=h('div');track.className='work-report-track';
   const fill=h('i');fill.style.width=(bucket.count/a.groups[0].count*100)+'%';track.setAttribute('aria-hidden','true');track.append(fill);
   item.append(caption,n,track);list.append(item);
  }
  bars.append(list);
  if(a.groups.length>8)bars.append(button(showAllGroups?'عرض أول ٨ مجموعات':'عرض كل المجموعات ('+digits(a.groups.length)+')',()=>{showAllGroups=!showAllGroups;renderInsights();insights.querySelector('.work-report-bars + button')?.focus()}));
  const trend=h('section');trend.className='work-report-card';trend.append(h('h3','الأعمال عبر الشهور الهجرية'));
  if(a.months.length){
   const show=a.months.slice(-12);
   const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),line=document.createElementNS(ns,'polyline');
   const ceiling=Math.max(...show.map(([,n])=>n));
   const points=show.map(([,n],i)=>[show.length===1?160:12+i*296/(show.length-1),98-n/ceiling*80]);
   svg.setAttribute('viewBox','0 0 320 110');svg.setAttribute('aria-hidden','true');line.setAttribute('points',points.map(p=>p.join(',')).join(' '));svg.append(line);
   for(const [x,y] of points){const dot=document.createElementNS(ns,'circle');dot.setAttribute('cx',x);dot.setAttribute('cy',y);dot.setAttribute('r','3.5');svg.append(dot);}
   const monthly=h('ul');monthly.className='work-report-months';
   for(const [month,n] of a.months){const item=h('li');item.append(h('span',month+' هـ'),h('strong',digits(n)));monthly.append(item);}
   trend.append(h('p',a.months.length>12?'الرسم يعرض آخر ١٢ شهرًا لها أعمال. القائمة تشمل كل الشهور المطابقة.':'الرسم يعرض الشهور التي فيها أعمال مطابقة.'),svg,monthly);
  }else trend.append(h('p','لا توجد تواريخ هجرية في هذه النتائج.'));
  if(a.undated)trend.append(h('p',digits(a.undated)+' عمل بلا تاريخ هجري، لم يدخل في الرسم الزمني.'));
  charts.append(bars,trend);insights.append(completion,charts);
 }
 function downloadReport(mode){
  if(!visible.length||!key()||key()!==ownerKey)return;
  const blob=new Blob([workTableCsv(visible,mode,visibleColumns())],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob),link=h('a');
  link.href=url;link.download=mode==='table'?'جدول-أعمالي.csv':'ملخص-أعمالي.csv';document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
  exportStatus.textContent='بدأ تنزيل الملف. تأكد من وجوده في التنزيلات.';
 }
 function syncReportPanels(){
  for(const tab of tabButtons)tab.setAttribute('aria-pressed',String(tab.dataset.workView===view));
  [grid,foot,editStatus,scrollHint].forEach(el=>el.hidden=view!=='table');
  insights.hidden=view!=='analysis';exportBox.hidden=view!=='export';
  exportSummary.disabled=exportTable.disabled=print.disabled=!visible.length;
  exportCount.textContent=digits(visible.length)+' عملًا يطابق البحث والفلاتر الحالية.';
  if(view==='analysis')renderInsights();else insights.replaceChildren();
 }
 function printSummary(){
  if(!visible.length||!key()||key()!==ownerKey)return;
  const w=window.open('','_blank');
  if(!w){exportStatus.textContent='اسمح بفتح نافذة الطباعة ثم حاول مرة ثانية.';return;}
  w.opener=null;
  const d=w.document;d.documentElement.lang='ar';d.documentElement.dir='rtl';d.title='مستندات الذات | ملخص أعمالي';
  const style=d.createElement('style');style.textContent='@page{size:A4;margin:16mm}body{font:16px system-ui;color:#292625}h1{margin:0}p{margin-block:10px 22px}table{width:100%;border-collapse:collapse}td,th{padding:8px;border:1px solid #938880;text-align:start}th{background:#ece9e0}@media print{button{display:none}}';
  d.head.append(style);const title=d.createElement('h1');title.textContent='ملخص أعمالي';
  const note=d.createElement('p');note.textContent='مستندات الذات · نتائج البحث والفلاتر الحالية، بدون أسماء أو عناوين.';
  const table=d.createElement('table'),thead=d.createElement('thead'),body=d.createElement('tbody');
  workShareRows(workTableAnalysis(visible)).forEach((values,i)=>{
   const tr=d.createElement('tr');values.forEach(value=>{const td=d.createElement(i?'td':'th');td.textContent=value;if(!i)td.scope='col';tr.append(td)});(i?body:thead).append(tr);
  });table.append(thead,body);
  const print=d.createElement('button');print.type='button';print.textContent='طباعة أو حفظ PDF';print.onclick=()=>w.print();
  d.body.append(title,note,table,print);print.focus();
 }
 function renderRows(){
  const homeToday=homeScope?readToday():'';
  const matching=workTableFilter(homeScope?rows.filter(row=>workHomeMatch(row,homeScope,homeToday)):rows,state,search,columnConfig);
  const finished=row=>row.status==='done'||row.status==='approved';
  const ongoing=row=>row.status==='active';
  updateStat(doneQuick,matching.filter(finished).length);
  updateStat(activeQuick,matching.filter(ongoing).length);
  const scoped=quickStatus==='done'?matching.filter(finished):quickStatus==='active'?matching.filter(ongoing):matching;
  const drilled=counselorFilter?workTableCounselorAnalysis(scoped,readToday()).buckets[counselorFilter]:scoped;
  visible=workTableSortRows(drilled,state,columnConfig);
  result.textContent=digits(visible.length)+' نتيجة';
  if(visible.length!==rows.length)result.append(h('small',' من '+digits(rows.length)+' عمل'));
  const dataStatus=coverage();
  if(dataStatus&&dataStatus!=='بحسب السجلات المتاحة لهذا الحساب')result.append(h('small',' · '+dataStatus));
  const scrollLeft=grid.scrollLeft;grid.replaceChildren();foot.replaceChildren();renderFilterBar();
  syncReportPanels();updateSelection();
  if(view!=='table')return;
  const table=h('table'),head=h('thead'),hr=h('tr'),body=h('tbody');
  table.setAttribute('aria-label','جدول الأعمال');
  const fields=['title','kind','date','status'],shown=visibleColumns();
  const columns=fields.map(field=>shown.builtins[field].label),custom=shown.custom.filter(c=>!c.hidden&&!c.archived);
  table.style.setProperty('--work-mobile-columns',String(fields.filter(f=>f!=='title'&&!shown.builtins[f].hidden).length+custom.length));
  if(custom.length){grid.classList.add('work-grid-custom');table.style.setProperty('--work-extra-count',String(custom.length));}else grid.classList.remove('work-grid-custom');
  columns.forEach((col,i)=>{
   if(shown.builtins[fields[i]].hidden)return;
   const name=i===0&&col==='العمل'?'الطالب / العمل':col;
   const th=columnStyle(h('th',name),shown.builtins[fields[i]]);th.scope='col';hr.append(th);
  });
  for(const col of custom){const th=columnStyle(h('th',col.label),col);th.scope='col';th.classList.add('work-column-head');hr.append(th);}
  if(!visible.length){table.classList.add('work-scroll-empty');const tr=h('tr'),td=h('td','لا توجد أعمال تطابق الفلاتر الحالية.');td.colSpan=fields.filter(f=>!shown.builtins[f].hidden).length+custom.length;tr.append(td);body.append(tr);}
  head.append(hr);
  const kindOptions=[...new Set([...WORK_TABLE_TRACKING_KINDS,...rows.map(r=>r.originalKind).filter(Boolean).sort((a,b)=>a.localeCompare(b,'ar'))])].slice(0,35).map(x=>[x,x]);
  let shownCount=0,hasMore=false;
  for(const bucket of workTableGroupRows(visible,state.groupBy,columnConfig)){
   if(bucket.label){
    const tr=h('tr'),td=h('td'),collapsed=foldedGroups.has(bucket.id);
    tr.className='work-group-row';td.colSpan=hr.children.length;
    const toggle=button(bucket.label+' · '+digits(bucket.rows.length),()=>{
     if(collapsed)foldedGroups.delete(bucket.id);else foldedGroups.add(bucket.id);renderRows();
     [...grid.querySelectorAll('[data-work-group]')].find(b=>b.dataset.workGroup===bucket.id)?.focus({preventScroll:true});
    },'btn work-group-toggle');
    toggle.dataset.workGroup=bucket.id;toggle.setAttribute('aria-expanded',String(!collapsed));td.append(toggle);tr.append(td);body.append(tr);
    if(collapsed)continue;
   }
   for(const row of bucket.rows){
    if(shownCount>=limit){hasMore=true;break;}
    shownCount++;
   const tr=h('tr'),title=columnStyle(h('td'),shown.builtins.title);
   const titleLine=h('div');title.classList.add('work-title-style');titleLine.className='work-title-line';
   const titleText=h('div');titleText.className='work-record-heading';
   if(row.studentName){const student=h('bdi',row.studentName);student.className='work-pinned-student';titleText.append(student);}
   titleText.append(button(row.title,()=>openRow(row.original),'work-table-link'));
   if(selecting&&row.metadataId&&canEditMetadata?.()){
    const label=h('label'),check=h('input');
    check.type='checkbox';check.checked=selectedRows.has(row.metadataId);check.setAttribute('aria-label','تحديد السجل: '+row.title);
    label.className='work-select-row';label.append(check,h('span','تحديد'));
    check.onchange=()=>{
     if(check.checked&&selectedRows.size>=WORK_TABLE_BATCH_LIMIT){check.checked=false;editStatus.textContent='الحد '+digits(WORK_TABLE_BATCH_LIMIT)+' سجل في كل دفعة.';return;}
     if(check.checked)selectedRows.add(row.metadataId);else selectedRows.delete(row.metadataId);updateSelection();
    };
    titleText.prepend(label);
   }
   titleLine.append(titleText);
   const removable=canTrash?.(row);
   if(removable){
    const actions=button('⋯',()=>{
     const owner=key();
     if(!owner||owner!==ownerKey)return;
     rowActionsDialog.replaceChildren(dialogTop(h('h3','خيارات السجل'),rowActionsDialog),h('p',row.title),
      button('فتح المستند',()=>{rowActionsDialog.close();if(owner===key())openRow(row.original)}),
      button('نقل إلى سلة المحذوفات',()=>{rowActionsDialog.close();if(owner===key())confirmTrash(row,actions)},'btn danger'));
     rowActionsDialog.showModal();
    },'btn work-mobile-row-menu');
    actions.setAttribute('aria-label','خيارات السجل: '+row.title);actions.setAttribute('aria-haspopup','dialog');titleLine.append(actions);
   }
   title.append(titleLine);tr.append(title);
   [row.labels.kind||'—',row.date?row.date.replaceAll('-','/')+' هـ':'—',row.labels.status||'غير محدد'].forEach((value,i)=>{
    if(shown.builtins[fields[i+1]].hidden)return;
    const cell=columnStyle(h('td',value),shown.builtins[fields[i+1]]);cell.classList.add('work-basic-cell');cell.dataset.label=columns[i+1];
    if(i!==1)rowEditCell(row,i===0?'kind':'status',cell,kindOptions);
    tr.append(cell);
   });
   for(const col of custom)tr.append(propertyCell(row,col));
   body.append(tr);
   }
  }
  table.append(head,body);grid.append(table);grid.scrollLeft=scrollLeft;
  updateScrollHint();
  if(hasMore)foot.append(button('عرض المزيد',()=>{limit+=50;renderRows()}));
 }
 function removeHomeScope(){
  if(!homeState)return;
  ({state,chosen,search,quickStatus,counselorFilter,view}=homeState);
  query.value=search;homeScope=homeState=null;limit=50;selectedRows.clear();
 }
 return {
  fromHome(scope){
   if(!key()||key()!==ownerKey||!Object.hasOwn(WORK_HOME_CARDS,scope.metric))return;
   if(!homeScope)homeState={state,chosen,search,quickStatus,counselorFilter,view};
   homeScope=scope;state=workTableDefaults();chosen=search=query.value=quickStatus=counselorFilter='';view='table';
   limit=50;selecting=false;selectedRows.clear();foldedGroups.clear();renderCriteria();renderRows();heading.tabIndex=-1;heading.focus();
  },
  leaveHomeScope(){removeHomeScope();},
  refresh(){
   if(!key())return;
   const k=key(); const reset=k!==ownerKey;
   if(reset){ownerKey=k;homeScope=homeState=null;quickStatus='';counselorFilter='';opened=false;foldedGroups.clear();selecting=false;selectedRows.clear();batchUndo=null;grid.scrollLeft=0;view='table';group='kind';showAllGroups=false;expandedChips=false;exportStatus.textContent='';criteria.open=false;moreFilters.open=false;search='';query.value='';limit=50;
    const persisted=read('active',null);state=persisted?.state?workTableNormalize(persisted.state):workTableDefaults();
    saved=workTableSaved(read('views',workStarterViews));chosen=saved.some(x=>x.id===persisted?.chosen)?persisted.chosen:'';
   }
   columnConfig=workColumnConfig(readColumns?.());
   layoutButton.disabled=!canEditMetadata?.();
   rows=readRows();
   if(!opened){renderCriteria();opened=true;}
   else if(!criteria.contains(document.activeElement))renderCriteria();
   renderRows();
  },
  clear(){homeScope=homeState=null;for(const dialog of [quickDialog,viewsDialog,helpDialog,filterDrawer,deleteDialog,trashDialog,columnDialog,layoutDialog,toolsDialog,rowActionsDialog,presentationDialog,batchDialog])if(dialog.open)dialog.close();chips.replaceChildren();chips.hidden=true;filterMain.replaceChildren();filterExtra.replaceChildren();customFilterSlot.replaceChildren();foldedGroups.clear();selecting=false;selectedRows.clear();batchUndo=null;selectionBar.replaceChildren();selectionBar.hidden=true;showFilters.textContent='فلترة';insights.replaceChildren();insights.hidden=exportBox.hidden=true;exportStatus.textContent=exportCount.textContent='';ownerKey='';columnConfig=workColumnConfig(null);state=workTableDefaults();saved=[];chosen='';rows=[];visible=[];opened=false;search='';query.value='';criteria.open=false;rules.replaceChildren();views.replaceChildren();controls.replaceChildren();quickStatus='';counselorFilter='';updateStat(doneQuick,0);updateStat(activeQuick,0);grid.replaceChildren();foot.replaceChildren();result.textContent='';ruleStatus.textContent='';editStatus.textContent='';}
 };
}
