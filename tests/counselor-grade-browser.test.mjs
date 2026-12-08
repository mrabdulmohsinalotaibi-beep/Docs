import {openSections} from './work-hub-fixture-nav.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';

test('a counselor reviews current/prior grades, checks the student file and records a voluntary local follow-up', {timeout:65000}, async()=>{
 const user={id:'usr_counselor_grade_fixture',name:'حساب تجريبي',loginIdentifier:'counselor@example.invalid'};
 const roster=[
  {key:'fixture-a',guardian_phone:'٠٥٠ ١٢٣ ٤٥٦٧',name:'طالب تجريبي ألف',student_no:'00101',national_id:'99101',grade:'الأول المتوسط',classroom:'1'},
  {key:'fixture-b',name:'طالب تجريبي باء',student_no:'00102',national_id:'99102',grade:'الأول المتوسط',classroom:'1'},
  {key:'fixture-c',name:'طالب تجريبي جيم',student_no:'00103',national_id:'99103',grade:'الأول المتوسط',classroom:'2'}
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
    page.setDefaultTimeout(10000);const errors=[],sent=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>sent.push(r.url()+' '+(r.postData()||'')));
    page.on('dialog',dialog=>dialog.accept());
    await page.addInitScript(()=>{window.guardianChatOpens=[];const original=window.open;window.open=function(url,...args){if(String(url).startsWith('https://wa.me/')){window.guardianChatOpens.push([url,...args]);return null;}return original.call(this,url,...args);}});
    await page.goto(origin);await page.locator('#appMain').waitFor({state:'visible'});
    await openSections(page);await page.locator('#docsCompactHomeGrid [data-home-group=student-affairs]').click();
    await page.locator('#workspace-section [data-subsection=achievement]').click();
    const gradeTool=page.locator('#docsLocalGradeAnalysis'),tool=page.locator('#docsCounselorGradeReview');
    await gradeTool.locator('[data-grade-file]').setInputFiles({name:'current.csv',mimeType:'text/csv',buffer:Buffer.from('رقم الطالب,اسم الطالب,رياضيات,علوم\n٠٠١٠١,PRIVATE_CELL,48,59\n00102,من الملف فقط,91,98\n00103,تكرار,22,22\n00103,تكرار,22,22\n77711,لا تطابق,30,34')});
    await gradeTool.getByRole('checkbox',{name:'رياضيات',exact:true}).check();
    await gradeTool.getByRole('checkbox',{name:'علوم',exact:true}).check();
    await tool.getByLabel('معرّف الطالب في الملف الحالي').selectOption('0');
    await tool.getByLabel('تاريخ النتائج الحالية (هجري)').fill('1448/06/20');
    await tool.getByText('قارن بنتائج سابقة (اختياري)',{exact:true}).click();
    await tool.locator('[data-cg-prior-file]').setInputFiles({name:'prior.csv',mimeType:'text/csv',buffer:Buffer.from('رقم الهوية,علوم,رياضيات\n99101,72,78\n99102,91,84\n99103,77,77')});
    await tool.getByLabel('معرّف الطالب في الملف السابق').selectOption('0');
    await tool.getByLabel('تاريخ النتائج السابقة (هجري)').fill('1448/05/20');
    await tool.getByRole('button',{name:'عرض أولويات المراجعة'}).click();
    const card=tool.locator('article').filter({has:page.getByRole('heading',{name:'طالب تجريبي ألف',exact:true})});
    await card.waitFor();
    assert.match(await card.textContent(),/أولوية مراجعة.*تحت حد المراجعة: رياضيات، علوم.*انخفاض في:/u);
    assert.equal(await tool.locator('article').count(),1);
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
    const wa=page.getByRole('button',{name:'واتساب ولي الأمر',exact:true});
    assert.deepEqual(await page.evaluate(()=>window.guardianChatOpens),[]);
    await wa.click();
    assert.deepEqual(await page.evaluate(()=>window.guardianChatOpens),[['https://wa.me/966501234567','_blank','noopener,noreferrer']]);
    await page.evaluate(()=>{document.documentElement.setAttribute('data-docs-screen-locked','');document.querySelector('#docsStudentGuardianWhatsApp').click();document.documentElement.removeAttribute('data-docs-screen-locked');});
    assert.equal((await page.evaluate(()=>window.guardianChatOpens)).length,1);
    await page.getByRole('button',{name:'العودة إلى مراجعة التحصيل',exact:true}).click();
    await card.getByRole('button',{name:'تسجيل إجراء ومتابعة الأثر'}).click();
    const followup=page.locator('#docsFollowupDialog');
    await followup.locator('[data-followup-field=action]').fill('لقاء للتحقق من معوقات الدراسة');
    await followup.locator('[data-followup-field=due]').fill('1448/07/01');
    await followup.locator('[data-followup-field=metric]').fill('مراجعة تحسن التحصيل في نفس المواد');
    await followup.locator('[data-save]').click();
    await followup.locator('[data-state]').getByText(/متابعة محفوظة/).waitFor();
    const [plan]=await stored();
    assert.equal(plan.plan.studentKey,'fixture-a');assert.equal(plan.plan.before,null);
    assert.equal(plan.plan.due,'1448/07/01');
    assert.equal(plan.plan.type,'academic_guidance');
    assert.doesNotMatch(JSON.stringify(plan),/PRIVATE_CELL|00101|رياضيات|علوم/u);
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
    assert.ok(sent.every(line=>!line.includes('PRIVATE_CELL')&&!line.includes('current.csv')&&!line.includes('prior.csv')));
    assert.deepEqual(errors,[]);
   }finally{await page.close();}
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
