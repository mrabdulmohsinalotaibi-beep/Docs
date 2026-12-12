import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
import worker from '../worker.js';

test('incident composer: mobile suggestion, local Hijri date, consent, editable unsaved draft', {timeout:50000}, async()=>{
 const user={id:'usr_incident_fixture',name:'حساب تجريبي',loginIdentifier:'test@example.invalid'};
 const requests=[];
 const description='حدث خلاف بين طالبين. استمع الموجه للطرفين وأوقف النقاش.';
 const server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'https://docs.athat.app');
   if(url.pathname.startsWith('/api/')){
    let data=url.pathname==='/api/auth/me'?{ok:true,user}:{ok:true,rows:[],records:[],students:[],peers:[]};
    if(url.pathname==='/api/ai/deepseek'){
     let raw='';for await(const chunk of req)raw+=chunk;
     const input=JSON.parse(raw);requests.push(input);
     const descriptionField=input.fields.find(f=>/وصف|تفاصيل|ملخص|الواقعة/.test(f.label))||input.fields.find(f=>f.type==='textarea')||input.fields[0];
     const title=input.fields.find(f=>f.label==='عنوان السجل');
     data={ok:true,suggestions:{...(descriptionField?{[descriptionField.name]:'استمع الموجّه إلى الطرفين بعد خلاف لفظي.'}:{}),...(title?{[title.name]:'متابعة خلاف لفظي'}:{})}};
    }
    res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(data));return;
   }
   const response=await worker.fetch(new Request(url),{});
   res.writeHead(response.status,Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
  }catch{res.writeHead(500).end();}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:390,height:820},serviceWorkers:'block'});
  const fatal=[];page.on('pageerror',error=>fatal.push(String(error)));
  const base='http://127.0.0.1:'+server.address().port;
  await page.route('**/*',route=>route.request().url().startsWith(base+'/')?route.continue():route.abort());
  page.setDefaultTimeout(8500);
  await page.goto(base+'/works');
  await page.locator('#appMain').waitFor({state:'visible'});
  await page.locator('#docsWorksTable').waitFor({state:'visible'});
  await page.locator('#docsWorksTable').getByRole('button',{name:/عمل جديد|إضافة عمل/}).first().click();
  await page.locator('#docsNewWorkDialog').getByRole('button',{name:/حوّل واقعة/}).click();
  const dialog=page.locator('#docsIncidentDialog');
  assert.ok(await dialog.evaluate(e=>e.getBoundingClientRect().width<innerWidth));
  await dialog.getByLabel('وصف الواقعة').fill('حدث خلاف بين طالبين بعد تأخر أحدهما.');
  assert.equal(await dialog.locator('select').inputValue(),'');
  await dialog.getByLabel('وصف الواقعة').fill(description+' https://example.invalid/');
  assert.equal(await dialog.locator('select').inputValue(),'noor:violation');
  await dialog.getByRole('button',{name:/ولّد/}).click();
  assert.equal(requests.length,0);
  assert.match(await dialog.getByRole('status').textContent(),/الروابط/);
  await dialog.getByLabel('وصف الواقعة').fill(description);
  await dialog.getByRole('button',{name:'التقويم الهجري'}).click();
  await page.getByRole('dialog',{name:'اختيار تاريخ هجري'}).getByRole('button',{name:'اليوم',exact:true}).click();
  const date=await dialog.locator('input').inputValue();
  assert.match(date,/^1\d{3}\/\d\d\/\d\d$/);
  await dialog.getByRole('button',{name:/ولّد/}).click();
  const review=page.getByRole('dialog',{name:'راجع النص قبل الإرسال'});
  await review.waitFor();
  assert.equal(requests.length,0);
  assert.equal(await page.locator('#docStudentSearch').inputValue(),'');
  assert.equal(await page.locator('#photoInput').inputValue(),'');
  await review.getByRole('button',{name:/أوافق/}).click();
  const paper=page.getByRole('article',{name:'معاينة المحضر'});
  await paper.getByText('استمع الموجّه إلى الطرفين بعد خلاف لفظي.',{exact:true}).waitFor();
  await paper.getByRole('heading',{name:'متابعة خلاف لفظي',exact:true}).waitFor();
  assert.match(await paper.innerText(),new RegExp(date));
  assert.equal(await page.locator('#aiSuggestions textarea:visible').count(),0);
  await page.getByText('تعديل صياغة المحضر',{exact:true}).click();
  const suggestion=page.locator('#aiSuggestions textarea').filter({visible:true}).last();
  await suggestion.waitFor();
  assert.equal(requests.length,1);
  assert.equal(requests[0].mode,'incident-draft');
  assert.equal(requests[0].brief,description);
  assert.equal(JSON.stringify(requests[0]).includes(date),false);
  assert.doesNotMatch(JSON.stringify(requests[0]),/اسم الطالب|تاريخ الواقعة|test@example|حسم|شواهد/);
  assert.ok(await page.locator('#editor').evaluate((e,date)=>[...e.querySelectorAll('input')].some(i=>i.value===date),date));
  await suggestion.fill('نص منقّح من الموجّه بعد مراجعته.');
  await paper.getByText('نص منقّح من الموجّه بعد مراجعته.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'اعتماد الصياغة في النموذج',exact:true}).click();
  assert.equal(await page.locator('#docTitle').inputValue(),'متابعة خلاف لفظي');
  assert.equal(await page.locator('#docStatus').inputValue(),'مسودة');
  assert.match(await page.locator('#aiNotice').textContent(),/قبل الحفظ/);
  assert.equal(await page.locator('#editor').evaluate(e=>Array.from(e.querySelectorAll('[data-field]')).some(i=>i.value==='نص منقّح من الموجّه بعد مراجعته.')),true);
  assert.deepEqual(fatal,[]);
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
