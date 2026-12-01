// Encrypted, self-verifying staging envelope. No document-store mutation.
// Uses the existing Docs backup encryption/decryption functions supplied by the caller.
// Do not pass the decrypted package into the normal editor, sync or AI.
const FORMAT='ATHAT-DOCS-ACCOUNT-RECOVERY-STAGING';
const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
const encode=bytes=>{let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s)};
const decode=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
function session(guard){if(typeof guard!=='function'||guard()!==true)throw Error('Recovery session changed')}
function scope(accountId,localBackup,remote){
 if(typeof accountId!=='string'||!accountId||localBackup?.accountId!==accountId||remote?.accountId!==accountId||!Array.isArray(localBackup.documents)||!Array.isArray(localBackup.mirrorResponses??localBackup.responses)||!Array.isArray(localBackup.mirrorFiles??localBackup.files)||!Array.isArray(remote.evidence)||remote.coverage!=='repeat-read-verified-not-atomic')throw Error('Recovery package account or inventory mismatch');
 const expected=['docs_guidance_entries','docs_guidance_links','docs_students','docs_evidence_files','docs_a4_records','docs_a4_student_links','docs_a4_dedupe_aliases','docs_a4_prepared','docs_care_categories','docs_student_care','docs_student_record_edits'];
 for(const table of expected){const s=remote.snapshots?.[table];if(s?.accountId!==accountId||s.complete!==true||!Array.isArray(s.rows)||s.rows.some(r=>r?.user_id!==accountId))throw Error('Incomplete or foreign export');}
}
function stable(value){if(Array.isArray(value))return value.map(stable);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])]));return value;}
async function validatePackage(payload,accountId,guard){
 if(payload?.format!==FORMAT||payload.version!==1||payload.accountId!==accountId)throw Error('Invalid recovery package');
 scope(accountId,payload.localBackup,payload.remote);
 const {remote}=payload,expected=new Map();
 for(const row of remote.snapshots.docs_evidence_files.rows){
  if(typeof row.evidence_source_id!=='string'||expected.has(row.evidence_source_id))throw Error('Ambiguous evidence metadata');
  expected.set(row.evidence_source_id,row);
 }
 for(const table of Object.values(remote.snapshots)){
  session(guard);if(table.digest!==await sha(new TextEncoder().encode(JSON.stringify(stable(table.rows)))))throw Error('Export table integrity mismatch');
 }
 const seen=new Set();
 for(const file of remote.evidence){
  session(guard);
  if(seen.has(file.id)||!expected.has(file.id)||JSON.stringify(stable(file.metadata))!==JSON.stringify(stable(expected.get(file.id)))||typeof file.bytes!=='string')throw Error('Evidence inventory mismatch');
  const bytes=decode(file.bytes);
  if(!bytes.length||bytes.length!==file.size||await sha(bytes)!==file.digest)throw Error('Evidence integrity mismatch');
  seen.add(file.id);
 }
 if(seen.size!==expected.size)throw Error('Evidence incomplete');
 session(guard);return payload;
}
export async function sealRecoveryStaging({accountId,localBackup,remote,password,guard,encrypt,decrypt}={}){
 session(guard);scope(accountId,localBackup,remote);
 if(typeof password!=='string'||password.length<12||typeof encrypt!=='function'||typeof decrypt!=='function')throw Error('Recovery password or encryption unavailable');
 // Existing local backup must already be its JSON-safe export representation.
 // Reject any serialization loss instead of silently dropping binary data or undefined values.
 const before=structuredClone(localBackup);
 const plain=JSON.stringify(before,(_k,v)=>{if(v===undefined||typeof v==='function'||typeof v==='symbol'||(v&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)!==Object.prototype&&Object.getPrototypeOf(v)!==null))throw Error('Local backup must be JSON-safe');return v;});
 const files=[];
 for(const file of remote.evidence){
  session(guard);if(!(file.blob instanceof Blob))throw Error('Evidence bytes unavailable');
  const {blob,...meta}=file;files.push({...meta,bytes:encode(new Uint8Array(await blob.arrayBuffer()))});
 }
 const payload={format:FORMAT,version:1,accountId,localBackup:JSON.parse(plain),remote:{...remote,evidence:files}};
 await validatePackage(payload,accountId,guard);
 const envelope=await encrypt(payload,password);session(guard);
 const decoded=await decrypt(envelope,password);session(guard);
 await validatePackage(decoded,accountId,guard);
 if(await sha(new TextEncoder().encode(JSON.stringify(payload)))!==await sha(new TextEncoder().encode(JSON.stringify(decoded))))throw Error('Recovery encryption roundtrip mismatch');
 session(guard);
 return {envelope,summary:{documents:localBackup.documents.length,tables:Object.keys(remote.snapshots).length,evidence:files.length,roundtripVerified:true},canWrite:false};
}
export async function openRecoveryStaging({accountId,envelope,password,guard,decrypt}={}){
 session(guard);if(typeof decrypt!=='function')throw Error('Recovery decryption unavailable');
 const payload=await decrypt(envelope,password);session(guard);
 return validatePackage(payload,accountId,guard);
}
