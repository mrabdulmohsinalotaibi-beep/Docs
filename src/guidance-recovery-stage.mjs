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
 * Multi-student records retain every explicit key; a primary student is never inferred from an ambiguous group.
 */
export async function stageGuidanceRecovery({accountId,entries,links,students,evidence,local,catalog,verifiedEvidence=[],a4}={}){
 if(!validId(accountId)||!Array.isArray(catalog)||!Array.isArray(local))throw Error('Invalid staging context');
 const records=requireScoped(entries,accountId),relations=requireScoped(links,accountId);
 const knownStudents=requireScoped(students,accountId),files=requireScoped(evidence,accountId);
 const a4Rows=a4?requireScoped(a4,accountId):null;
 const a4Ids=new Set((a4Rows||[]).map(row=>row.source_record_id));
 const evidenceBytes=new Map();
 for(const item of verifiedEvidence){if(!item?.id||evidenceBytes.has(item.id))throw Error('Ambiguous verified evidence');evidenceBytes.set(item.id,item);}
 const recordCounts=new Map();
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
  recordCounts.set(row.source_record_id,(recordCounts.get(row.source_record_id)||0)+1);
 }
 for(const link of relations){
  const k=key(link.source_table,link.source_record_id);
  if(!byOrigin.has(k)||!validId(link.student_key))throw Error('Unresolved guidance relation');
  if(!byLink.has(k))byLink.set(k,new Set());
  byLink.get(k).add(link.student_key);
 }
 for(const file of files){
  if(!validId(file.parent_record_id))continue;
  if(!byEvidence.has(file.parent_record_id))byEvidence.set(file.parent_record_id,[]);
  byEvidence.get(file.parent_record_id).push(file);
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

  // Evidence parent identifiers are not typed. Never assume ownership or silently omit files.
  const photos=[],recoveryFiles=[];
  const related=byEvidence.get(recordId)||[];
  if(related.length){
   // The evidence table is used for A4 too. Require explicit typed association; a matching untyped ID is not enough.
   if(!a4Rows||a4Ids.has(recordId)||recordCounts.get(recordId)!==1||related.length>10){review.push({...identity,reason:'evidence-needs-lossless-adapter'});continue;}
   let invalid=false;
   for(const file of related){
    const item=evidenceBytes.get(file.evidence_source_id);
    if(file.parent_source_table!==type||file.status!=='linked'||!item||item.metadata?.user_id!==accountId||item.metadata?.parent_record_id!==recordId||item.metadata?.parent_source_table!==type||item.metadata?.evidence_source_id!==file.evidence_source_id||!['image/png','image/jpeg','image/webp','application/pdf'].includes(file.content_type)){invalid=true;break;}
    let bytes;
    try{bytes=item.blob instanceof Blob?new Uint8Array(await item.blob.arrayBuffer()):Uint8Array.from(atob(item.bytes),c=>c.charCodeAt(0));}catch{invalid=true;break;}
    if(!bytes.length||bytes.length>5*1024*1024||bytes.length!==item.size){invalid=true;break;}
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
    if(digest!==item.digest){invalid=true;break;}
    const png=bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10;
    const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
    const webp=String.fromCharCode(...bytes.subarray(0,4))==='RIFF'&&String.fromCharCode(...bytes.subarray(8,12))==='WEBP';
    const pdf=String.fromCharCode(...bytes.subarray(0,5))==='%PDF-';
    if(!({'image/png':png,'image/jpeg':jpeg,'image/webp':webp,'application/pdf':pdf}[file.content_type])){invalid=true;break;}
    let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
    if(pdf&&file.content_type==='application/pdf')recoveryFiles.push({id:file.evidence_source_id,name:String(file.file_name||'شاهد.pdf').slice(0,180),type:'application/pdf',size:bytes.length,digest,base64:btoa(binary)});
    else photos.push('data:'+file.content_type+';base64,'+btoa(binary));
   }
   if(invalid){review.push({...identity,reason:'evidence-needs-lossless-adapter'});continue;}
  }
  const preferred={attendance:'noor:attendance',interviews:'interview',counseling_cases:'case',referrals:'referral',committees:'noor:committee',plan_tasks:'noor:plan'};
  const template=catalog.find(t=>t.title===TEMPLATE[type])||catalog.find(t=>t.sourceTemplateId===preferred[type])||catalog.find(t=>t.canonicalTitle===TEMPLATE[type]);
  if(!template){review.push({...identity,reason:'template-missing'});continue;}
  let fields;
  try{fields=parseFields(row.fields_json)}catch{review.push({...identity,reason:'field-review-required'});continue;}
  if(typeof row.title!=='string'||!row.title.trim()||!Object.values(fields).some(x=>x.trim())){
   review.push({...identity,reason:'insufficient-content'});continue;
  }
  const date=typeof row.date_hijri==='string'?row.date_hijri.match(/^(14\d{2})[-/](\d{1,2})[-/](\d{1,2})$/):null;
  if(row.date_hijri!=null&&row.date_hijri!==''&&(!date||+date[2]<1||+date[2]>12||+date[3]<1||+date[3]>30)){
   review.push({...identity,reason:'date-review-required'});continue;
  }
  if(row.status!=null&&typeof row.status!=='string'){review.push({...identity,reason:'status-review-required'});continue;}
  candidates.push({
   id:docId,title:row.title,kind:template.title,group:template.group,subgroup:template.subgroup||'',
   fields,body:Object.entries(fields).map(([k,v])=>k+': '+v).join('\n\n'),
   hijriDate:row.date_hijri||'',status:row.status??'',studentKey:row.student_key||(linked.size===1?[...linked][0]:null),
   studentName:typeof row.student_name==='string'?row.student_name:'',
   studentKeys:[...linked],photos,recoveryFiles,accountOrigin:{kind:'guidance',type,id:recordId},
   // Raw field data remains separate from editable fields. Never send this to external services.
   recoveryOriginal:{fieldsJson:row.fields_json,createdAt:row.created_at??null,updatedAt:row.updated_at??null,
    originalStatus:row.status,originalDate:row.date_hijri}
  });
 }
 return {accountId,candidates,review,existing,canWrite:false,canDelete:false};
}

