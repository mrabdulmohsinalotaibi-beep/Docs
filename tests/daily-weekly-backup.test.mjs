import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const page=fs.readFileSync(new URL('../src/page.html',import.meta.url),'utf8');
const start=page.indexOf('function docsBackupDay(');
const end=page.indexOf('let docsDailyBackupBusy=',start);
const day=vm.runInNewContext(page.slice(start,end)+';docsBackupDay');
test('Riyadh midnight and Sunday through Saturday slots',()=>{
 const sat=day(new Date('2026-12-05T20:59:59Z'));
 const sun=day(new Date('2026-12-05T21:00:00Z'));
 assert.equal(sat.slot,7);assert.equal(sun.slot,1);assert.equal(sun.day,'2026-12-06');
 assert.equal(day(new Date('2026-12-12T21:00:00Z')).filename,sun.filename);
 for(let i=0;i<7;i++)assert.equal(day(new Date(Date.UTC(2026,11,6+i))).slot,i+1);
});
test('weekly replacement is atomic and reminder is account scoped',()=>{
 assert.match(page,/store\.put\(record\);[\s\S]*?store\.delete\(item\.id\)/);
 assert.match(page,/docs-daily-reminder-v1-/);
 assert.match(page,/docsSaveWeekdayBackup\(typeof window\.showSaveFilePicker==='function'\)/);
 assert.match(page,/قد ينزّل ملفًا إضافيًا بدل الاستبدال/);
 assert.match(page,/docs:auto-sync-now/);
});
