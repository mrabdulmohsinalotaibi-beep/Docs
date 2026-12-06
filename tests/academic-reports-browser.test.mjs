import {openSections} from './work-hub-fixture-nav.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {deflateRawSync} from 'node:zlib';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';

// Small synthetic XLSX with two sheets and no identifying fields outside literal fixture values.
function workbook(compress){
 const doc=(label,value)=>'<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>اسم الطالب</t></is></c><c r="B1" t="inlineStr"><is><t>'+label+'</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>اسم لا يعرض دال</t></is></c><c r="B2"><v>'+value+'</v></c></row></sheetData></worksheet>';
 const files={
  'xl/workbook.xml':'<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="الورقة الأولى" r:id="r1"/><sheet name="الورقة الثانية" r:id="r2"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
  'xl/worksheets/sheet1.xml':doc('لغتي',80),
  'xl/worksheets/sheet2.xml':doc('علوم',72)
 };
 const parts=[],entries=[];let offset=0;
 for(const [name,xml] of Object.entries(files)){
  const key=Buffer.from(name),raw=Buffer.from(xml),body=compress?deflateRawSync(raw):raw,method=compress?8:0;
  const open=Buffer.alloc(30);open.writeUInt32LE(0x04034b50);open.writeUInt16LE(20,4);open.writeUInt16LE(method,8);open.writeUInt32LE(body.length,18);open.writeUInt32LE(raw.length,22);open.writeUInt16LE(key.length,26);
  const item=Buffer.alloc(46);item.writeUInt32LE(0x02014b50);item.writeUInt16LE(20,4);item.writeUInt16LE(20,6);item.writeUInt16LE(method,10);item.writeUInt32LE(body.length,20);item.writeUInt32LE(raw.length,24);item.writeUInt16LE(key.length,28);item.writeUInt32LE(offset,42);
  parts.push(open,key,body);entries.push(item,key);offset+=open.length+key.length+body.length;
 }
 const central=Buffer.concat(entries),footer=Buffer.alloc(22),count=Object.keys(files).length;
 footer.writeUInt32LE(0x06054b50);footer.writeUInt16LE(count,8);footer.writeUInt16LE(count,10);footer.writeUInt32LE(central.length,12);footer.writeUInt32LE(offset,16);
 return Buffer.concat([...parts,central,footer]);
}

