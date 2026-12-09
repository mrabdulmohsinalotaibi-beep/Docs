import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';

test('owner can manage Plus on phone and tablet; ordinary account sees only its trial allowance',{timeout:45000},async()=>{
 const source=await readFile(new URL('../src/worker-runtime.js',import.meta.url),'utf8');
 const manager={id:source.match(/const DOCS_OWNER_ID="([^"]+)"/)[1],role:'owner',loginIdentifier:source.match(/const DOCS_OWNER_EMAIL="([^"]+)"/)[1],name:'مالك تجريبي'};
 const user={id:'usr_plus_browser_member',role:'user',loginIdentifier:'person@example.invalid',name:'مشترك تجريبي',email:'person@example.invalid',status:'active'};
 let logged=manager,status='free',version=0;
 const actions=[];let startsAt=null;
 const access=state=>({status:state,unlimited:state==='plus',allowed:true,startsAt,used:3,remaining:7,limit:10,expiresAt:['plus','scheduled'].includes(state)?Date.UTC(2070,4,1):null,frozenMs:state==='frozen'?172800000:0});
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'https://docs.athat.app').pathname;
  if(path.startsWith('/api/')){
   let result=path==='/api/auth/me'?{ok:true,user:logged}:path==='/api/admin/users'?{ok:true,users:[user],count:1}:path==='/api/ai/access'?{ok:true,access:access('free')}:
    {ok:true,students:[],records:[],index:[],alerts:[],rows:[],peers:[],hasMore:false};
   if(path==='/api/admin/subscriptions'){
    const chunks=[];for await(const c of req)chunks.push(c);
    const data=JSON.parse(Buffer.concat(chunks));
    assert.equal(data.email,user.email);
    if(data.action!=='inspect'){
     assert.equal(data.version,String(version));assert.equal(data.confirmed,true);
     actions.push(data.action);version++;
     if(data.startDate){assert.equal(data.startDate,'2069-05-01');startsAt=Date.parse(data.startDate+'T00:00:00+03:00');status='scheduled';}
     else status=data.action==='freeze'?'frozen':data.action==='cancel'?'cancelled':'plus';
     if(status==='cancelled')startsAt=null;
    }
    result={ok:true,account:user,access:access(status),version:String(version),history:actions.map(action=>({action,changed_at:Date.UTC(2026,11,5)}))};
   }
   res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify(result));return;
  }
  const r=await worker.fetch(new Request('https://docs.athat.app'+path),{});
  res.writeHead(r.status,Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  for(const width of [390,820]){
   const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
   page.on('dialog',dialog=>dialog.accept());
   page.setDefaultTimeout(8000);
   await page.goto(base);
   await page.locator('#appMain').waitFor();
   await page.locator('#docsFixedMenu summary').click();
   await page.locator('#docsGoAdmin').click();
   await page.locator('[data-admin-tab=subscriptions]').click();
   await page.locator('#docsPlanFilter').fill('لا يوجد');
   await page.locator('#docsPlanRosterStatus').getByText(/ما فيه حساب مطابق/).waitFor();
   await page.locator('#docsPlanFilter').fill(user.name);
   await page.locator('#docsPlanRoster').getByText(user.name).waitFor();
   await page.locator('#docsPlanRoster').getByRole('button',{name:'عرض وتعديل الاشتراك',exact:true}).click();
   assert.equal(await page.locator('#docsPlanEmail').inputValue(),user.email);
   const details=page.locator('#docsPlanDetails');
   await details.getByText(/المتبقي: 7/).waitFor();
   const click=async (caption,expected)=>{await details.getByRole('button',{name:caption,exact:true}).click();await details.getByText(expected).waitFor()};
   await click('إضافة شهر',/بلس فعّال/);
   await click('إضافة سنة',/بلس فعّال/);
   await click('تجميد الاشتراك',/بلس مجمّد/);
   await details.getByText(/المدة المحفوظة/).waitFor();
   await click('استئناف الاشتراك',/بلس فعّال/);
   await click('إلغاء بلس',/بلس ملغى/);
   await page.locator('#docsPlanStart').fill('2069-05-01');
   await click('إضافة سنة',/بلس مجدول/);
   await details.getByText(/تاريخ البداية:/).waitFor();
   await details.getByText(/تاريخ الانتهاء:/).waitFor();
   await click('إلغاء بلس',/بلس ملغى/);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   if(process.env.DOCS_PLUS_SCREENSHOTS)await details.screenshot({path:process.env.DOCS_PLUS_SCREENSHOTS+'/plan-'+width+'.png'});
   await page.close();
  }
  logged=user;
  const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:'block'});
  page.setDefaultTimeout(8000);
  await page.goto(base);
  await page.locator('#appMain').waitFor();
  assert.equal(await page.locator('#docsGoAdmin').isVisible(),false);
  if(!await page.locator('#docsWorksTable').isVisible()){await page.locator('#docsFixedHome').click();await page.locator('#docsOpenWorksTable').click();}
  await page.locator('#docsWorksTable .work-main-action').click();
  await page.locator('#docsNewWorkDialog').getByRole('button',{name:'جميع النماذج',exact:true}).click();
  await page.locator('#templates button.template').first().click();
  await page.locator('#docsAiEntry').click();
  await page.locator('#docsAiTrialStatus').getByText(/باقي 7 من 10/).waitFor();
  await page.close();
  assert.deepEqual(actions,['month','year','freeze','resume','cancel','year','cancel','month','year','freeze','resume','cancel','year','cancel']);
 }finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r))}
});
