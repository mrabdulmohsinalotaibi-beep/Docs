import {createLockVerifier,verifyLockSecret,idleLockDue} from './app-lock-verifier.mjs';

const lockDurations = [1,5,10,15,30];
export function screenLockStorageKey(accountId){
 if(typeof accountId!=='string'||!/^usr_[\w-]{10,}$/.test(accountId))throw Error('Invalid account');
 return 'docs-screen-lock:v1:'+accountId;
}
export function createScreenLock({storage,accountId,clock=Date.now,onChange=()=>{}}){
 const key=screenLockStorageKey(accountId);
 let record=null,damaged=false,unavailable=false,locked=false,busy=false,disposed=false,last=clock(),revision=0;
 function read(){
  let raw;
  try{raw=storage?.getItem(key)}catch{raw=undefined}
  if(raw===undefined)return {record:null,damaged:false,unavailable:true};
  if(raw===null)return {record:null,damaged:false,unavailable:false};
  try{
   const r=JSON.parse(raw),v=r?.verifier;
   if(v?.version!==1||!/^[a-f0-9]{32}$/.test(v.salt)||!/^[a-f0-9]{64}$/.test(v.digest)||
    !lockDurations.includes(r.minutes)||!Number.isSafeInteger(r.failures)||r.failures<0||r.failures>20||
    !Number.isSafeInteger(r.retryAt)||r.retryAt<0)throw Error('Invalid screen lock configuration');
   return {record:r,damaged:false,unavailable:false};
  }catch{return {record:null,damaged:true,unavailable:false}}
 }
 function state(){return {enabled:!!record,damaged,unavailable,locked,minutes:record?.minutes??5,retryAt:record?.retryAt??0,busy};}
 function emit(){if(!disposed)onChange(state());}
 function verifiedRecordToken(r){return r?.verifier?.salt+':'+r?.verifier?.digest}
 function sync(){
  const n=read(),different=verifiedRecordToken(record)!==verifiedRecordToken(n.record)||damaged!==n.damaged||unavailable!==n.unavailable;
  // If reading storage fails after a lock was configured, don't reveal the screen.
  if(n.unavailable){unavailable=true;if(record||damaged)locked=true;return}
  ({record,damaged,unavailable}=n);
  if(different){revision++;locked=!!record||damaged}
 }
 function save(next){storage.setItem(key,JSON.stringify(next));record=next;}
 function clear(){storage.removeItem(key);record=null;damaged=false;unavailable=false;locked=false;revision++;}
 function allowed(){if(disposed||busy)return false;sync();return !unavailable;}
 function fail(){
  const failures=Math.min(20,record.failures+1);
  save({...record,failures,retryAt:clock()+Math.min(300000,1000*2**failures)});
 }
 sync();
 return Object.freeze({
  state,
  reload(){if(!disposed){sync();emit();}},
  async enable(secret,minutes=5){
   if(!allowed()||record||locked||!lockDurations.includes(minutes))return false;
   const base=revision;busy=true;emit();
   try{const verifier=await createLockVerifier(secret);if(disposed)return false;sync();if(revision!==base||record||unavailable)return false;
    save({verifier,minutes,failures:0,retryAt:0});last=clock();return true;
   }finally{busy=false;emit();}
  },
  lock(){if(!disposed&&record&&!locked){locked=true;emit();}},
  activity(){if(!disposed&&!locked){if(record&&idleLockDue(last,clock(),record.minutes)){locked=true;emit();}else last=clock();}},
  tick(){if(!disposed&&record&&!locked&&idleLockDue(last,clock(),record.minutes)){locked=true;emit();}},
  async changeWithSecret(secret,operation){
   if(!allowed()||!record||clock()<record.retryAt)return false;
   if((operation==='unlock')!==locked)return false;
   if(!['unlock','disable',...lockDurations].includes(operation))return false;
   const base=revision,previous=record;busy=true;emit();
   try{
    const valid=await verifyLockSecret(secret,previous.verifier);
    if(disposed)return false;sync();if(revision!==base||unavailable||clock()<record.retryAt)return false;
    // An idle lock may occur while checking a change in settings. Never reveal that lock implicitly.
    if(operation==='disable'&&locked)return false;
    if(!valid){fail();return false}
    if(operation==='disable'){clear();return true}
    save({...record,minutes:typeof operation==='number'?operation:record.minutes,failures:0,retryAt:0});
    if(operation==='unlock')locked=false;
    last=clock();return true;
   }finally{busy=false;emit();}
  },
  // Only the view may call this after the same signed-in account is reverified.
  resetVerified(){if(!allowed()||!locked)return false;clear();emit();return true;},
  dispose(){disposed=true;locked=true;record=null;revision++;}
 });
}
