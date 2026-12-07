import {openSections} from './work-hub-fixture-nav.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';
import {workdayMetadata} from '../src/workday-links.mjs';
test('work management opens the workday directly, separates explicit deadlines and opens existing records', {timeout:50000},async()=>{
 const user={id:'usr_workday_browser_fixture',name:'حساب تجريبي',loginIdentifier:'workday@example.invalid'};
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path.startsWith('/api/')){
   const payload=path==='/api/auth/me'?{ok:true,user}:{ok:true,peers:[],users:[],students:[],records:[],index:[],categories:[],insights:{},rows:[],hasMore:false};
   res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(payload));return;
  }
  const response=await worker.fetch(new Request('https://docs.athat.app'+path),{});
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  for(const viewport of [{width:390,height:800},{width:800,height:1280}]){
   const page=await browser.newPage({viewport,serviceWorkers:'block'});
   try{
    const origin='http://127.0.0.1:'+server.address().port;
    const errors=[];
    let reloading=false;
    page.on('pageerror',error=>{
     // WebKit occasionally reports interrupted background fixture GETs as access-control errors on reload.
     const prefix='/127.0.0.1:'+server.address().port+'/api/';
     const path=error.message.startsWith(prefix)?error.message.slice(prefix.length):'';
     const canceled=reloading&&process.env.DOCS_BROWSER_ENGINE==='webkit'&&
       /^(?:account\/device-export\?table=docs_[a-z_]+&offset=0|students|guidance\/records) due to access control checks\.$/.test(path);
     if(!canceled)errors.push(error.message);
    });
    const reload=async()=>{
     if(process.env.DOCS_BROWSER_ENGINE==='webkit')await page.waitForLoadState('networkidle');
     reloading=true;
     try{await page.reload();await page.locator('#authGate').waitFor({state:'hidden'});}
     finally{reloading=false;}
    };
    await page.goto(origin);await page.locator('#authGate').waitFor({state:'hidden'});
    await page.evaluate(async uid=>{
     const parts=new Intl.DateTimeFormat('en-US-u-ca-islamic-umalqura-nu-latn',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Riyadh'}).formatToParts(new Date());
     const date=k=>parts.find(p=>p.type===k).value; const today=[date('year'),date('month'),date('day')].join('/'), future=String(Number(date('year'))+1)+'/01/01', past=String(Number(date('year'))-1)+'/01/01';
     const data=[
      ['p1','برنامج اليوم','البرامج والأعمال','قيد التنفيذ',today],
      ['p2','برنامج قادم','البرامج والأعمال','قيد التنفيذ',future],
      ['p3','برنامج بلا موعد','البرامج والأعمال','مسودة',''],
      ['p4','برنامج منجز','البرامج والأعمال','مكتمل',today],
      ['p5','سجل المواظبة الخاص','سجل حصر الغياب والتأخير','قيد التنفيذ',today],
      ['p6','برنامج مؤرشف','البرامج والأعمال','مؤرشف',today],
      ['p7','برنامج مضى موعده','البرامج والأعمال','قيد التنفيذ',past],
      ['p8','برنامج موسوم متأخرًا','البرامج والأعمال','متأخر','']
     ];
     const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('athat-docs-unified-v2-'+uid);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
     try{await new Promise((resolve,reject)=>{const t=db.transaction('documents','readwrite'),s=t.objectStore('documents');for(const [id,title,kind,status,due] of data)s.put({id,title,kind,status,created:new Date(2016,0,1).toISOString(),fields:due?{'موعد التنفيذ الهجري':due}:{}});t.oncomplete=resolve;t.onabort=()=>reject(t.error);});}finally{db.close();}
    },user.id);
    await reload();
    await openSections(page);await page.locator('#docsCompactHomeGrid [data-home-group="management"]').click();await page.locator('[data-readiness-schedule]').click();
    const board=page.locator('#docsWorkdayBoard'), list=board.locator('[data-workday-list]');
    await list.getByRole('heading',{name:'برنامج اليوم',exact:true}).waitFor();
    assert.equal(await list.locator('article').count(),1);
    await board.locator('[data-workday-filter="upcoming"]').click();
    await list.getByRole('heading',{name:'برنامج قادم',exact:true}).waitFor();
    await board.locator('[data-workday-filter="overdue"]').click();
    await list.getByRole('heading',{name:'برنامج مضى موعده',exact:true}).waitFor();
    assert.equal(await list.locator('article').count(),1);
    await board.locator('[data-workday-filter="unscheduled"]').click();
    await list.getByRole('heading',{name:'برنامج بلا موعد',exact:true}).waitFor();
    assert.match(await list.textContent(),/حدد موعد العمل/);
    assert.doesNotMatch(await list.textContent(),/مضى موعد العمل|المواظبة|مؤرشف/);
    assert.match(await list.textContent(),/موسوم متأخرًا دون موعد موثق/);
    const unscheduled=list.locator('article').filter({has:page.getByRole('heading',{name:'برنامج بلا موعد',exact:true})});
    await unscheduled.getByRole('button',{name:'الأسبوع والموعد',exact:true}).click();
    const schedule=page.locator('#docsWorkdaySchedule');
    await schedule.locator('[name="week"]').fill('٥٤');
    await schedule.locator('[name="due"]').fill('1448/13/01');
    await schedule.getByRole('button',{name:'حفظ الموعد',exact:true}).click();
    assert.match(await schedule.getByRole('status').textContent(),/أدخل موعدًا هجريًا/);
    const due=await page.evaluate(()=>{
     const p=new Intl.DateTimeFormat('en-US-u-ca-islamic-umalqura-nu-latn',{year:'numeric',timeZone:'Asia/Riyadh'}).formatToParts(new Date());
     return String(Number(p.find(part=>part.type==='year').value)+1)+'/02/02';
    });
    await schedule.locator('[name="week"]').fill('١٠');
    await schedule.locator('[name="due"]').fill(due);
    await schedule.getByRole('button',{name:'حفظ الموعد',exact:true}).click();
    await schedule.waitFor({state:'hidden'});
    await board.locator('[data-workday-filter="upcoming"]').click();
    const scheduled=list.locator('article').filter({has:page.getByRole('heading',{name:'برنامج بلا موعد',exact:true})});
    await scheduled.getByText(/الأسبوع 10/).waitFor();
    await reload();
    await openSections(page);await page.locator('#docsCompactHomeGrid [data-home-group="management"]').click();await page.locator('[data-readiness-schedule]').click();
    await board.locator('[data-workday-filter="upcoming"]').click();
    await scheduled.getByText(/الأسبوع 10/).waitFor();
    await scheduled.getByRole('button',{name:'الأسبوع والموعد',exact:true}).click();
    assert.equal(await schedule.locator('[name="due"]').inputValue(),due);
    const entries=await page.evaluate(async uid=>{
     const d=await new Promise((ok,no)=>{const q=indexedDB.open('athat-docs-unified-v2-'+uid);q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});
     try{
      const read=(table,id)=>new Promise((ok,no)=>{const q=d.transaction(table).objectStore(table).get(id);q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});
      return [await read('documents','p3'),await read('cloudSnapshots','followup:local:p3'),await read('cloudSnapshots','workday-schedule:local:p3')];
     }finally{d.close();}
    },user.id);
    assert.deepEqual(entries[0].fields,{});assert.equal(entries[1],undefined);assert.equal(entries[2].week,'10');
    await schedule.getByRole('button',{name:'العودة إلى موعد السجل الأصلي',exact:true}).click();
    await schedule.waitFor({state:'hidden'});
    await board.locator('[data-workday-filter="unscheduled"]').click();
    await unscheduled.getByRole('heading',{name:'برنامج بلا موعد',exact:true}).waitFor();
    await board.locator('[data-workday-filter="all"]').click();
    assert.equal(await list.locator('article').count(),6);
    await board.getByRole('searchbox').fill('اليوم');
    assert.equal(await list.locator('article').count(),1);
    assert.ok(await board.evaluate(e=>e.scrollWidth<=e.clientWidth+2));
    await list.getByText('خيارات البرنامج الأخرى',{exact:true}).click();
    await list.getByRole('button',{name:'عرض الشواهد',exact:true}).click();
    await page.locator('#docsWorkArticle').getByText('لا توجد شواهد متاحة للعرض في هذه النسخة من السجل.').waitFor();
    await page.locator('#docsWorkArticle [data-close]').click();
    if(!await list.getByRole('button',{name:'تعديل الحالة',exact:true}).isVisible())await list.getByText('خيارات البرنامج الأخرى',{exact:true}).click();
    await list.getByRole('button',{name:'تعديل الحالة',exact:true}).click();
    await page.locator('#editor').waitFor({state:'visible'});
    assert.equal(await page.locator('#docTitle').inputValue(),'برنامج اليوم');
    await page.locator('#closeEditor').click();
    await page.locator('#docsFixedMenu>summary').click();
    await page.locator('#docsFixedMenu [data-primary-group="management"]').click();await page.locator('[data-readiness-schedule]').click();
    await board.getByRole('heading',{name:'أعمالي اليوم',exact:true}).waitFor();
    await list.getByText('خيارات البرنامج الأخرى',{exact:true}).click();
    await list.getByRole('button',{name:'إضافة شاهد',exact:true}).click();
    await page.locator('#editor').waitFor({state:'visible'});
    assert.equal(await page.locator('#docTitle').inputValue(),'برنامج اليوم');
    await page.locator('#closeEditor').click();
    const fixtures=[
     ['plan_tasks','plan1','04 برنامج رفق',{'رقم الأسبوع':'الأسبوع الأول'}],
     ['programs','program1','04 - برنامج رفق',{'مرجع مهمة الخطة':'plan1','week':'١'}],
     ['programs','program10','04 برنامج رفق',{'plan_task_id':'plan1','week_number':'١٠'}],
     ['programs','program9','04 برنامج رفق: الأسبوع التاسع',{'plan_task_id':'plan1'}],
     ['plan_tasks','plan2','05 حصر المتأخرين',{}],
     ['programs','program2','05 - حصر المتأخرين',{}],
     ['plan_tasks','plan3','خطة برنامج فترتين',{}],
     ['programs','semester1','برنامج فترتين',{'plan_task_id':'plan3','الفترة':'الأولى'}],
     ['programs','semester2','برنامج فترتين',{'plan_task_id':'plan3','الفترة':'الثانية'}]
    ].map(([source_table,source_record_id,title,fields])=>({
     source_table,source_record_id,title,fields,workday:workdayMetadata(fields),
     kind:source_table==='programs'?'البرامج والأعمال':'مهام الخطة',status:'مسودة'
    }));
    await page.route('**/api/guidance/records',r=>r.fulfill({json:{ok:true,records:fixtures.map(({fields,...row})=>row)}}));
    await page.route('**/api/guidance/record?*',r=>{
     const id=new URL(r.request().url()).searchParams.get('id');
     return r.fulfill({json:{ok:true,record:fixtures.find(row=>row.source_record_id===id)}});
    });
    await page.locator('#docsFixedMenu>summary').click();
    await page.locator('#docsFixedMenu [data-primary-group="management"]').click();await page.locator('[data-readiness-schedule]').click();
    await board.getByRole('button',{name:'تحديث',exact:true}).click();
    await board.locator('[data-workday-filter="all"]').click();
    await list.getByRole('heading',{name:'04 - برنامج رفق',exact:true}).waitFor();
    assert.equal(await list.locator('article').count(),13);
    assert.equal(await board.locator('[data-workday-filter="all"] strong').textContent(),'13');
    await board.getByRole('searchbox').fill('رفق');
    assert.equal(await list.locator('article').count(),3);
    const linked=list.locator('article').filter({has:page.getByRole('button',{name:'فتح مهمة الخطة',exact:true})});
    assert.equal(await linked.count(),1);
    assert.match(await linked.textContent(),/الأسبوع 1(?!0)/);
    assert.match(await list.textContent(),/الأسبوع 10/);
    assert.match(await list.textContent(),/الأسبوع 9/);
    await linked.getByRole('button',{name:'فتح مهمة الخطة',exact:true}).click();
    await page.locator('#docsWorkArticle').waitFor({state:'visible'});
    await page.locator('#docsWorkArticle [data-close]').click();
    await linked.getByRole('button',{name:'فتح سجل التنفيذ',exact:true}).click();
    await page.locator('#docsWorkArticle').waitFor({state:'visible'});
    await page.locator('#docsWorkArticle [data-close]').click();
    await board.getByRole('searchbox').fill('المتأخرين');
    assert.equal(await list.locator('article').count(),2);
    assert.equal(await list.getByText(/اسم مشابه في سجل آخر؛ لم يُدمج/).count(),2);
    await board.getByRole('searchbox').fill('فترتين');
    assert.equal(await list.locator('article').count(),2);
    assert.match(await list.textContent(),/الفترة 1/);
    assert.match(await list.textContent(),/الفترة 2/);
    assert.doesNotMatch(await list.textContent(),/لم يُدمج/);
    assert.ok(await board.evaluate(e=>e.scrollWidth<=e.clientWidth+2));
    assert.deepEqual(errors,[]);
   }finally{await page.close();}
  }
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
});
