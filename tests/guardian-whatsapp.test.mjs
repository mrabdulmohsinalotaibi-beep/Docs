import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const page=readFileSync(new URL('../src/page.html',import.meta.url),'utf8');
const digits=page.match(/^function docsLatinDigits\(input\).+$/m)[0];
const block=page.slice(page.indexOf('function docsGuardianWhatsAppNumber('),page.indexOf('function docsStudentGuardianWhatsApp('));
const phone=runInNewContext(digits+'\n'+block+'\n docsGuardianWhatsAppNumber');
test('guardian WhatsApp targets one well-formed mobile only',()=>{
 for(const number of ['٠٥٠ ١٢٣ ٤٥٦٧','۵۰۱۲۳۴۵۶۷','+966501234567','00966501234567','966-50-123-4567'])
  assert.equal(phone(number),'966501234567');
 assert.equal(phone('+44 7700 900123'),'447700900123');
 for(const number of ['',null,'050','0501234567 / 0502223333','0501234567 ext 2','0111234567','+9660501234567','0','0501234567?text=abc','0501234567,0502223333'])
  assert.equal(phone(number),'');
});
