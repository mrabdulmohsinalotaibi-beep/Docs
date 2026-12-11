import {openSections} from './work-hub-fixture-nav.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';

test('academic follow-up becomes an explicit linked draft, with separate scoped counts and a private A4 summary', {timeout:65000}, async()=>{
 const user={id:'usr_secondary_school_sim_1212',name:'موجّه ثانوي تجريبي',schoolName:'ثانوية التدريب الوهمي',loginIdentifier:'secondary@example.invalid'};
 const roster=[
  {key:'fixture-a',name:'طالب تجريبي ألف',student_no:'00101',national_id:'99101',grade:'الثاني الثانوي',classroom:'1'},
  {key:'fixture-b',name:'طالب تجريبي باء',student_no:'00102',national_id:'99102',grade:'الثاني الثانوي',classroom:'1'},
  {key:'fixture-c',name:'طالب تجريبي جيم',student_no:'00103',national_id:'99103',grade:'الثاني الثانوي',classroom:'2'}
 ];
 const server=createServer(async(req,res)=>{
  try{
   const path=new URL(req.url,'https://docs.athat.app').pathname;
   if(path.startsWith('/api/')){
    const value=path==='/api/auth/me'?{ok:true,user}:{ok:true,students:path==='/api/students'?roster:[],records:[],index:[],peers:[],categories:[],insights:{},rows:[],hasMore:false};
    res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify(value));return;
   }
   const response=await worker.fetch(new Request('https://docs.athat.app'+path),{});
   res.writeHead(response.status,Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
  }catch{res.writeHead(500).end();}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const origin='http://127.0.0.1:'+server.address().port;
  for(const viewport of [{width:390,height:820},{width:820,height:1180}]){
   const page=await browser.newPage({viewport,serviceWorkers:'block'});
   try{
    page.setDefaultTimeout(11000);const errors=[],sent=[];
    await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>sent.push(r.url()+' '+(r.postData()||'')));
    page.on('dialog',dialog=>dialog.accept());
    await page.goto(origin);await page.locator('#appMain').waitFor({state:'visible'});
    await openSections(page);await page.locator('#docsCompactHomeGrid [data-home-group=student-affairs]').click();
    await page.locator('#workspace-section [data-subsection=achievement]').click();
    const gradeTool=page.locator('#docsLocalGradeAnalysis'),tool=page.locator('#docsCounselorGradeReview');
    for(const label of ['١. ملف الدرجات والمواد','٢. مطابقة الطلاب','٤. الإجراء والمتابعة']){
     await gradeTool.getByRole('heading',{name:label,exact:true}).waitFor({state:'visible'});
    }
    await gradeTool.locator('[data-grade-file]').setInputFiles({name:'current.csv',mimeType:'text/csv',buffer:Buffer.from('رقم الطالب,اسم الطالب,رياضيات ٢,فيزياء ٢\n٠٠١٠١,PRIVATE_CELL,48,59\n00102,من الملف فقط,91,98\n00103,تكرار,22,22\n00103,تكرار,22,22\n77711,لا تطابق,30,34')});
    await gradeTool.getByRole('checkbox',{name:'رياضيات ٢',exact:true}).check();
    await gradeTool.getByRole('checkbox',{name:'فيزياء ٢',exact:true}).check();
    await tool.getByLabel('معرّف الطالب في الملف الحالي').selectOption('0');
    await tool.getByLabel('تاريخ النتائج الحالية (هجري)').fill('1448/06/20');
    await tool.getByText('قارن بنتائج سابقة (اختياري)',{exact:true}).click();
    await tool.locator('[data-cg-prior-file]').setInputFiles({name:'prior.csv',mimeType:'text/csv',buffer:Buffer.from('رقم الهوية,فيزياء ٢,رياضيات ٢\n99101,72,78\n99102,91,84\n99103,77,77')});
    await tool.getByLabel('معرّف الطالب في الملف السابق').selectOption('0');
    await tool.getByLabel('تاريخ النتائج السابقة (هجري)').fill('1448/07/01');
    await tool.getByRole('button',{name:'عرض أولويات المراجعة'}).click();
    await tool.locator('[data-cg-status]').getByText(/أقدم من النتائج الحالية/).waitFor();
    await tool.getByLabel('تاريخ النتائج السابقة (هجري)').fill('1448/05/20');
    await tool.getByRole('button',{name:'عرض أولويات المراجعة'}).click();
    const card=tool.locator('article').filter({has:page.getByRole('heading',{name:'طالب تجريبي ألف',exact:true})});
    await card.waitFor();
    assert.match(await card.textContent(),/أولوية مراجعة.*تحت حد المراجعة: رياضيات ٢، فيزياء ٢.*انخفاض في:/u);
    assert.equal(await tool.locator('article').count(),1);
    assert.ok(await tool.evaluate(el=>el.scrollWidth<=el.clientWidth+2));
    assert.match(await tool.locator('[data-cg-status]').textContent(),/مكررة في الملف: 1/);
    assert.doesNotMatch(await tool.textContent(),/PRIVATE_CELL|لا تطابق|77711|00101/u);
    const stored=()=>page.evaluate(owner=>new Promise((resolve,reject)=>{
     const open=indexedDB.open('athat-docs-unified-v2-'+owner);
     open.onerror=()=>reject(open.error);open.onsuccess=()=>{
      const db=open.result,q=db.transaction('cloudSnapshots').objectStore('cloudSnapshots').getAll();
      q.onerror=()=>{db.close();reject(q.error);};
      q.onsuccess=()=>{db.close();resolve(q.result.filter(x=>x.kind==='local-followup'));};
     };
    }),user.id);
    assert.deepEqual(await stored(),[]);
    await card.getByRole('button',{name:'فتح ملف الطالب',exact:true}).click();
    await page.locator('#student360Title').filter({hasText:'طالب تجريبي ألف'}).waitFor();
    await page.getByRole('button',{name:'العودة إلى مراجعة التحصيل',exact:true}).click();
    await card.getByRole('button',{name:'تسجيل إجراء ومتابعة الأثر'}).click();
    const followup=page.locator('#docsFollowupDialog');
    assert.equal(await followup.locator('[data-support-plan]').isVisible(),false);
    await followup.locator('[data-followup-field=action]').fill('لقاء للتحقق من معوقات الدراسة');
    await followup.locator('[data-followup-field=due]').fill('1448/07/01');
    await followup.locator('[data-followup-field=metric]').fill('مراجعة تحسن التحصيل في نفس المواد');
    await followup.locator('[data-save]').click();
    await followup.locator('[data-state]').getByText(/متابعة محفوظة/).waitFor();
    const [plan]=await stored();
    assert.equal(plan.plan.studentKey,'fixture-a');assert.equal(plan.plan.before,null);
    assert.equal(plan.plan.due,'1448/07/01');
    assert.equal(plan.plan.type,'academic_guidance');
    assert.doesNotMatch(JSON.stringify(plan),/PRIVATE_CELL|00101|رياضيات ٢|فيزياء ٢/u);
    await followup.locator('[data-close]').click();
    await card.getByRole('button',{name:'فتح ملف الطالب',exact:true}).click();
    await page.locator('#studentProfileTabs [data-s360page=followup]').click();
    await page.locator('#docsStudentFollowups').getByRole('button',{name:/متابعة التحصيل/}).click();
    await followup.locator('[data-followup-field=action]').waitFor();
    assert.equal(await followup.locator('[data-followup-field=action]').inputValue(),'لقاء للتحقق من معوقات الدراسة');
    assert.equal((await stored()).length,1);
    await followup.locator('[data-approve]').click();
    await followup.locator('[data-state]').getByText(/لا يعتمد العمل قبل توثيق النتيجة/).waitFor();
    await followup.locator('[data-followup-field=before]').fill('59');
    await followup.locator('[data-followup-field=after]').fill('72');
    await followup.locator('[data-followup-field=result]').fill('تحسن في قياس مماثل بعد تنفيذ الدعم');
    await followup.locator('[data-approve]').click();
    await followup.locator('[data-state]').getByText(/متابعة معتمدة محفوظة محليًا/).waitFor();
    const after=await stored();
    assert.equal(after.length,1);
    assert.equal(after[0].plan.change,13);
    assert.equal(after[0].plan.status,'approved');
    await followup.locator('[data-support-plan]:enabled').waitFor();
    await followup.locator('[data-close]').click();
    await openSections(page);await page.locator('#docsCompactHomeGrid [data-home-group="documentation"]').click();
    await page.locator('#workspace-section [data-subsection="reports"]').click();
    const reports=page.locator('#docsSchoolReports');
    await reports.getByText('الطلاب من دليل الحساب.',{exact:false}).waitFor();
    await reports.getByLabel('الصف الدراسي',{exact:true}).selectOption('الثاني الثانوي');
    await reports.getByLabel('الفصل',{exact:true}).selectOption('1');
    const metric=label=>reports.locator('[data-school-summary] > div').filter({has:page.getByText(label,{exact:true})}).locator('dd').innerText();
    assert.equal(await metric('سجلات التحصيل والدعم'),'0');
    assert.equal(await metric('المتابعات التربوية المحلية'),'1');
    await reports.getByLabel('الفصل',{exact:true}).selectOption('2');
    assert.equal(await metric('المتابعات التربوية المحلية'),'0');
    await openSections(page);await page.locator('#docsCompactHomeGrid [data-home-group=student-affairs]').click();
    await page.locator('#workspace-section [data-subsection=achievement]').click();
    // Revisiting the section deliberately requires selecting the temporary CSV again.
    await gradeTool.locator('[data-grade-file]').setInputFiles({name:'current.csv',mimeType:'text/csv',buffer:Buffer.from('رقم الطالب,اسم الطالب,رياضيات ٢,فيزياء ٢\n٠٠١٠١,PRIVATE_CELL,48,59')});
    await gradeTool.getByRole('checkbox',{name:'رياضيات ٢',exact:true}).check();
    await tool.getByLabel('معرّف الطالب في الملف الحالي').selectOption('0');
    await tool.getByLabel('تاريخ النتائج الحالية (هجري)').fill('1448/06/20');
    await tool.getByRole('button',{name:'عرض أولويات المراجعة'}).click();
    await card.getByRole('button',{name:'تسجيل إجراء ومتابعة الأثر'}).click();
    await followup.locator('[data-support-plan]').click();
    const draftCount=await page.evaluate(owner=>new Promise((resolve,reject)=>{
     const request=indexedDB.open('athat-docs-unified-v2-'+owner);
     request.onerror=()=>reject(request.error);
     request.onsuccess=()=>{
      const connection=request.result,read=connection.transaction('documents').objectStore('documents').count();
      read.onsuccess=()=>{connection.close();resolve(read.result)};
      read.onerror=()=>{connection.close();reject(read.error)};
     };
    }),user.id);
    assert.equal(draftCount,0,'opening the support draft never writes a document automatically');
    const docTitle='خطة دعم تجريبية للصف الثاني الثانوي';
    await page.locator('#docTitle').fill(docTitle);
    assert.equal(await page.locator('#docStudentSelect').inputValue(),'fixture-a');
    await page.locator('#editor [data-jump=officialFields]').click();
    const action=page.locator('#officialFields [data-field="الإجراءات"]');
    assert.equal(await action.inputValue(),'لقاء للتحقق من معوقات الدراسة');
    for(const label of ['الفئة المستهدفة','الأهداف','الجدول الزمني','معايير النجاح']){
     assert.equal(await page.locator('#officialFields [data-field="'+label+'"]').inputValue(),'');
    }
    const fields={ 'الفئة المستهدفة':' طالب الصف الثاني الثانوي','الأهداف':'دعم التحصيل','الجدول الزمني':'أسبوعان','معايير النجاح':'مراجعة الأثر'};
    for(const [k,v] of Object.entries(fields))await page.locator('#officialFields [data-field="'+k+'"]').fill(v);
    const jump=page.locator('#editor [data-jump=saveDoc]');
    if(await jump.isVisible())await jump.click();
    await page.locator('#saveDoc').click();
    await page.locator('#docsEditorSaveStatus[data-state=saved]').waitFor();
    await page.locator('#closeEditor').click();
    await openSections(page);await page.locator('#docsCompactHomeGrid [data-home-group="documentation"]').click();
    await page.locator('#workspace-section [data-subsection="reports"]').click();
    await reports.getByText('الطلاب من دليل الحساب.',{exact:false}).waitFor();
    await reports.getByLabel('الصف الدراسي',{exact:true}).selectOption('الثاني الثانوي');
    await reports.getByLabel('الفصل',{exact:true}).selectOption('1');
    assert.equal(await metric('سجلات التحصيل والدعم'),'1');
    assert.equal(await metric('المتابعات التربوية المحلية'),'1');

    const popupPromise=page.waitForEvent('popup');
    await reports.getByRole('button',{name:'طباعة المؤشرات A4',exact:true}).click();
    const popup=await popupPromise;
    await popup.locator('.doc-a4').waitFor({state:'attached'});
    const preview=await popup.locator('.doc-a4').innerText();
    assert.match(preview,/ملخص مؤشرات السجلات/);
    assert.match(preview,/الثاني الثانوي · الفصل 1/);
    assert.doesNotMatch(preview,/طالب تجريبي ألف|00101|PRIVATE_CELL|لقاء للتحقق من معوقات الدراسة/);
    await popup.getByRole('button',{name:'طباعة / حفظ PDF',exact:true}).waitFor();
    const pdf=await popup.pdf({preferCSSPageSize:true,printBackground:true});
    assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
    await popup.close();

    assert.ok(sent.every(line=>!line.includes('PRIVATE_CELL')&&!line.includes('current.csv')&&!line.includes('prior.csv')));
    assert.deepEqual(errors,[]);
   }finally{await page.close();}
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
