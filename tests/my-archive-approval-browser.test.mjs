import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';
const owner={id:'usr_6a351b83-70aa-46f6-98f1-15bf076d019e',name:'حساب اختبار الأرشيف',loginIdentifier:'test@example.invalid'};
test('a poster stays local until its PDF is previewed and expressly approved', {timeout:45000},async()=>{
 const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'https://docs.athat.app');
  if(url.pathname.startsWith('/api/')){
   res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(url.pathname==='/api/auth/me'?{ok:true,user:owner}:{ok:true,rows:[],students:[],records:[],index:[],peers:[],hasMore:false}));return;
  }
  const r=await worker.fetch(new Request(url),{});res.writeHead(r.status,Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const local='http://127.0.0.1:'+server.address().port;
 let browser;const sent=[];
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  await page.route('https://my.athat.app/api/archive/**',async route=>{
   const req=route.request(),method=req.method(),headers={'access-control-allow-origin':local,'access-control-allow-credentials':'true','access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'content-type,x-archive-approved,x-archive-ref,x-archive-category,x-archive-title'};
   if(method==='OPTIONS')return route.fulfill({status:204,headers});
   if(method==='POST')sent.push({body:req.postDataBuffer(),headers:req.headers()});
   return route.fulfill({status:200,headers,json:{ok:true,url:'https://my.athat.app/archive/item/'+'a'.repeat(40)}});
  });
  await page.goto(local+'/works');await page.locator('#docsWorksTable').getByRole('button',{name:/عمل جديد/}).click();
  await page.locator('#docsNewWorkDialog').getByRole('button',{name:'منشور توعوي',exact:true}).click();
  const studio=page.locator('#docsPosterStudio');
  await studio.locator('canvas[data-orientation="portrait"]').waitFor();
  await studio.locator('[name=title]').fill('منشور تجريبي آمن');await studio.locator('[name=school]').fill('مدرسة تجريبية');
  await studio.locator('[name=body]').fill('نص عام خالٍ من بيانات الطلاب.');
  await studio.locator('[data-poster-archive]').click();assert.equal(await page.locator('#docsMyArchiveDialog').count(),0);
  await studio.locator('[data-poster-save]').click();await studio.getByRole('status').getByText(/حُفظ المنشور/).waitFor();
  await studio.locator('[data-poster-archive]').click();
  const dlg=page.locator('#docsMyArchiveDialog');await dlg.locator('[data-preview]').waitFor({state:'visible'});
  assert.equal(await dlg.locator('[data-save]').isDisabled(),true);assert.equal(sent.length,0);
  await dlg.locator('[data-approval]').check();await dlg.locator('[data-save]').click();
  await dlg.getByRole('link',{name:'فتح العمل في ماي الذات'}).waitFor({state:'visible'});
  assert.equal(sent.length,1);assert.equal(sent[0].headers['x-archive-category'],'posters');assert.equal(sent[0].headers['x-archive-approved'],'yes');
  assert.match(sent[0].body?.subarray(0,8).toString(),/^%PDF-/);
 }finally{await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
});
