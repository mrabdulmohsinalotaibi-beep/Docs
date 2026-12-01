// Pure read-only reconciliation. This module never reads storage or performs network I/O.
// The caller must supply snapshots collected under the same authenticated account.
const TYPES = new Set(['attendance','interviews','counseling_cases','referrals','programs','committees','plan_tasks']);
const id = v => typeof v === 'string' && v.trim() === v && v.length > 0 && v.length <= 512 ? v : null;
const key = (kind, type, recordId) => JSON.stringify([kind,type,recordId]);
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
function identity(row,kind){
 if(!row || typeof row !== 'object')return null;
 const recordId=id(row.source_record_id);
 if(!recordId)return null;
 if(kind==='guidance'&&!TYPES.has(row.source_table))return null;
 return key(kind,kind==='guidance'?row.source_table:null,recordId);
}
function localIdentity(row){
 if(!row||typeof row!=='object')return null;
 const links=[];
 if(id(row.sourceA4))links.push(key('a4',null,row.sourceA4));
 // Reserved provenance for the eventual guidance promotion adapter.
 if(row.accountOrigin?.kind==='guidance'&&TYPES.has(row.accountOrigin.type)&&id(row.accountOrigin.id))
  links.push(key('guidance',row.accountOrigin.type,row.accountOrigin.id));
 return links;
}
/**
 * null index means unknown, never zero. No identity inference by name, title, or date.
 * All inputs are scoped envelopes, not untrusted cross-account records.
 * Results contain identifiers only: do not transmit them to analytics or logs.
 * No deletion, automatic merge, completion inference or migration writes are proposed.
 */
export function planAccountRecovery({accountId,local,guidance,a4}={}){
 if(!id(accountId))throw Error('Authenticated account required');
 for(const snapshot of [local,guidance,a4]){
  if(snapshot==null)continue;
  if(snapshot.accountId!==accountId||!Array.isArray(snapshot.rows))
   throw Error('Snapshot account mismatch or invalid rows');
 }
 if(!local)throw Error('Local inventory required');
 const localByOrigin=new Map(),localIds=new Map(),conflicts=new Set();
 let invalidLocal=0,independentLocal=0;
 for(const row of local.rows){
  const localId=id(row?.id),origins=localIdentity(row);
  if(!localId||!origins){invalidLocal++;continue;}
  if(localIds.has(localId)){invalidLocal++;for(const origin of [...localIds.get(localId),...origins])conflicts.add(origin);}
  localIds.set(localId,[...(localIds.get(localId)||[]),...origins]);
  if((own(row,'sourceA4')&&row.sourceA4!=null&&row.sourceA4!==''&&!id(row.sourceA4))||
     (own(row,'accountOrigin')&&row.accountOrigin!=null&&!(row.accountOrigin.kind==='guidance'&&TYPES.has(row.accountOrigin.type)&&id(row.accountOrigin.id)))){invalidLocal++;for(const origin of origins)conflicts.add(origin);continue;}
  if(origins.length!==1){if(!origins.length)independentLocal++;else{invalidLocal++;for(const origin of origins)conflicts.add(origin);}continue;}
  const origin=origins[0];
  if(!localByOrigin.has(origin))localByOrigin.set(origin,[]);
  localByOrigin.get(origin).push(localId);
 }
 const entries=[],summary={independentLocal,invalidLocal,localCount:local.rows.length};
 const seenOrigins=new Set();
 for(const [kind,snapshot] of [['guidance',guidance],['a4',a4]]){
  if(!snapshot){summary[kind]=null;continue;}
  const byKey=new Map();let invalid=0;
  for(const row of snapshot.rows){
   const origin=identity(row,kind);
   if(!origin){invalid++;continue;}
   if(!byKey.has(origin))byKey.set(origin,[]);
   byKey.get(origin).push(row);
  }
  const counts={indexed:byKey.size,invalid,existing:0,needsDetail:0,review:0};
  for(const [origin,rows] of byKey){
   seenOrigins.add(origin);
   const [,type,recordId]=JSON.parse(origin),matches=localByOrigin.get(origin)||[];
   // Repeated index entries may describe multiple student links; preserve and review,
   // rather than assuming either that they are duplicate documents or safe to collapse.
   const action=rows.length!==1||matches.length>1||conflicts.has(origin)?'review':
     matches.length===1?'existing':'needs-detail';
   if(action==='review')counts.review++;
   else if(action==='existing')counts.existing++;
   else counts.needsDetail++;
   entries.push({kind,type,recordId,action,localIds:[...matches],indexOccurrences:rows.length});
  }
  summary[kind]=counts;
 }
 let unmatchedLocalOrigins=0;
 for(const origin of localByOrigin.keys())if(!seenOrigins.has(origin))unmatchedLocalOrigins++;
 return {accountId,summary:{...summary,unmatchedLocalOrigins},
  entries,coverage:guidance&&a4?'indexes-present-not-verified-complete':'unknown-index',
  canWrite:false,canDelete:false};
}
