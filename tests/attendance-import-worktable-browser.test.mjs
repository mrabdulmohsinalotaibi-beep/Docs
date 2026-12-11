import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';

test('open attendance from the work table, review exclusions, unlock and save only once',{timeout:65000},async()=>{
 const student={key:'s1',name:'طالب افتراضي',grade:'الأول المتوسط',classroom:'1',student_no:'test01'};
 const user={id:'usr_fixture_worktable_attendance',name:'موجّه تجريبي',schoolName:'متوسطة افتراضية',loginIdentifier:'fixture@example.invalid'};
 const server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'https://docs.athat.app');
   if(url.pathname.startsWith('/api/')){
    res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify({ok:true,user,students:url.pathname==='/api/students'?[student]:[],peers:[],records:[],rows:[],index:[],categories:[],messages:[],insights:{},hasMore:false}));return;
   }
   const r=await worker.fetch(new Request(url),{});
   res.writeHead(r.status,Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
  }catch(e){res.writeHead(500).end(String(e))}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  for(const width of [390,820]){
   const page=await browser.newPage({viewport:{width,height:920},serviceWorkers:'block'});
   page.setDefaultTimeout(9000);const errors=[],writes=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.on('request',r=>{if(r.method()==='POST')writes.push(r.postData()||'')});
   try{
    await page.goto('http://127.0.0.1:'+server.address().port+'/works');
    await page.locator('#docsWorksTable').getByRole('button',{name:'استيراد كشف المواظبة',exact:true}).click();
    const file=page.locator('#docsAttendanceFile'),panel=page.locator('section').filter({has:page.getByRole('heading',{name:'معاينة استيراد المواظبة',exact:true})}).filter({has:file}).last();
    const csv={name:'synthetic-attendance.csv',mimeType:'text/csv',buffer:Buffer.from('رقم الطالب,التاريخ الهجري,النوع\ntest01,1448/06/20,تأخر\ntest01,1448/06/21,تأخر\ntest01,1448/06/22,غياب\ntest01,1448/06/20,تأخر\nunknown,1448/06/22,غياب')};
    await file.waitFor({state:'visible'});
    await page.waitForFunction(()=>!document.querySelector('#docsAttendanceFile').disabled);
    await file.setInputFiles(csv);
    const status=page.locator('#docsAttendancePreviewStatus');
    await status.getByText(/صالحة مبدئيًا: 3/).waitFor();
    const save=panel.getByRole('button',{name:'حفظ الوقائع الجديدة',exact:true}),consent=panel.getByRole('checkbox',{name:/راجعت المعاينة/});
    assert.equal(await save.isDisabled(),true);
    await panel.getByText('الصفوف التي تحتاج مراجعة',{exact:true}).click();
    await panel.getByText(/صف البيانات 4: مكرر داخل الملف/).waitFor();
    await panel.getByText(/صف البيانات 5: رقم الطالب غير موجود/).waitFor();
    await consent.check();
    assert.equal(await save.isDisabled(),true);
    await panel.getByLabel('كلمة مرور تشفير الحالات').fill('fictional-test-key-2026');
    await panel.getByRole('button',{name:'فتح التشفير لحفظ الوقائع',exact:true}).click();
    await status.getByText(/فُتح التشفير/).waitFor();
    await save.click();
    await status.getByText(/تم حفظ 3 واقعة مشفرة محليًا/).waitFor();
    await file.setInputFiles(csv);
    await status.getByText(/صالحة مبدئيًا: 3/).waitFor();
    assert.equal(await save.isDisabled(),true,'review is not carried to another upload');
    await consent.check();await save.click();
    await status.getByText(/تم حفظ 0 واقعة.*تجاوز 3 واقعة/).waitFor();
    await page.locator('#studentRoster button').filter({hasText:student.name}).click();
    await page.locator('#student360Detail').getByText(/غياب: 1 · تأخر: 2/).waitFor();
    assert.deepEqual(errors,[]);
    assert.ok(writes.every(data=>!data.includes('test01')&&!data.includes('fictional-test-key')));
   }finally{await page.close()}
  }
 }finally{await browser?.close();await new Promise(ok=>server.close(ok))}
});
