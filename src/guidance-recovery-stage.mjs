// Staging only. Do not expose raw provenance in articles, printing, analytics or AI.
// No network, storage writes, status upgrades or deletion.
const TEMPLATE = Object.freeze({
 attendance:'الغياب والتأخر', interviews:'الجلسات الفردية',
 counseling_cases:'فتح الحالة الفردية', referrals:'الإحالات',
 programs:'البرامج والأعمال', committees:'لجنة التوجيه الطلابي',
 plan_tasks:'سجل العمل اليومي'
});
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const isObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const validId=x=>typeof x==='string'&&x.length>0&&x.length<=180&&x===x.trim();
const metadata=/^(?:ملف المصدر|اسم ملف المصدر|صفحة المصدر|رقم صفحة المصدر|معرّف المصدر|معرف المصدر|جدول المصدر|source_file|source_filename|source_page|source_record_id|source_table|migration_source_record_id|migration_source_table)$/i;
const fieldLabel=x=>x.trim().replace(/ـ/g,'').replace(/\s+/g,' ');
function requireScoped(snapshot,accountId){
 if(!isObject(snapshot)||snapshot.accountId!==accountId||snapshot.complete!==true||!Array.isArray(snapshot.rows))
  throw Error('Complete account-scoped export required');
 if(snapshot.rows.some(row=>!isObject(row)||row.user_id!==accountId))
  throw Error('Export contains an invalid or foreign account row');
 return snapshot.rows;
}
async function canonicalId(type,recordId){
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['guidance',type,recordId])));
 return 'docs-guidance-v1:'+Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}
function parseFields(raw){
 if(typeof raw!=='string')throw Error('Original field data unavailable');
 const original=JSON.parse(raw);
 if(!isObject(original))throw Error('Invalid original fields');
 const visible={};
 for(const [label,value] of Object.entries(original)){
  if(metadata.test(fieldLabel(label)))continue;
  if(!label.trim()||['__proto__','constructor','prototype'].includes(label)||label.includes('|')||label.length>110)
   throw Error('Unsupported field label');
  if(value==null)continue;
  if(!['string','number','boolean'].includes(typeof value))throw Error('Structured field needs a lossless editor');
  const str=String(value);
  if(str.length>25000||/^data:/i.test(str))throw Error('Oversized or embedded attachment field');
  Object.defineProperty(visible,label,{value:str,enumerable:true,writable:true,configurable:true});
 }
 return visible;
}
/** Accept raw rows from the existing owner-filtered device-export endpoint.
 * complete is a caller attestation only: paging consistency must be independently established.
 * The caller must use a stable export, verify attachments and backup before any eventual write.
 * Multi-student records retain every explicit key, but are blocked until the editor supports them.
 */
export async function stageGuidanceRecovery({accountId,entries,links,students,evidence,local,catalog}={}){
 if(!validId(accountId)||!Array.isArray(catalog)||!Array.isArray(local))throw Error('Invalid staging context');
 const records=requireScoped(entries,accountId),relations=requireScoped(links,accountId);
 const knownStudents=requireScoped(students,accountId),files=requireScoped(evidence,accountId);
 const studentKeys=new Set(knownStudents.map(x=>x.student_key).filter(validId));
 const key=(type,id)=>JSON.stringify([type,id]);
 const byOrigin=new Map(),byLink=new Map(),byEvidence=new Map(),existingIds=new Set(),existingOrigins=new Set();
 for(const row of local){
  if(!isObject(row)||typeof row.id!=='string'||!row.id.trim()||row.id.length>200)throw Error('Invalid local inventory');
  existingIds.add(row.id);
  const o=row.accountOrigin;
  if(o?.kind==='guidance')existingOrigins.add(key(o.type,o.id));
 }
 for(const row of records){
  if(!own(TEMPLATE,row.source_table)||!validId(row.source_record_id))throw Error('Invalid guidance identity');
  const k=key(row.source_table,row.source_record_id);
  byOrigin.set(k,(byOrigin.get(k)||0)+1);
 }
 for(const link of relations){
  const k=key(link.source_table,link.source_record_id);
  if(!byOrigin.has(k)||!validId(link.student_key))throw Error('Unresolved guidance relation');
  if(!byLink.has(k))byLink.set(k,new Set());
  byLink.get(k).add(link.student_key);
 }
 for(const file of files){
  if(!validId(file.parent_record_id))continue;
  byEvidence.set(file.parent_record_id,(byEvidence.get(file.parent_record_id)||0)+1);
 }
 const candidates=[],review=[],existing=[];
 for(const row of records){
  const type=row.source_table,recordId=row.source_record_id,k=key(type,recordId);
  const identity={type,recordId};
  if(byOrigin.get(k)!==1){if(!review.some(x=>x.type===type&&x.recordId===recordId))review.push({...identity,reason:'duplicate-origin'});continue;}
  const docId=await canonicalId(type,recordId);
  if(existingOrigins.has(k)||existingIds.has(docId)){existing.push(identity);continue;}
  const linked=new Set(byLink.get(k)||[]);
  if(row.student_key){if(!validId(row.student_key)){review.push({...identity,reason:'invalid-student-key'});continue;}linked.add(row.student_key);}
  if([...linked].some(x=>!studentKeys.has(x))){review.push({...identity,reason:'unknown-student'});continue;}
  if(linked.size>1){review.push({...identity,reason:'multiple-student-links',studentKeys:[...linked]});continue;}
  // Evidence parent identifiers are not typed. Never assume ownership or silently omit files.
  if(byEvidence.has(recordId)){review.push({...identity,reason:'evidence-needs-lossless-adapter'});continue;}
  const template=catalog.find(t=>t.title===TEMPLATE[type]);
  if(!template){review.push({...identity,reason:'template-missing'});continue;}
  let fields;
  try{fields=parseFields(row.fields_json)}catch{review.push({...identity,reason:'field-review-required'});continue;}
  if(typeof row.title!=='string'||!row.title.trim()||!Object.values(fields).some(x=>x.trim())){
   review.push({...identity,reason:'insufficient-content'});continue;
  }
  const date=typeof row.date_hijri==='string'?row.date_hijri.match(/^(14\d{2})[-/](\d{1,2})[-/](\d{1,2})$/):null;
  if(!date||+date[2]<1||+date[2]>12||+date[3]<1||+date[3]>30){
   review.push({...identity,reason:'date-review-required'});continue;
  }
  if(typeof row.status!=='string'){review.push({...identity,reason:'status-review-required'});continue;}
  candidates.push({
   id:docId,title:row.title,kind:template.title,group:template.group,subgroup:template.subgroup||'',
   fields,body:Object.entries(fields).map(([k,v])=>k+': '+v).join('\n\n'),
   hijriDate:row.date_hijri,status:row.status,studentKey:[...linked][0]||null,
   studentName:typeof row.student_name==='string'?row.student_name:'',
   studentKeys:[...linked],photos:[],accountOrigin:{kind:'guidance',type,id:recordId},
   // Raw field data remains separate from editable fields. Never send this to external services.
   recoveryOriginal:{fieldsJson:row.fields_json,updatedAt:row.updated_at??null,
    originalStatus:row.status,originalDate:row.date_hijri}
  });
 }
 return {accountId,candidates,review,existing,canWrite:false,canDelete:false};
}
