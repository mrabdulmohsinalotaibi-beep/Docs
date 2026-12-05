import test from 'node:test';
import assert from 'node:assert/strict';
import {createScreenLock,screenLockStorageKey} from '../src/app-lock-session.mjs';
const a='usr_account_screenlock_a',b='usr_account_screenlock_b';
function fixture(){
 const data=new Map();
 const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 let now=1000;
 return {data,storage,clock:()=>now,advance:n=>{now+=n}};
}
test('screen lock is opt-in, tab startup protected, idle and throttling survive account reload',async()=>{
 const f=fixture(),lock=createScreenLock({...f,accountId:a});
 const key=screenLockStorageKey(a),phrase='عبارة قفل تجريبية';
 assert.equal(lock.state().locked,false);
 assert.equal(await lock.enable(phrase,1),true);
 assert.doesNotMatch(f.data.get(key),new RegExp(phrase));
 const second=createScreenLock({...f,accountId:a});
 assert.equal(second.state().locked,true);
 assert.equal(createScreenLock({...f,accountId:b}).state().enabled,false);
 f.advance(60000);lock.activity();assert.equal(lock.state().locked,true);
 assert.equal(await second.changeWithSecret('عبارة خاطئة 123','unlock'),false);
 const retry=second.state().retryAt;assert.ok(retry>f.clock());
 assert.equal(await lock.changeWithSecret(phrase,'unlock'),false,'other tab observes persisted delay');
 const reload=createScreenLock({...f,accountId:a});assert.equal(reload.state().retryAt,retry);
 f.advance(2000);assert.equal(await reload.changeWithSecret(phrase,'unlock'),true);
 assert.equal(await reload.changeWithSecret(phrase,10),true);
 f.advance(1000);reload.tick();assert.equal(reload.state().locked,false);
 assert.equal(await reload.changeWithSecret(phrase,'disable'),true);
 assert.ok(!f.data.has(key));
});
test('corrupt settings protect the screen; only verified reset deletes the dedicated record',async()=>{
 const f=fixture(),key=screenLockStorageKey(a);
 f.data.set(key,'{corrupt');f.data.set('arbitrary-other-record','leave intact');
 const lock=createScreenLock({...f,accountId:a});
 assert.equal(lock.state().damaged,true);
 assert.equal(lock.state().locked,true);
 assert.equal(await lock.changeWithSecret('a new phrase','unlock'),false);
 assert.equal(lock.resetVerified(),true);
 assert.equal(lock.state().locked,false);
 assert.deepEqual([...f.data.keys()],['arbitrary-other-record']);
});
test('an unfinished verifier attempt cannot write into a closed session',async()=>{
 const f=fixture(),lock=createScreenLock({...f,accountId:a});
 const pending=lock.enable('synthetic passphrase',5);
 lock.dispose();
 assert.equal(await pending,false);
 assert.equal(f.data.size,0);
});
test('cross-tab removal/creation reconciles configuration without changing other accounts',async()=>{
 const f=fixture(),first=createScreenLock({...f,accountId:a}),second=createScreenLock({...f,accountId:a});
 const phrase='some synthetic phrase';
 assert.equal(await first.enable(phrase,5),true);
 second.reload();assert.equal(second.state().locked,true);
 assert.equal(await second.changeWithSecret(phrase,'unlock'),true);
 assert.equal(await second.changeWithSecret(phrase,'disable'),true);
 first.reload();assert.equal(first.state().enabled,false);assert.equal(first.state().locked,false);
});