test('academic records and school reports are distinct, usable and scoped on phone and tablet', {timeout:55000}, async()=>{
 const user={id:'usr_academic_reports_fixture',name:'حساب تجريبي',loginIdentifier:'academic@example.invalid'};
 const students=[
  {key:'fixture-a',name:'اسم طالب تجريبي خاص ألف',grade:'الأول المتوسط',classroom:'1'},
  {key:'fixture-b',name:'اسم طالب تجريبي خاص باء',grade:'الأول المتوسط',classroom:'2'},
  {key:'fixture-c',name:'اسم طالب تجريبي خاص جيم',grade:'الثاني المتوسط',classroom:'1'}
 ];
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path.startsWith('/api/')){
   const payload=path==='/api/auth/me'?{ok:true,user}:{ok:true,students:path==='/api/students'?students:[],records:[],index:[],peers:[],categories:[],insights:{},rows:[],hasMore:false};
   res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify(payload));return;
  }
  const response=await worker.fetch(new Request('https://docs.athat.app'+path),{});
  res.writeHead(response.status,Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const origin='http://127.0.0.1:'+server.address().port;
  for(const viewport of [{width:390,height:800},{width:800,height:1150}]){
   const page=await browser.newPage({viewport,serviceWorkers:'block'}),errors=[];
   page.setDefaultTimeout(8000);
   const section=page.locator('#workspace-section');
   const home=()=>openSections(page);
   const jump=async(group,sub)=>{
    await openSections(page);await page.locator('#docsCompactHomeGrid [data-home-group="'+group+'"]').click();
    await section.locator('[data-subsection="'+sub+'"]').click();
   };
   try{
    await page.goto(origin);await page.locator('#authGate').waitFor({state:'hidden'});
    await page.evaluate(async uid=>{
     const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('athat-docs-unified-v2-'+uid);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
     try{await new Promise((resolve,reject)=>{
      const t=db.transaction('documents','readwrite'),s=t.objectStore('documents');
      const fixtures=[
       ['a','نتائج اختبار تجريبي','تحليل النتائج','fixture-a'],
       ['b','متابعة المتعثرين التجريبية','خطة الدعم','fixture-b'],
       ['c','تقرير إداري تجريبي','تقرير الإنجاز الأسبوعي',''],
       ['d','مواظبة صف تجريبي','سجل حصر الغياب والتأخير','fixture-c']
      ];
      for(const [id,title,kind,studentKey] of fixtures)s.put({id,title,kind,studentKey,status:'مكتمل',created:new Date().toISOString(),fields:{},body:'محتوى تجريبي'});
      t.oncomplete=resolve;t.onabort=()=>reject(t.error);
     });}finally{db.close()}
    },user.id);
    await page.reload();await page.locator('#authGate').waitFor({state:'hidden'});
    // Start feature error tracking after fixture setup. Reloading the first session
    // interrupts unrelated roster prefetches in WebKit.
    page.on('pageerror',e=>errors.push(e.message));
    await jump('student-affairs','achievement');
    assert.equal(await section.getByText('القياس والتقويم',{exact:true}).count(),0);
    const gradeTool=section.locator('#docsLocalGradeAnalysis');
    await gradeTool.locator('[data-grade-file]').setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from('اسم الطالب,رياضيات,علوم\nاسم لا يعرض ألف,٣٠/٥٠,70\nاسم لا يعرض باء,٨٠٪,80\nاسم لا يعرض جيم,١٥٠,60\n')});
    await gradeTool.getByRole('checkbox',{name:'رياضيات',exact:true}).check();
    assert.equal(await gradeTool.getByRole('checkbox',{name:'اسم الطالب',exact:true}).count(),0);
    await gradeTool.getByRole('button',{name:'احسب المؤشرات',exact:true}).click();
    assert.match(await gradeTool.locator('[data-grade-results]').textContent(),/المتوسط: 70٪.*الدرجات الصالحة: 2.*غير صالحة: 1/u);
    assert.doesNotMatch(await gradeTool.textContent(),/اسم لا يعرض/u);
    assert.ok(await gradeTool.evaluate(el=>el.scrollWidth<=el.clientWidth+2));
    const canInflate=await page.evaluate(()=>{try{return Boolean(new DecompressionStream('deflate-raw'))}catch{return false}});
    await gradeTool.locator('[data-grade-file]').setInputFiles({name:'synthetic.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:workbook(canInflate)});
    await gradeTool.getByRole('checkbox',{name:'لغتي',exact:true}).waitFor();
    await gradeTool.locator('[data-grade-sheet]').selectOption('1');
    await gradeTool.getByRole('checkbox',{name:'علوم',exact:true}).check();
    await gradeTool.getByRole('button',{name:'احسب المؤشرات',exact:true}).click();
    assert.match(await gradeTool.locator('[data-grade-results]').textContent(),/المتوسط: 72٪/u);
    assert.doesNotMatch(await gradeTool.textContent(),/اسم لا يعرض/u);

    await section.locator('[data-section-action="academic-results"]').click();
    const category=page.locator('#workspace-category');
    await category.locator('#docs').getByText('نتائج اختبار تجريبي',{exact:true}).first().waitFor();
    assert.equal(await category.locator('#docs').getByText('متابعة المتعثرين التجريبية',{exact:true}).count(),0);
    await page.getByRole('button',{name:'← العودة إلى التحصيل الدراسي',exact:true}).click();
    await section.locator('[data-section-action="academic-support"]').click();
    await category.locator('#docs').getByText('متابعة المتعثرين التجريبية',{exact:true}).first().waitFor();
    assert.equal(await category.locator('#docs').getByText('نتائج اختبار تجريبي',{exact:true}).count(),0);
    await page.getByRole('button',{name:'← العودة إلى التحصيل الدراسي',exact:true}).click();
    await section.locator('[data-section-action="academic-create-support"]').click();
    await page.locator('#editor').waitFor({state:'visible'});
    assert.match(await page.locator('#docTitle').inputValue(),/خطة الدعم/);
    await page.locator('#closeEditor').click();
    await home();await jump('documentation','reports');
    const reports=section.locator('#docsSchoolReports');
    await reports.getByText('الطلاب من دليل الحساب.',{exact:false}).waitFor();
    assert.equal(await section.getByText('القياس والتقويم',{exact:true}).count(),0);
    const metric=label=>reports.locator('[data-school-summary] > div').filter({has:page.getByText(label,{exact:true})}).locator('dd').textContent();
    assert.equal(await metric('الطلاب في الدليل'),'3');assert.equal(await metric('السجلات المتاحة'),'4');
    await reports.getByLabel('الصف الدراسي',{exact:true}).selectOption('الأول المتوسط');
    await reports.getByLabel('الفصل',{exact:true}).selectOption('1');
    assert.equal(await metric('الطلاب في الدليل'),'1');assert.equal(await metric('السجلات المتاحة'),'1');
    assert.equal(await metric('سجلات التحصيل والدعم'),'1');assert.equal(await metric('سجلات المواظبة'),'0');
    assert.ok(await reports.evaluate(el=>el.scrollWidth<=el.clientWidth+2));
    const popupPromise=page.waitForEvent('popup');
    await reports.getByRole('button',{name:'طباعة المؤشرات A4',exact:true}).click();
    const popup=await popupPromise;
    await popup.locator('.doc-a4').waitFor({state:'attached'});
    const printable=await popup.locator('.doc-a4').textContent();
    assert.match(printable,/ملخص مؤشرات السجلات/);
    assert.match(printable,/الأول المتوسط · الفصل 1/);
    assert.doesNotMatch(printable,/اسم طالب تجريبي|نتائج اختبار تجريبي|تقرير إداري تجريبي/);
    await popup.getByRole('button',{name:'طباعة / حفظ PDF',exact:true}).waitFor();
    const official=popup.locator('.doc-a4').first();
    for(const media of ['screen','print']){
     await popup.emulateMedia({media});
     const colors=await official.evaluate(el=>{
      const css=sel=>getComputedStyle(el.querySelector(sel));
      return {paper:getComputedStyle(el).backgroundColor,title:css('.doc-title').backgroundColor,titleText:css('.doc-title').color,
       band:css('.doc-field strong').backgroundColor,bandText:css('.doc-field strong').color,letterhead:css('.doc-header').borderTopColor};
     });
     assert.deepEqual(colors,{paper:'rgb(255, 255, 255)',title:'rgb(105, 67, 31)',titleText:'rgb(255, 255, 255)',band:'rgb(245, 235, 219)',bandText:'rgb(105, 67, 31)',letterhead:'rgb(105, 67, 31)'},media);
    }
    assert.match(await official.locator('.doc-ministry-logo').getAttribute('src'),/^data:image\/svg\+xml/);
    assert.match(await popup.locator('.original-print-footer img').first().getAttribute('src'),/\/brand-copper\.png\?v=27$/);
    if(process.env.DOCS_COPPER_PDF_SAMPLE&&process.env.DOCS_BROWSER_ENGINE!=='webkit'&&viewport.width===800){
     await popup.pdf({path:process.env.DOCS_COPPER_PDF_SAMPLE,preferCSSPageSize:true,printBackground:true});
    }
    await popup.close();
    await home();await page.locator('#docsCompactHomeGrid [data-home-group="education"]').click();
    await section.locator('[data-subsection="measure"]').click();await page.locator('#docsMeasureCenter').waitFor({state:'visible'});
    assert.deepEqual(errors,[]);
   }finally{await page.close();}
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
