import test from 'node:test';
import assert from 'node:assert/strict';
import {createScreenLock} from '../src/app-lock-session.mjs';
test('account isolation, relock, persistent cooldown and disable',async()=>{
 const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
 let now=1000000;const make=(accountId)=>createScreenLock({storage,accountId,clock:()=>now});
 const a=make('usr_aaaaaaaaaa');
 await a.enable('strong-passphrase',1);
 assert.equal(make('usr_bbbbbbbbbb').state().enabled,false);
 now+=60000;a.activity();assert.equal(a.state().locked,true);
 assert.equal(await a.unlock('wrong-secret'),false);
 const b=make('usr_aaaaaaaaaa');assert.equal(b.state().locked,true);
 assert.equal(await b.unlock('strong-passphrase'),false);
 now+=2000;assert.equal(await b.unlock('strong-passphrase'),true);
 b.setMinutes(10);assert.equal(b.state().minutes,10);
 assert.equal(await b.disable('strong-passphrase'),true);
 assert.equal(make('usr_aaaaaaaaaa').state().enabled,false);
 a.dispose();assert.throws(()=>a.setMinutes(5));
});
