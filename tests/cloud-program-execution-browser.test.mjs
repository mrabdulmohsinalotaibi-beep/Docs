import {openSections} from './work-hub-fixture-nav.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';

async function verifyExecutionDraft(page,entry,field,requests){
 const dialog=page.getByRole('dialog',{name:'صِغ توثيق التنفيذ'});
 const notes=dialog.getByLabel('نقاط التنفيذ');
 const initial=await field.inputValue();
 const originalRequests=requests.length;
 const button=entry.getByRole('button',{name:'صِغ توثيق التنفيذ',exact:true});
 await button.click();await dialog.waitFor();
 assert.equal(await notes.inputValue(),'');
 await notes.fill('رقم خاص ٠٥٥١٢٣٤٥٦٧');
 await dialog.getByRole('button',{name:'معاينة ما سيُرسل'}).click();
 await dialog.getByRole('status').getByText(/احذف البريد/).waitFor();
 const text='نفذنا لقاءً إرشاديًا، ثم ناقشنا أمثلة عامة مع المجموعة.';
 await notes.fill(text);
 await dialog.getByRole('button',{name:'معاينة ما سيُرسل'}).click();
 assert.equal(await dialog.locator('[data-draft-payload]').innerText(),text);
 assert.equal(requests.length,originalRequests);
 await notes.fill(text+' وراجعنا الخطوات.');
 assert.equal(await dialog.getByRole('button',{name:'أوافق، أرسل النص الظاهر'}).isVisible(),false);
 await dialog.getByRole('button',{name:'معاينة ما سيُرسل'}).click();
 await dialog.getByRole('button',{name:'أوافق، أرسل النص الظاهر'}).click();
 const output=dialog.getByLabel(/المسودة المقترحة/);
 await output.waitFor();
 assert.deepEqual(requests.slice(originalRequests),[{mode:'execution-draft',notes:text+' وراجعنا الخطوات.'}]);
 assert.equal(await field.inputValue(),initial);
 const approved='نُفّذ لقاء إرشادي، ونوقشت أمثلة عامة، ثم روجعت الخطوات.';
 await output.fill(approved);
 await dialog.locator('[data-draft-apply]').click();await dialog.waitFor({state:'hidden'});
 assert.equal(await field.inputValue(),approved);
 return approved;
}


test('the cloud program execution shortcut updates only the selected original and validates completion',{timeout:40000},async()=>{
 const user={id:'usr_program_shortcut_fixture',name:'حساب تجريبي',loginIdentifier:'fixture@example.invalid'};
 const source='fixture-original-program';
 let program={source_table:'programs',source_record_id:source,kind:'البرامج والأعمال',title:'برنامج تجريبي مستورد',status:'لم يبدأ',fields:{'ملاحظات':'لا تعدل المصدر'}};
 const writes=[],draftRequests=[];
 const server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'https://docs.athat.app'),path=url.pathname;
   if(path.startsWith('/api/')){
    let payload=path==='/api/auth/me'?{ok:true,user}:{ok:true,students:[],records:[],rows:[],peers:[],index:[],categories:[],insights:{},hasMore:false};
    if(path==='/api/ai/deepseek'){
     let raw='';for await(const chunk of req)raw+=chunk;
     draftRequests.push(JSON.parse(raw));payload={ok:true,draft:'نُفذ لقاء إرشادي ونوقشت أمثلة عامة.'};
    }else if(path==='/api/guidance/records'){
     const {fields,...index}=program;payload={ok:true,records:[index]};
    }else if(path==='/api/guidance/record'&&req.method==='POST'){
     let raw='';for await(const chunk of req)raw+=chunk;
     const update=JSON.parse(raw);writes.push(update);
     assert.equal(update.id,source);assert.equal(update.type,'programs');
     program={...program,status:update.status,fields:update.fields};payload={ok:true};
    }else if(path==='/api/guidance/record')payload={ok:true,record:program};
    res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify(payload)); return;
   }
   const r=await worker.fetch(new Request(url),{});res.writeHead(r.status,Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
  }catch{res.writeHead(500).end();}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:'block'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  try{
   await page.goto('http://127.0.0.1:'+server.address().port+'/works');
   await page.locator('#appMain').waitFor({state:'visible'});
   // Wait for the visible signed-in workspace, not an instantaneous layout sample during WebKit startup.
   await page.waitForURL(url=>url.pathname==='/works');
   await page.locator('#docsWorksTable').waitFor({state:'visible'});
   assert.equal(await page.locator('#docsEditorialHome').isVisible(),false);
   await openSections(page);await page.locator('#docsCompactHomeGrid [data-home-group=management]').click();await page.locator('[data-readiness-schedule]').click();
   const card=page.locator('#docsWorkdayBoard article').filter({hasText:'برنامج تجريبي مستورد'});
   await page.locator('#docsWorkdayBoard [data-workday-filter=all]').click();
   await card.getByRole('button',{name:'بدء تنفيذ البرنامج',exact:true}).click();
   const ribbon=page.locator('.docs-guidance-program-execution'),notice=page.locator('#docsGuidanceNotice');
   await ribbon.waitFor();assert.equal(writes.length,0);
   await ribbon.getByRole('button',{name:'إكمال البرنامج',exact:true}).click();
   await notice.getByText(/لم يُغيّر وضع البرنامج/).waitFor();assert.equal(writes.length,0);
   await ribbon.getByRole('button',{name:'بدء التنفيذ',exact:true}).click();
   await notice.getByText(/تم الحفظ/).waitFor();assert.equal(writes[0].status,'قيد التنفيذ');
   await ribbon.getByRole('button',{name:'تاريخ التنفيذ',exact:true}).click();
   const date=page.locator('#docsGuidanceForm [data-field="تاريخ التنفيذ الهجري"]');
   assert.ok(await date.evaluate(el=>document.activeElement===el));
   await date.fill('1448/06/28');
   await ribbon.getByRole('button',{name:'توثيق ما نُفّذ',exact:true}).click();
   const details=page.locator('#docsGuidanceForm [data-field="ما تم تنفيذه"]');
   const approved=await verifyExecutionDraft(page,ribbon,details,draftRequests);
   assert.equal(writes.length,1);assert.equal(program.status,'قيد التنفيذ');
   await ribbon.getByRole('button',{name:'إكمال البرنامج',exact:true}).click();
   await ribbon.getByRole('button',{name:'إكمال البرنامج',exact:true}).waitFor({state:'hidden'});
   assert.equal(writes.length,2);
   assert.equal(writes[1].status,'مكتمل');
   assert.equal(writes[1].fields['ما تم تنفيذه'],approved);
   assert.equal(writes[1].fields['ملاحظات'],'لا تعدل المصدر');
   assert.equal(writes[1].fields['تاريخ التنفيذ الهجري'],'1448/06/28');
   await page.locator('#docsGuidanceClose').click();
   await card.getByRole('button',{name:'عرض تنفيذ البرنامج',exact:true}).waitFor();
   assert.equal(await card.count(),1);assert.deepEqual(errors,[]);
  }finally{await page.close();}
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