// Conservative A4 adapter. Complex source formats, signatures and linked evidence
// stay in the encrypted package and existing archive until a lossless adapter exists.
export async function stageAccountRecovery({accountId,remote,local,catalog}){
 const s=remote.snapshots;
 const base=await stageGuidanceRecovery({accountId,entries:s.docs_guidance_entries,links:s.docs_guidance_links,students:s.docs_students,evidence:s.docs_evidence_files,verifiedEvidence:remote.evidence,a4:s.docs_a4_records,local,catalog});
 const rows=requireScoped(s.docs_a4_records,accountId),links=requireScoped(s.docs_a4_student_links,accountId),aliases=requireScoped(s.docs_a4_dedupe_aliases,accountId),prepared=requireScoped(s.docs_a4_prepared,accountId),students=requireScoped(s.docs_students,accountId),files=requireScoped(s.docs_evidence_files,accountId);
 const guidance=requireScoped(s.docs_guidance_entries,accountId),seen=new Set();
 const a4Candidates=[],a4Review=[],a4Existing=[];
 const known=new Set(students.map(r=>r.student_key));
 const isEmpty=v=>v===undefined||v===null||v===''||(Array.isArray(v)&&!v.length);
 const supportedPayload=new Set(['template_type','template_label','form_fields','title','status','hijri_date','report_date','document_number','academic_term','school_name','education_department','student_name','attachments','signers','created_at','updated_at']);
 for(const row of rows){
  const id=row.source_record_id;
  const review=reason=>a4Review.push({kind:'a4',recordId:id,reason});
  if(typeof id!=='string'||!id.trim()||id.length>250||seen.has(id)){review('a4-invalid-or-duplicate-id');continue;}
  seen.add(id);
  if(rows.filter(r=>r.source_record_id===id).length!==1){review('a4-duplicate-origin');continue;}
  if(local.some(d=>d.sourceA4===id)){a4Existing.push({kind:'a4',recordId:id});continue;}
  if(aliases.some(a=>a.duplicate_source_id===id||a.canonical_source_id===id)){review('a4-alias-review');continue;}
  if(guidance.some(g=>g.source_record_id===id)||/^unified:|^counselor-rewrite:/.test(id)){review('a4-possible-shared-origin');continue;}
  if(files.some(f=>f.parent_record_id===id)||prepared.some(p=>p.source_record_id===id)){review('a4-evidence-or-prepared-review');continue;}
  let p;
  try{p=JSON.parse(row.payload_json);}catch{review('a4-invalid-payload');continue;}
  if(!isObject(p)||Object.entries(p).some(([k,v])=>!supportedPayload.has(k)&&!isEmpty(v))||!isEmpty(p.attachments)||!isEmpty(p.signers)||!isObject(p.form_fields)){review('a4-complex-payload');continue;}
  const matches=catalog.filter(t=>p.template_type?t.sourceTemplateId===p.template_type:t.title===p.template_label);
  if(matches.length!==1){review('a4-template-review');continue;}
  const t=matches[0],fields={},defs=[];
  let invalid=false;
  for(const [key,value] of Object.entries(p.form_fields)){
   if(value==null)continue;
   if(!['string','number','boolean'].includes(typeof value)||/^data:/i.test(String(value))||String(value).length>25000||metadata.test(fieldLabel(key))){invalid=true;break;}
   const def=(t.officialDefinitions||[]).find(f=>f.key===key||f.label===key);
   const label=def?.label||((t.fields||[]).some(f=>f.split('|')[0]===key)?key:'');
   if(!label||label.includes('|')||label.length>110||['__proto__','constructor','prototype'].includes(label)||own(fields,label)){invalid=true;break;}
   fields[label]=String(value);defs.push({key,label,kind:def?.kind||'textarea',options:Array.isArray(def?.options)?def.options:[]});
  }
  if(invalid||!Object.values(fields).some(v=>v.trim())){review('a4-field-review');continue;}
  const linked=new Set(links.filter(l=>l.source_record_id===id).map(l=>l.student_key));
  if(row.student_key)linked.add(row.student_key);
  if(linked.size>1||[...linked].some(k=>!known.has(k))){review('a4-student-link-review');continue;}
  const date=p.hijri_date||p.report_date||row.date_text;
  const d=typeof date==='string'?date.match(/^(14\d{2})[-/](\d{1,2})[-/](\d{1,2})$/):null;
  if(!d||+d[2]<1||+d[2]>12||+d[3]<1||+d[3]>30||typeof row.status!=='string'||typeof row.title!=='string'||!row.title.trim()){review('a4-date-status-title-review');continue;}
  if(p.status&&p.status!==row.status||p.title&&p.title!==row.title){review('a4-metadata-conflict');continue;}
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['a4',id])));
  const nativeId='docs-a4-recovery-v1:'+Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
  if(local.some(r=>r.id===nativeId)){review('a4-local-id-conflict');continue;}
  a4Candidates.push({id:nativeId,sourceA4:id,sourceA4Kind:row.kind||'',sourceTemplateId:p.template_type||null,sourceTemplateLabel:p.template_label||t.title,studentLinkReviewed:true,title:row.title,kind:t.title,group:t.group,subgroup:t.subgroup||'',fields,a4FieldDefinitions:defs,body:Object.entries(fields).map(([k,v])=>k+': '+v).join('\n\n'),status:row.status,hijriDate:date,number:String(p.document_number||''),term:String(p.academic_term||''),school:String(p.school_name||''),department:String(p.education_department||''),studentKey:[...linked][0]||null,studentName:String(p.student_name||''),photos:[],signers:[]});
 }
 return {...base,candidates:[...base.candidates,...a4Candidates],review:[...base.review,...a4Review],existing:[...base.existing,...a4Existing],a4Pending:a4Review.length,a4Ready:a4Candidates.length};
}
