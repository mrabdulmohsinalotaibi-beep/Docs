import test from 'node:test';
import assert from 'node:assert/strict';
import {buildAccountExcelSheets,buildAccountXlsx} from '../src/account-excel-export.mjs';
const sample={
 createdAt:'2026-12-04',completedTables:1,totalTables:11,
 documents:[{id:'00042',title:'عنوان طالب خاص <&>',studentName:'اسم خاص',status:'مكتمل',fields:{content:'=WEBSERVICE("https://invalid.local")',long:'أ'.repeat(41200)},password:'do-not-export',photos:['data:image/png;base64,omittedbytes']}],
 snapshots:[{record:{status:'مسودة',student_key:'private-key-42',fields:{note:'محتوى خاص'}}}],
 mirrorResponses:[{id:'/api/account/device-export?table=docs_students&offset=0',payload:{rows:[{id:'student-1',name:'اسم طالب أول'}]}},{id:'/api/account/device-export?table=docs_students&offset=200',payload:{rows:[{id:'student-1',name:'اسم طالب أول'}]}}],
 messages:[{text:'رسالة خاصة'}],planFiles:[{name:'خطة الفصل',file:new Blob(['binary-plan'])}],mirrorFiles:[{id:'file',name:'شاهد',blob:new Blob(['binary-evidence'])}],
};
test('private workbook represents sections, splits long values and omits credential/binary fields',()=>{
 const sheets=buildAccountExcelSheets(sample);
 const asJson=JSON.stringify(sheets);
 assert.match(asJson,/عنوان طالب خاص/);
 assert.match(asJson,/رسالة خاصة/);
 assert.doesNotMatch(asJson,/do-not-export|omittedbytes|binary-plan|binary-evidence/);
 const detail=sheets.find(s=>s.name==='تفاصيل المستندات');
 assert.equal(detail.rows.filter(r=>r[1]==='fields / long').length,2);
 assert.equal(sheets.find(s=>s.name==='الطلاب').rows.filter(r=>r[1]==='name').length,1);
});
test('review workbook does not contain IDs, file names, free-text or unrecognized statuses',()=>{
 const s=structuredClone(sample);s.documents.push({status:'عنوان شخصي غير معروف',title:'قيمة حساسة'});
 const asJson=JSON.stringify(buildAccountExcelSheets(s,{mode:'review'}));
 assert.doesNotMatch(asJson,/عنوان طالب|اسم خاص|00042|WEBSERVICE|invalid\.local|اسم طالب أول|رسالة خاصة|قيمة حساسة|شاهد|private-key|محتوى خاص|عنوان شخصي/);
 assert.match(asJson,/غير محددة|مكتمل/);
});
test('XLSX ZIP contains worksheets with literal strings instead of executable formulas',async()=>{
 const blob=buildAccountXlsx(sample);
 assert.equal(blob.type,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
 const bytes=Buffer.from(await blob.arrayBuffer());
 assert.equal(bytes.readUInt32LE(0),0x04034b50);
 const archive=bytes.toString('utf8');
 assert.match(archive,/inlineStr/);
 assert.match(archive,/&lt;&amp;&gt;/);
 assert.match(archive,/=WEBSERVICE\(&quot;/);
 assert.match(archive,/00042/);
 assert.doesNotMatch(archive,/<f>|do-not-export|omittedbytes/);
});
