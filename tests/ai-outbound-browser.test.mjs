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
     const draftFields={'الهدف':'مقترح اختبار لم يُحفظ بعد','موضوع المقابلة والإجراءات':'وردت ملاحظة عامة. تم التحقق من سجل الحضور.','التوصيات':'مقترح: مراجعة مؤشرات المواظبة في المتابعة القادمة.'};
     const suggestions=Object.fromEntries((request.fields||[]).filter(f=>Object.hasOwn(draftFields,f.label)).map(f=>[f.name,draftFields[f.label]]));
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
  assert.equal(await page.locator('#aiMode').inputValue(),'counselor-draft');
  await note.fill('موضوع عام عن تنظيم الوقت. جرى استعراض خطة المراجعة.');
  await approve('counselor-draft',async()=>{
   assert.equal(await modal.getByLabel('النص الأساسي الذي سيُرسل').inputValue(),'موضوع عام عن تنظيم الوقت. جرى استعراض خطة المراجعة.');
   assert.equal(await modal.getByLabel('محتوى خانة:',{exact:false}).count(),0);
  });
  assert.equal(await goal.inputValue(),'');
  const fullDraft=requests.at(-1);
  assert.equal(fullDraft.mode,'counselor-draft');
  assert.equal(fullDraft.values,undefined);
  assert.ok(fullDraft.fields.length>1 && fullDraft.fields.some(f=>f.label==='الهدف'));
  assert.doesNotMatch(JSON.stringify(fullDraft),/برنامج اختبار الموافقة|توقيع|تاريخ التنفيذ/);
  await page.getByLabel('مسودة: الهدف',{exact:true}).fill('هدف الموجّه بعد المراجعة');
  await page.locator('#aiApplyAll').click();
  assert.equal(await goal.inputValue(),'هدف الموجّه بعد المراجعة');
  assert.equal(await page.locator('#docStatus').inputValue(),'مسودة');
  await page.locator('#aiUndoFill').click();
  assert.equal(await goal.inputValue(),'');
  await note.fill('ملاحظة داخل المسودة الأصلية');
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
  const interview=await browser.newPage({viewport:{width:768,height:950},serviceWorkers:'block'});
  await interview.goto('http://127.0.0.1:'+server.address().port+'/works');
  await interview.locator('#docsWorksTable').getByRole('button',{name:'＋ عمل جديد',exact:true}).click();
  await interview.locator('#docsNewWorkDialog').getByRole('button',{name:'جلسة إرشادية',exact:true}).click();
  await interview.locator('#docsAiEntry').click();
  await interview.locator('#aiBrief').fill('تكرار التأخر. تم التحقق من سجل الحضور. المطلوب متابعة خلال الفترة القادمة.');
  await interview.locator('#aiGenerate').click();
  await interview.getByRole('dialog',{name:'راجع النص قبل الإرسال'}).getByRole('button',{name:'أوافق، أرسل النص الظاهر'}).click();
  const requestField=title=>interview.locator('#officialFields [data-field="'+title+'"]');
  const proposal=interview.getByLabel('مسودة: موضوع المقابلة والإجراءات',{exact:true});
  await proposal.waitFor();
  assert.equal(await requestField('موضوع المقابلة والإجراءات').inputValue(),'');
  assert.match(await interview.getByLabel('مسودة: التوصيات',{exact:true}).inputValue(),/^مقترح/);
  assert.equal(requests.at(-1).recordType,'الجلسات الفردية');
  await interview.locator('#aiApplyAll').click();
  assert.match(await requestField('موضوع المقابلة والإجراءات').inputValue(),/تم التحقق/);
  assert.match(await requestField('التوصيات').inputValue(),/^مقترح/);
  assert.equal(await interview.locator('#docStudentSelect').inputValue(),'');
  assert.equal(await interview.locator('#docStatus').inputValue(),'مسودة');
  await interview.close();
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
