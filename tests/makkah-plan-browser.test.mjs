import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';
import {openSections} from './work-hub-fixture-nav.mjs';

test('Makkah weeks open one local program, keep actual date separate, and require approval', {timeout:90000},async()=>{
 const user={id:'usr_makkah_plan_test',name:'حساب تجريبي',loginIdentifier:'makkah@example.invalid'};
 const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'https://docs.athat.app');
  if(url.pathname.startsWith('/api/')){
   const payload=url.pathname==='/api/auth/me'?{ok:true,user}:{ok:true,peers:[],students:[],records:[],index:[],categories:[],insights:{},rows:[],hasMore:false};
   res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(payload));return;
  }
  const response=await worker.fetch(new Request(url),{});
  res.writeHead(response.status,Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  for(const viewport of [{width:390,height:800},{width:800,height:1000}]){
   const page=await browser.newPage({viewport,serviceWorkers:'block'});
   try{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto('http://127.0.0.1:'+server.address().port+'/works');
    await page.locator('#docsWorksTable').waitFor({state:'visible'});
    const menu=page.locator('#docsFixedMenu');
    if(!await menu.evaluate(e=>e.open))await menu.locator('summary').click();
    await page.locator('#workspaceSettingsLink').click();
    await page.locator('[data-ds-tab="account"]').click();
    await page.locator('#profileSchool').fill('مدرسة تجريبية');
    await page.locator('#saveSchoolProfile').click();
    await openSections(page);
    await page.locator('#docsEditorialHome [data-editorial="forms"]').click();
    await page.locator('[data-forms="programs"]').click();
    const plan=page.locator('#docsMakkahPlan');await plan.waitFor();
    assert.equal(await plan.locator('details').count(),18);
    assert.equal(await plan.locator('[data-plan-program]').count(),19);
    assert.match(await plan.locator('[data-makkah-week="18"] summary').textContent(),/١٨.*٢٥.*٢٩/);
    const read=()=>page.evaluate(async uid=>{
     const db=await new Promise((ok,no)=>{const q=indexedDB.open('athat-docs-unified-v2-'+uid);q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});
     try{return await new Promise((ok,no)=>{const q=db.transaction('documents').objectStore('documents').getAll();q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});}finally{db.close();}
    },user.id);
    const open=async(week,key)=>{
     const d=plan.locator('[data-makkah-week="'+week+'"]');if(!await d.evaluate(el=>el.open))await d.locator('summary').click();
     assert.ok(await plan.evaluate(el=>el.scrollWidth<=el.clientWidth+2));
     await d.locator('[data-plan-program="'+key+'"] button').click();await page.locator('#editor[data-compact-program]').waitFor();
    };
    await open(2,'behavior');
    assert.equal(await page.locator('#docTitle').inputValue(),'تعزيز السلوك الإيجابي');
    assert.equal(await page.locator('#hijriDate').inputValue(),'');
    assert.deepEqual(await read(),[]);
    const pane=page.locator('#docsProgramExecution');
    await pane.getByRole('button',{name:'اعتماد التنفيذ',exact:true}).click();
    assert.deepEqual(await read(),[]);
    await pane.getByRole('button',{name:'حفظ التوثيق',exact:true}).click();
    await pane.getByText('حُفظت تفاصيل البرنامج في سجله نفسه.').waitFor();
    assert.equal((await read())[0].status,'مسودة');
    await pane.getByRole('button',{name:'العودة إلى الخطة',exact:true}).click();
    await open(3,'behavior');
    const before=(await read())[0];
    assert.equal(before.programWeek,2);
    assert.match(before.fields['الفترة الهجرية المخططة'],/1448\/03\/24/);
    await page.locator('.official-head .docs-hijri-picker').click();
    await page.locator('.docs-hijri-grid button').first().click();
    await page.locator('[data-field="ما تم تنفيذه"]').fill('تم تنفيذ لقاء إرشادي تجريبي لتوضيح قيمة الانضباط ومناقشة أمثلة عامة.');
    await pane.getByRole('button',{name:'اعتماد التنفيذ',exact:true}).click();
    await pane.getByText('اعتمد التنفيذ وحُفظ في السجلات.').waitFor();
    const [after]=await read();
    assert.equal(after.id,before.id);assert.equal(after.status,'معتمد');assert.ok(after.hijriDate);
    await page.locator('#previewDoc').click();
    await page.locator('#docsUnifiedPreview').waitFor({state:'visible'});
    assert.ok(await page.locator('#docsOriginalPreview .doc-a4').count());
    await page.locator('#docsUnifiedClose').click();
    await pane.getByRole('button',{name:'العودة إلى الخطة',exact:true}).click();
    await plan.locator('[data-makkah-week="3"] [data-plan-program="behavior"]').getByText('متابعة مرتبطة · معتمد').waitFor();
    await open(5,'motivation-1');
    await pane.getByRole('button',{name:'حفظ التوثيق',exact:true}).click();
    await pane.getByText('حُفظت تفاصيل البرنامج في سجله نفسه.').waitFor();
    await pane.getByRole('button',{name:'العودة إلى الخطة',exact:true}).click();
    await open(13,'motivation-2');
    await pane.getByRole('button',{name:'حفظ التوثيق',exact:true}).click();
    await pane.getByText('حُفظت تفاصيل البرنامج في سجله نفسه.').waitFor();
    const all=await read();
    assert.equal(all.length,3);
    assert.deepEqual(all.filter(d=>d.id.includes('motivation')).map(d=>d.programWeek),[5,13]);
    assert.deepEqual(errors,[]);
   }finally{await page.close();}
  }
 }finally{await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok));}
});
