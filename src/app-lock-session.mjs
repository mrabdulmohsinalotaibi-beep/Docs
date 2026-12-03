import {createLockVerifier,verifyLockSecret,idleLockDue} from './app-lock-verifier.mjs';

// Dedicated storage namespace deliberately excluded from account backup settings.
export function createScreenLock({storage,accountId,clock=Date.now,onChange=()=>{}}) {
 if(typeof accountId!=='string'||!/^usr_[\w-]{10,}$/.test(accountId)) throw Error('Invalid account');
 const key='docs-screen-lock:v1:'+accountId;
 let record=null, locked=false, busy=false, disposed=false, last=clock();
 function read(){const raw=storage.getItem(key);if(raw===null)return null;const r=JSON.parse(raw);
  if(!r||!r.verifier||r.verifier.version!==1||!/^[a-f0-9]{32}$/.test(r.verifier.salt)||!/^[a-f0-9]{64}$/.test(r.verifier.digest)||![1,5,10,15,30].includes(r.minutes)||!Number.isSafeInteger(r.failures)||r.failures<0||!Number.isFinite(r.retryAt))throw Error('Invalid screen lock configuration');return r;}
 function save(next){storage.setItem(key,JSON.stringify(next));record=next;}
 function state(){return {enabled:!!record,locked,minutes:record?.minutes??5,retryAt:record?.retryAt??0,busy};}
 function emit(){onChange(state());}
 function check(){if(disposed)throw Error('Session closed');if(busy)throw Error('Operation in progress');}
 record=read();locked=!!record;
 return Object.freeze({
  state,
  async enable(secret,minutes=5){check();if(record||locked||![1,5,10,15,30].includes(minutes))throw Error('Cannot enable');
   busy=true;try{const verifier=await createLockVerifier(secret);if(disposed)return false;save({verifier,minutes,failures:0,retryAt:0});last=clock();return true;}finally{busy=false;if(!disposed)emit();}},
  lock(){if(!disposed&&record){locked=true;emit();}},
  activity(){if(!disposed&&!locked){if(record&&idleLockDue(last,clock(),record.minutes)){locked=true;emit();}else last=clock();}},
  tick(){if(!disposed&&record&&!locked&&idleLockDue(last,clock(),record.minutes)){locked=true;emit();}},
  async unlock(secret){check();if(!record||!locked||clock()<record.retryAt)return false;
   busy=true;try{const valid=await verifyLockSecret(secret,record.verifier);if(disposed)return false;
    if(!valid){const failures=Math.min(20,record.failures+1);save({...record,failures,retryAt:clock()+Math.min(300000,1000*2**failures)});return false;}
    save({...record,failures:0,retryAt:0});locked=false;last=clock();return true;
   }finally{busy=false;if(!disposed)emit();}},
  setMinutes(minutes){check();if(!record||locked||![1,5,10,15,30].includes(minutes))throw Error('Cannot change duration');save({...record,minutes});emit();},
  async disable(secret){check();if(!record||locked||clock()<record.retryAt)return false;busy=true;
   try{const valid=await verifyLockSecret(secret,record.verifier);if(disposed)return false;
    if(!valid){const failures=Math.min(20,record.failures+1);save({...record,failures,retryAt:clock()+Math.min(300000,1000*2**failures)});return false;}
    storage.removeItem(key);record=null;return true;
   }finally{busy=false;if(!disposed)emit();}},
  dispose(){disposed=true;locked=true;record=null;}
 });
}
