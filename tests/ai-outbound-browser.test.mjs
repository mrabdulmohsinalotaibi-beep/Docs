import {openSections} from './work-hub-fixture-nav.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';

test('all editor AI modes show exact editable outbound text before any transmission',{timeout:50000},async()=>{
 const user={id:'usr_outbound_review_fixture',name:'حساب اختبار',loginIdentifier:'fixture@example.invalid'},requests=[];
 const server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'https://docs.athat.app');
   if(url.pathname.startsWith('/api/')){
    let reply=url.pathname==='/api/auth/me'?{ok:true,user}:{ok:true,students:[],records:[],rows:[],peers:[],index:[],categories:[],hasMore:false};
    if(url.pathname==='/api/ai/deepseek'){
     let raw='';for await(const chunk of req)raw+=chunk;
     const request=JSON.parse(raw);requests.push(request);
     const suggestions=Object.fromEntries((request.fields||[]).filter(f=>f.label==='الهدف').map(f=>[f.name,'مقترح اختبار لم يُحفظ بعد']));
     reply={ok:true,suggestions,answer:'ملخص تجريبي قصير',references:[{title:'مصدر اختباري',url:'https://example.invalid/guide',kind:'دليل'}],webAvailable:true};
    }
    res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify(reply));return;
   }
   const response=await worker.fetch(new Request(url),{});
   res.writeHead(response.status,Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
  }catch{res.writeHead(500).end();}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:'block'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.locator('#appMain').waitFor({state:'visible'});
  await openSections(page);await page.locator('#docsCompactHomeGrid [data-home-group=management]').click();await page.locator('[data-readiness-schedule]').click();
  await page.locator('#docsWorkdayBoard').getByRole('button',{name:'برنامج جديد',exact:true}).click();
  await page.locator('#editor.visible').waitFor();
  await page.locator('#docTitle').fill('برنامج اختبار الموافقة');
  await page.locator('#docsAiEntry').click();
  const modal=page.getByRole('dialog',{name:'راجع النص قبل الإرسال'});
  const review=page.locator('#docsAiOutboundReview'), note=page.locator('#aiBrief');
  const generate=page.locator('#aiGenerate'),research=page.locator('#aiResearch');
  const send=modal.getByRole('button',{name:'أوافق، أرسل النص الظاهر'}),cancel=modal.getByRole('button',{name:'إلغاء'});
  const goal=page.locator('#officialFields [data-field="الهدف"]');
  await note.fill('ملاحظة اختبار ٠٥٥١٢٣٤٥٦٧');
  await generate.click();await modal.waitFor();
  assert.equal(requests.length,0);
  await send.click();await modal.getByRole('status').getByText(/لم يُرسل شيء/).waitFor();
  assert.equal(requests.length,0);
  await cancel.click();await modal.waitFor({state:'hidden'});
  await page.locator('#aiNotice').getByText(/أُلغي الإرسال/).waitFor();
  assert.equal(requests.length,0);
  await note.fill('ملاحظة داخل المسودة الأصلية');
  const approve=async(mode,change)=>{
   if(mode==='research')await research.click();
   else{await page.locator('#aiMode').selectOption(mode);await generate.click();}
   await modal.waitFor();
   assert.ok(await review.evaluate(e=>e.getBoundingClientRect().width<=innerWidth&&e.getBoundingClientRect().height<=innerHeight));
   const first=requests.length;
   await change();
   await modal.getByText('الخانات والبيانات المرسلة كاملةً',{exact:true}).click();
   const payloads=(await modal.locator('[data-ai-exact]').textContent()).split('\n\n').map(JSON.parse);
   assert.equal(requests.length,first);
   await send.click();await modal.waitFor({state:'hidden'});
   await page.waitForFunction(()=>!document.querySelector('#aiGenerate').disabled);
   assert.deepEqual(requests.slice(first),payloads);
  };
  await approve('fill',async()=>{
   const text=modal.getByLabel('النص الأساسي الذي سيُرسل');
   assert.match(await text.inputValue(),/ملاحظة داخل المسودة الأصلية/);
   await text.fill('لقاء عن تنظيم وقت المراجعة.');
  });
  assert.equal(await note.inputValue(),'ملاحظة داخل المسودة الأصلية');
  await goal.fill('هدف حالي داخل السجل');
  await approve('rewrite',async()=>{
   const text=modal.getByLabel('محتوى خانة: الهدف');
   assert.equal(await text.inputValue(),'هدف حالي داخل السجل');
   await text.fill('هدف عام بعد تنقيح النص');
  });
  assert.equal(await goal.inputValue(),'هدف حالي داخل السجل');
  await approve('ideas',async()=>{
   await modal.getByLabel('النص الأساسي الذي سيُرسل').fill('أفكار عامة لبرنامج تدريبي');
  });
  await approve('summary',async()=>{
   await modal.getByLabel('النص الأساسي الذي سيُرسل').fill('اختصر النص المعروض');
   await modal.getByLabel('مقتطفات المستند').fill('ملخص وقائع منقح للمراجعة');
  });
  await approve('research',async()=>{
   assert.match(await modal.locator('[data-ai-destination]').textContent(),/خدمات البحث/);
   await modal.getByLabel('عنوان البحث الذي سيُرسل').fill('تخطيط المراجعة الدراسية');
  });
  assert.equal(await page.locator('#docTitle').inputValue(),'برنامج اختبار الموافقة');
  assert.equal(requests.at(-1).brief,'تخطيط المراجعة الدراسية');
  assert.equal(await page.locator('#docStatus').inputValue(),'مسودة');
  assert.deepEqual(errors,[]);
  await page.close();
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
