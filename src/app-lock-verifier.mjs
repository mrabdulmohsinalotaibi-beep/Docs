// Local screen-lock verifier. Not an encryption key or an authorization boundary.
const rounds = 600000;
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');
const unhex = value => Uint8Array.from(value.match(/../g), b => parseInt(b,16));
function validSecret(secret) {
  return typeof secret === 'string' && secret.length >= 8 && secret.length <= 128;
}
async function derive(secret,salt) {
  const key = await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),'PBKDF2',false,['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:rounds},key,256));
}
export async function createLockVerifier(secret) {
  if (!validSecret(secret)) throw new Error('Invalid lock passphrase length');
  const salt=crypto.getRandomValues(new Uint8Array(16));
  return {version:1, salt:hex(salt), digest:hex(await derive(secret,salt))};
}
export async function verifyLockSecret(secret, record) {
  if (!validSecret(secret) || !record || record.version!==1 ||
      typeof record.salt!=='string' || !/^[a-f0-9]{32}$/.test(record.salt) ||
      typeof record.digest!=='string' || !/^[a-f0-9]{64}$/.test(record.digest)) return false;
  const actual=await derive(secret,unhex(record.salt)), expected=unhex(record.digest);
  let diff=0;
  for(let i=0;i<expected.length;i++) diff |= actual[i]^expected[i];
  return diff===0;
}
export function idleLockDue(lastActivity, now, minutes) {
  if (!Number.isFinite(lastActivity)||!Number.isFinite(now)||![1,5,10,15,30].includes(minutes)) return true;
  return now < lastActivity || now-lastActivity >= minutes*60000;
}
