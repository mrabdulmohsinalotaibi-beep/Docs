// Browser-side recovery export. No POST, no upload, no deletion.
// The application supplies the authenticated account and a session guard.
// Repeated reads detect observed changes; they are not a database snapshot guarantee.
const tables=['docs_guidance_entries','docs_guidance_links','docs_students','docs_evidence_files','docs_a4_records','docs_a4_student_links','docs_a4_dedupe_aliases','docs_a4_prepared','docs_care_categories','docs_student_care','docs_student_record_edits'];
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const sha256=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
function stable(value){
 if(Array.isArray(value))return value.map(stable);
 if(object(value))return Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])]));
 return value;
}
const digestRows=rows=>sha256(new TextEncoder().encode(JSON.stringify(stable(rows))));
export async function collectRecoveryExport({accountId,guard,readPage,readEvidence,maxRows=20000,maxBytes=128*1024*1024}={}){
 if(typeof accountId!=='string'||!accountId||typeof guard!=='function'||typeof readPage!=='function'||typeof readEvidence!=='function'||!Number.isSafeInteger(maxRows)||maxRows<1||!Number.isSafeInteger(maxBytes)||maxBytes<1)throw Error('Invalid recovery context');
 const check=()=>{if(guard()!==true)throw Error('Recovery session changed')};
 async function readAll(table){
  const rows=[];let offset=0;
  for(;;){
   check();const page=await readPage({table,offset});check();
   if(!page?.ok||page.table!==table||page.offset!==offset||!Array.isArray(page.rows)||page.rows.length>100||typeof page.hasMore!=='boolean'||(page.hasMore&&page.rows.length!==100)||page.rows.some(row=>!object(row)||row.user_id!==accountId))
    throw Error('Invalid or foreign export page');
   rows.push(...page.rows);
   if(rows.length>maxRows)throw Error('Recovery row limit reached');
   if(!page.hasMore)break;
   offset+=page.rows.length;
  }
  const digest=await digestRows(rows);check();
  return {accountId,complete:true,rows,digest};
 }
 const snapshots=Object.create(null);
 for(const table of tables)snapshots[table]=await readAll(table);
 const evidence=[],seen=new Set();let totalBytes=0;
 // Do not assign untyped parent_record_id to a guidance record here.
 // Retain every file's exact metadata and bytes separately, including unlinked files.
 for(const row of snapshots.docs_evidence_files.rows){
  check();const id=row.evidence_source_id;
  if(typeof id!=='string'||! /^[0-9a-f-]{36}$/i.test(id)||seen.has(id))
   throw Error('Ambiguous evidence identity');
  seen.add(id);
  const file=await readEvidence(id);check();
  if(!(file instanceof Blob)||!file.size)throw Error('Evidence missing or empty');
  totalBytes+=file.size;if(totalBytes>maxBytes)throw Error('Recovery evidence size limit reached');
  const digest=await sha256(await file.arrayBuffer());check();
  evidence.push({id,metadata:structuredClone(row),blob:file,digest,size:file.size});
 }
 // Check all tables again after attachments have been fetched.
 for(const table of tables){
  const next=await readAll(table);
  if(next.digest!==snapshots[table].digest)throw Error('Account data changed during export');
 }
 check();
 return {accountId,snapshots,evidence,totalBytes,coverage:'repeat-read-verified-not-atomic',canWrite:false,canDelete:false};
}
export function browserRecoveryReaders(fetcher=fetch){
 const options={method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error'};
 return {
  async readPage({table,offset}){
   if(!tables.includes(table)||!Number.isSafeInteger(offset)||offset<0)throw Error('Invalid table or offset');
   const response=await fetcher('/api/account/device-export?table='+encodeURIComponent(table)+'&offset='+offset,options);
   if(!response.ok)throw Error('Account export unavailable');
   return response.json();
  },
  async readEvidence(id){
   if(typeof id!=='string'||! /^[0-9a-f-]{36}$/i.test(id))throw Error('Invalid evidence ID');
   const response=await fetcher('/api/account/evidence-export?id='+encodeURIComponent(id),options);
   if(!response.ok)throw Error('Account evidence unavailable');
   return response.blob();
  }
 };
}
