import test from 'node:test';
import assert from 'node:assert/strict';
import {createLockVerifier,verifyLockSecret,idleLockDue} from '../src/app-lock-verifier.mjs';
test('salted local verifier accepts correct passphrase only',async()=>{
 const a=await createLockVerifier('local-passphrase-123');
 const b=await createLockVerifier('local-passphrase-123');
 assert.notEqual(a.salt,b.salt);
 assert.notEqual(a.digest,b.digest);
 assert.equal(await verifyLockSecret('local-passphrase-123',a),true);
 assert.equal(await verifyLockSecret('wrong-passphrase',a),false);
 assert.equal(await verifyLockSecret('local-passphrase-123',{...a,version:2}),false);
 assert.equal(await verifyLockSecret('local-passphrase-123',{...a,salt:'bad'}),false);
 await assert.rejects(createLockVerifier('1234'));
});
test('idle timeout is bounded and fails closed',()=>{
 assert.equal(idleLockDue(0,59999,1),false);
 assert.equal(idleLockDue(0,60000,1),true);
 assert.equal(idleLockDue(100,99,1),true);
 assert.equal(idleLockDue(0,1,0),true);
 assert.equal(idleLockDue(NaN,1,5),true);
});
