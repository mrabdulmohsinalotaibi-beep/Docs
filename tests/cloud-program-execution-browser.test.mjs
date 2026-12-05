import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';

test('the cloud program execution shortcut updates only the selected original and validates completion',{timeout:40000},async()=>{
 const user={id:'usr_program_shortcut_fixture',name:'حساب تجريبي',loginIdentifier:'fixture@example.invalid'};
 const source='fixture-original-program';
 let program={source_table:'programs',source_record_id:source,kind:'البرامج والأعمال',title:'برنامج تجريبي مستورد',status:'لم يبدأ',fields:{'ملاحظات':'لا تعدل المصدر'}};
 const writes=[];
 const server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'https://docs.athat.app'),path=url.pathname;
   if(path.startsWith('/api/')){
    let payload=path==='/api/auth/me'?{ok:true,user}:{ok:true,students:[],records:[],rows:[],peers:[],index:[],categories:[],insights:{},hasMore:false};
    if(path==='/api/guidance/records'){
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
   await page.goto('http://127.0.0.1:'+server.address().port);
   await page.locator('#appMain').waitFor({state:'visible'});
   await page.locator('#docsCompactHomeGrid [data-home-group=management]').click();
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
   await page.locator('#docsGuidanceForm [data-field="ما تم تنفيذه"]').fill('تنفيذ ورشة للتدرّب على التخطيط للمذاكرة، ومراجعة خطة متابعة بعد أسبوع.');
   await ribbon.getByRole('button',{name:'إكمال البرنامج',exact:true}).click();
   await ribbon.getByRole('button',{name:'إكمال البرنامج',exact:true}).waitFor({state:'hidden'});
   assert.equal(writes.length,2);
   assert.equal(writes[1].status,'مكتمل');
   assert.equal(writes[1].fields['ملاحظات'],'لا تعدل المصدر');
   assert.equal(writes[1].fields['تاريخ التنفيذ الهجري'],'1448/06/28');
   await page.locator('#docsGuidanceClose').click();
   await card.getByRole('button',{name:'عرض تنفيذ البرنامج',exact:true}).waitFor();
   assert.equal(await card.count(),1);assert.deepEqual(errors,[]);
  }finally{await page.close();}
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
