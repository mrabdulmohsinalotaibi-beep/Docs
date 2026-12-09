import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';
import {watchFixtureNetwork} from './browser-fixture-settle.mjs';
const owner='usr_works_table_fixture';
const fixture=[{id:'test-works-1',title:'برنامج الانضباط التجريبي',studentName:'طالب تجريبي ألف',studentKey:'fixture-student-1',kind:'برنامج',status:'قيد التنفيذ',hijriDate:'1448/05/18',dueHijri:'1440/01/01',body:'شاهد تجريبي خاص'},{id:'test-works-2',title:'لقاء تجريبي خاص',student_name:'طالب تجريبي باء',student_key:'fixture-student-2',kind:'لقاء',status:'مكتمل',hijriDate:'1448/05/22'}];
test('custom work filters keep originals, save variants and open the actual print-ready document',{timeout:90000},async()=>{
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(path.startsWith('/api/')){
   const signed=path==='/api/auth/me';
   res.writeHead(signed?200:503,{'content-type':'application/json','cache-control':'no-store'});
   res.end(JSON.stringify(signed?{ok:true,user:{id:owner,name:'حساب تجريبي',loginIdentifier:'works@example.invalid'}}:{ok:false,code:'OFFLINE_FIXTURE'}));return;
  }
  const response=await worker.fetch(new Request('https://docs.athat.app'+path),{});
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  for(const width of [390,820]){
   const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});page.setDefaultTimeout(10000);
   const errors=[];
   const fixtureReads=new Set(), fixturePaths=new Set(['/api/students','/api/students/insights','/api/students/care/categories','/api/students/a4','/api/guidance/records']);
   const address='127.0.0.1:'+server.address().port;
   const waitQuiet=await watchFixtureNetwork(page,'http://'+address);
   const fixturePath=url=>{const u=new URL(url);return u.host===address&&fixturePaths.has(u.pathname)?u.pathname:''};
   const canceled=new Map();let navigationAt=-Infinity;
   const recordCanceled=(path,at)=>canceled.set(path,[...(canceled.get(path)||[]),at]);
   page.on('request',req=>{if(req.method()==='GET'&&fixturePath(req.url()))fixtureReads.add(req)});
   page.on('requestfinished',req=>fixtureReads.delete(req));
   page.on('requestfailed',req=>{
    const tracked=fixtureReads.delete(req);
    if(tracked&&Date.now()-navigationAt<650)recordCanceled(fixturePath(req.url()),Date.now());
   });
   page.on('pageerror',e=>errors.push({message:e.message,at:Date.now(),navigationAt}));
   const settleFixture=async()=>{
    if(process.env.DOCS_BROWSER_ENGINE==='webkit'||process.env.DOCS_TEST_SETTLE==='1')await waitQuiet();
    for(let i=0;i<25;i++){await new Promise(resolve=>setTimeout(resolve,40));if(!fixtureReads.size)break;}
    navigationAt=Date.now();
    // A knowingly interrupted fixture read may surface as a WebKit navigation cancellation.
    for(const req of fixtureReads)recordCanceled(fixturePath(req.url()),navigationAt);
    fixtureReads.clear();
   };
   const unexpectedErrors=()=>errors.filter(e=>{
    if(process.env.DOCS_BROWSER_ENGINE!=='webkit'||e.at-e.navigationAt>=650)return true;
    const prefix='/'+address,suffix=' due to access control checks.';
    if(!e.message.startsWith(prefix)||!e.message.endsWith(suffix))return true;
    const path=e.message.slice(prefix.length,-suffix.length);
    return !fixturePaths.has(path)||!(canceled.get(path)||[]).some(at=>Math.abs(e.at-at)<=650);
   }).map(e=>e.message);
   page.on('dialog',dialog=>dialog.accept(dialog.type()==='prompt'?'عرض التجربة':undefined));
   try{
    const origin='http://127.0.0.1:'+server.address().port;
    await page.route(new RegExp('^(?!'+origin+'/).*://'),route=>route.abort());
    await page.goto(origin+'/works');await page.locator('#appMain').waitFor({state:'visible'});
    await page.evaluate(({owner,fixture})=>new Promise((ok,no)=>{
     const open=indexedDB.open('athat-docs-unified-v2-'+owner);
     open.onerror=()=>no(open.error);
     open.onsuccess=()=>{const data=open.result,tx=data.transaction('documents','readwrite');for(const record of fixture)tx.objectStore('documents').put(record);tx.oncomplete=()=>{data.close();ok()};tx.onabort=()=>no(tx.error)};
    }),{owner,fixture});
    await settleFixture();await page.reload();await page.locator('#appMain').waitFor({state:'visible'});
    const root=page.locator('#docsWorksTable');
    await root.getByRole('button',{name:fixture[0].title,exact:true}).waitFor();
    assert.equal(await root.locator('tbody tr').count(),2);
    const doneStat=root.locator('[data-work-quick-status="done"]'),activeStat=root.locator('[data-work-quick-status="active"]');
    await doneStat.click();
    assert.equal(await doneStat.getAttribute('aria-pressed'),'true');
    assert.equal(await root.locator('tbody .work-table-link').count(),1);
    assert.equal(await root.locator('tbody .work-table-link').textContent(),fixture[1].title);
    const search=root.getByRole('searchbox');
    await search.fill('الانضباط');
    assert.equal(await root.locator('tbody .work-table-link').count(),0);
    await activeStat.click();
    assert.equal(await doneStat.getAttribute('aria-pressed'),'false');
    assert.equal(await root.locator('tbody .work-table-link').textContent(),fixture[0].title);
    await activeStat.click();
    assert.equal(await activeStat.getAttribute('aria-pressed'),'false');
    assert.equal(await search.inputValue(),'الانضباط');
    assert.equal(await root.locator('tbody .work-table-link').count(),1);
    await search.fill('');
    assert.equal(await root.locator('tbody .work-table-link').count(),2);

    const analysisTab=root.getByRole('button',{name:'التحليل',exact:true});
    await analysisTab.click();
    const counselor=root.locator('.work-counselor-grid');
    await root.getByRole('heading',{name:'تحليل الموجّه الطلابي'}).waitFor();
    assert.match(await counselor.locator('[data-counselor-metric="students"] strong').textContent(),/^[١1]$/);
    assert.match(await counselor.locator('[data-counselor-metric="followups"] strong').textContent(),/^[١1]$/);
    assert.doesNotMatch(await counselor.innerText(),/طالب تجريبي|برنامج الانضباط التجريبي/);
    const late=counselor.locator('button[data-counselor-metric="late"]');
    await late.click();
    assert.equal(await root.locator('tbody .work-table-link').count(),1);
    assert.equal(await root.locator('tbody .work-table-link').textContent(),fixture[0].title);
    await root.getByRole('button',{name:'إزالة التحليل: متأخرة حسب الموعد',exact:true}).click();
    assert.equal(await root.locator('tbody .work-table-link').count(),2);

    const drawer=page.locator('#docsWorkFilterDrawer'),quick=page.locator('#docsWorkColumnFilter');

    const scrollArea=root.getByRole('region',{name:'أعمدة جدول الأعمال'});
    const mobileTools=root.getByRole('dialog',{name:'أدوات الجدول'});
    const columnsMenu=root.getByRole('dialog',{name:'الأعمدة',exact:true});
    const pressTool=async name=>{
     await root.getByRole('button',{name:'المزيد ⋯',exact:true}).click();
     await mobileTools.getByRole('button',{name,exact:true}).click();
    };
    const openColumns=async()=>{await root.getByRole('button',{name:'الأعمدة',exact:true}).click()};
    const addColumn=async()=>{
     await openColumns();await columnsMenu.getByRole('button',{name:/^(?:＋ )?إضافة عمود$/}).click();
    };
    const requestDelete=async record=>{
     await root.getByRole('button',{name:'خيارات السجل: '+record.title,exact:true}).click();
     await root.getByRole('dialog',{name:'خيارات السجل',exact:true}).getByRole('button',{name:'نقل إلى سلة المحذوفات',exact:true}).click();
    };
    const testScroll=async()=>{
     const result=await scrollArea.evaluate(area=>{
      const title=area.querySelector('tbody td:first-child'),second=area.querySelector('tbody td:nth-child(2)'),student=title.querySelector('.work-pinned-student');
      area.scrollLeft=0; const before=[title.getBoundingClientRect().right,second.getBoundingClientRect().right,student.getBoundingClientRect().right];
      area.scrollLeft=-(area.scrollWidth-area.clientWidth);const after=[title.getBoundingClientRect().right,second.getBoundingClientRect().right,student.getBoundingClientRect().right],amount=area.scrollLeft;
      area.scrollLeft=0;
      return {width:area.scrollWidth-area.clientWidth,amount,sticky:Math.max(Math.abs(before[0]-after[0]),Math.abs(before[2]-after[2])),moved:Math.abs(before[1]-after[1])};
     });
     assert.ok(result.width>8&&result.amount<-8&&result.moved>8,'columns scroll horizontally in RTL');
     assert.ok(result.sticky<=2,'the student and record title stay pinned on the right');
     assert.equal(await root.evaluate(el=>el.scrollWidth<=el.clientWidth+2),true,'scroll stays inside the table');
    };
    const directFilter=async label=>{
     await root.getByRole('button',{name:/^فلترة(?: |$)/}).click();
     await drawer.getByRole('button',{name:'فلترة '+label,exact:true}).click();
    };
    const finishDirectFilter=async()=>{await drawer.getByRole('button',{name:'إغلاق',exact:true}).click()};
    assert.equal(await root.locator('thead').isVisible(),true);
    assert.equal(await root.locator('thead .work-table-column-filter').count(),0);
    assert.deepEqual(await root.locator('.work-table-top button').allTextContents(),['＋ عمل جديد','الأعمدة','المزيد ⋯']);
    assert.deepEqual(await root.locator('tbody tr td:first-child .work-pinned-student').allTextContents(),['طالب تجريبي باء','طالب تجريبي ألف']);
    assert.match(await root.locator('thead th').first().textContent(),/الطالب/);
    await testScroll();
    if(process.env.WORK_FILTER_PREVIEW_DIR)await root.screenshot({path:process.env.WORK_FILTER_PREVIEW_DIR+'/unified-table-'+width+'.png'});
    if(width===390){
     await page.setViewportSize({width:320,height:850});await testScroll();
     if(process.env.WORK_FILTER_PREVIEW_DIR)await root.screenshot({path:process.env.WORK_FILTER_PREVIEW_DIR+'/unified-table-320.png'});
     await page.setViewportSize({width,height:900});
    }
    const statusEdit=root.getByLabel('حالة العمل · '+fixture[0].title,{exact:true});
    await statusEdit.selectOption('done');
    await root.getByText('تم حفظ التعديل في الجدول.',{exact:true}).waitFor();
    const kindEdit=root.getByLabel('نوع العمل · '+fixture[0].title,{exact:true});
    await kindEdit.selectOption('المواظبة');
    await root.getByText('تم حفظ التعديل في الجدول.',{exact:true}).waitFor();
    const original=await page.evaluate(id=>new Promise((ok,no)=>{
     const q=indexedDB.open('athat-docs-unified-v2-'+id);q.onerror=()=>no(q.error);
     q.onsuccess=()=>{const database=q.result,r=database.transaction('documents').objectStore('documents').get('test-works-1');r.onsuccess=()=>{database.close();ok(r.result)};r.onerror=()=>no(r.error)};
    }),owner);
    assert.equal(original.kind,'برنامج');assert.equal(original.status,'قيد التنفيذ');assert.equal(original.body,'شاهد تجريبي خاص');
    await settleFixture();await page.reload();await page.locator('#appMain').waitFor({state:'visible'});
    await statusEdit.waitFor();assert.equal(await statusEdit.inputValue(),'done');
    assert.equal(await kindEdit.inputValue(),'المواظبة');
    await directFilter('النوع');
    assert.doesNotMatch(await quick.innerText(),/يساوي/);
    assert.equal(await quick.getByRole('checkbox').count(),2);
    assert.equal(await quick.getByRole('checkbox',{name:'المواظبة',exact:true}).count(),1);
    await quick.getByRole('checkbox',{name:'المواظبة',exact:true}).check();
    await quick.getByRole('button',{name:'تطبيق',exact:true}).click();
    await finishDirectFilter();
    assert.equal(await root.locator('tbody .work-table-link').count(),1);
    await root.getByRole('button',{name:/^فلترة \(/}).click();
    const geometry=await drawer.evaluate(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:innerWidth-r.right,bottom:innerHeight-r.bottom};});
    assert.ok(Math.abs(geometry.right-geometry.left)<=2);
    assert.ok(Math.abs(geometry.bottom)<=2);
    assert.equal(await drawer.getByRole('button',{name:'فلترة المصدر',exact:true}).isVisible(),false);
    await drawer.getByText('المزيد من الفلاتر',{exact:true}).click();
    assert.equal(await drawer.getByRole('button',{name:'فلترة المصدر',exact:true}).isVisible(),true);
    await drawer.getByRole('button',{name:'فلترة الفصل الدراسي',exact:true}).click();
    await quick.getByRole('checkbox',{name:/الفصل الأول/}).check();
    await quick.getByRole('button',{name:'تطبيق',exact:true}).click();
    await drawer.getByRole('button',{name:'إغلاق',exact:true}).click();
    assert.equal(await root.locator('.work-filter-chip').count(),2);
    if(process.env.WORK_FILTER_PREVIEW_DIR){
     await page.setViewportSize({width,height:width===390?1000:960});
     await page.evaluate(()=>window.scrollTo(0,0));
     await page.screenshot({path:process.env.WORK_FILTER_PREVIEW_DIR+'/filters-compact-'+width+'.png'});
     await root.getByRole('button',{name:/^فلترة \(/}).click();
     await page.screenshot({path:process.env.WORK_FILTER_PREVIEW_DIR+'/filters-panel-'+width+'.png'});
     await drawer.getByRole('button',{name:'إغلاق',exact:true}).click();
    }
    await root.getByRole('button',{name:/إزالة الفصل الدراسي:/}).click();
    assert.equal(await root.locator('.work-filter-chip').count(),1);
    assert.equal(await root.locator('tbody .work-table-link').count(),1);
    await root.getByRole('button',{name:'مسح كل الفلاتر'}).click();
    await directFilter('التاريخ الهجري');
    await quick.getByRole('checkbox',{name:'1448/05/18 هـ',exact:true}).check();
    await quick.getByRole('checkbox',{name:'1448/05/22 هـ',exact:true}).check();
    await quick.getByRole('button',{name:'تطبيق',exact:true}).click();
    await finishDirectFilter();
    assert.equal(await root.locator('tbody .work-table-link').count(),2);
    await root.getByRole('button',{name:'مسح كل الفلاتر'}).click();
    await statusEdit.selectOption('');
    await root.getByText('تم حفظ التعديل في الجدول.',{exact:true}).waitFor();
    await root.getByRole('button',{name:'فلترة',exact:true}).click();
    await root.getByRole('button',{name:'كيف أعدّل النوع والحالة؟'}).click();
    await root.getByRole('dialog',{name:'التعديل من الجدول'}).getByRole('button',{name:'إغلاق'}).click();
    await finishDirectFilter();
    await root.getByRole('button',{name:'فلترة',exact:true}).click();
    await drawer.locator('summary').filter({hasText:'شروط متقدمة'}).click();
    await root.getByLabel('قيمة الفلتر 3',{exact:true}).selectOption('done');
    await root.getByRole('button',{name:fixture[0].title,exact:true}).waitFor({state:'hidden'});
    await root.getByRole('button',{name:'＋ إضافة فلتر'}).click();
    await root.getByLabel('حقل الفلتر 4',{exact:true}).selectOption('date');
    await root.getByLabel('تاريخ الفلتر 4',{exact:true}).fill('١٤٤٨/٠٥/٢٢');await root.getByLabel('تاريخ الفلتر 4',{exact:true}).press('Tab');
    assert.equal(await root.locator('tbody tr').count(),1);
    await drawer.getByRole('button',{name:'إغلاق',exact:true}).click();
    await root.getByRole('button',{name:'العروض المحفوظة',exact:true}).click();
    await root.getByRole('button',{name:'حفظ كعرض جديد'}).click();
    await page.locator('#docsWorkSavedViews').getByRole('button',{name:'إغلاق',exact:true}).click();
    await root.getByRole('button',{name:'مسح كل الفلاتر'}).click();
    assert.equal(await root.locator('tbody tr').count(),2);
    await root.getByRole('button',{name:'العروض المحفوظة',exact:true}).click();
    const savedView=root.getByRole('combobox',{name:'العروض المحفوظة',exact:true});
    await savedView.selectOption({label:'عرض التجربة'});
    await root.getByRole('button',{name:'إعادة تطبيق العرض'}).click();
    assert.equal(await root.locator('tbody tr').count(),1);
    await page.locator('#docsWorkSavedViews').getByRole('button',{name:'إغلاق',exact:true}).click();
    await root.getByRole('button',{name:'التحليل',exact:true}).click();
    assert.equal(await root.getByText('نسبة الإنجاز',{exact:true}).isVisible(),true);
    assert.match(await root.locator('.work-report-dial').innerText(),/١٠٠٪|100٪/);
    assert.equal(await root.getByRole('button',{name:fixture[1].title,exact:true}).count(),0);
    await root.getByLabel('تجميع التحليل حسب').selectOption('status');
    assert.equal(await root.locator('.work-report-bars').getByText('مكتمل',{exact:true}).count(),1);
    if(width===390&&process.env.WORK_REPORT_PREVIEW)await root.screenshot({path:process.env.WORK_REPORT_PREVIEW});
    await root.getByRole('button',{name:'التصدير',exact:true}).click();
    const csvReady=page.waitForEvent('download');
    await root.getByRole('button',{name:'تنزيل ملخص CSV',exact:true}).click();
    const csv=await readFile(await (await csvReady).path(),'utf8');
    assert.match(csv,/"الإجمالي","الأعمال المطابقة","1"/);
    assert.doesNotMatch(csv,/لقاء تجريبي خاص|شاهد تجريبي خاص/);
    const detailedReady=page.waitForEvent('download');
    await root.getByRole('button',{name:'تنزيل جدول الأعمال CSV',exact:true}).click();
    const detailed=await readFile(await (await detailedReady).path(),'utf8');
    assert.match(detailed,/لقاء تجريبي خاص/);
    assert.doesNotMatch(detailed,/برنامج الانضباط التجريبي|شاهد تجريبي خاص/);
    const popupReady=page.waitForEvent('popup');
    await root.getByRole('button',{name:'فتح ملخص A4 للطباعة',exact:true}).click();
    const summaryPage=await popupReady;
    await summaryPage.getByRole('button',{name:'طباعة أو حفظ PDF'}).waitFor();
    assert.match(await summaryPage.locator('tbody').innerText(),/الأعمال المطابقة/);
    assert.doesNotMatch(await summaryPage.locator('body').innerText(),/لقاء تجريبي خاص|شاهد تجريبي خاص/);
    await summaryPage.close();
    await root.getByRole('button',{name:'الجدول',exact:true}).click();
    assert.equal(await root.locator('tbody tr').count(),1);
    await pressTool('عرض للزيارة');
    const visit=page.locator('#docsTableVisit');await visit.waitFor();
    assert.doesNotMatch(await visit.textContent(),/لقاء تجريبي خاص|شاهد تجريبي خاص|طالب تجريبي/);
    await visit.getByRole('button',{name:'إغلاق'}).click();
    await requestDelete(fixture[1]);
    const confirmDelete=root.getByRole('dialog',{name:'تأكيد حذف السجل'});
    await confirmDelete.waitFor();
    assert.match(await confirmDelete.innerText(),/هل تؤكد حذف «لقاء تجريبي خاص»/);
    assert.match(await confirmDelete.innerText(),/سلة هذا الجهاز فقط/);
    await confirmDelete.getByRole('button',{name:'لا، إلغاء',exact:true}).click();
    assert.equal(await root.getByRole('button',{name:fixture[1].title,exact:true}).count(),1);
    await requestDelete(fixture[1]);
    await confirmDelete.getByRole('button',{name:'نعم، احذف',exact:true}).click();
    await root.getByText('نُقل السجل إلى سلة المحذوفات.',{exact:true}).waitFor();
    assert.equal(await root.getByRole('button',{name:fixture[1].title,exact:true}).count(),0);
    // A separate device has a newer copy. Exercise the shipped receive function against the device's real IndexedDB.
    const other=await browser.newPage({serviceWorkers:'block'});
    try{
     await other.route(new RegExp('^(?!'+origin+'/).*://'),route=>route.abort());
     await other.goto(origin);
     await other.locator('#appMain').waitFor({state:'visible'});
     const peerCopy=await other.evaluate(({owner,record})=>new Promise((ok,no)=>{
      const q=indexedDB.open('athat-docs-unified-v2-'+owner,3);
      q.onupgradeneeded=()=>{for(const name of ['documents','deletions','cloudSnapshots'])if(!q.result.objectStoreNames.contains(name))q.result.createObjectStore(name,{keyPath:'id'})};
      q.onerror=()=>no(q.error);
      q.onsuccess=()=>{const db=q.result,tx=db.transaction('documents','readwrite');tx.objectStore('documents').put(record);tx.oncomplete=()=>{db.close();ok(record)};tx.onabort=()=>no(tx.error)};
     }),{owner,record:{...fixture[1],updated:'2030-01-01T00:00:00.000Z',body:'نسخة تجريبية من الجهاز الآخر'}});
     const syncResponse=await page.request.get(origin+'/auto-sync.js');
     assert.ok(syncResponse.ok());
     const contents=await syncResponse.text(), begin=contents.indexOf('(()=>'), end=contents.indexOf("document.addEventListener('athat-docs-login'");
     assert.ok(begin>=0&&end>begin,'automatic sync receive fixture');
     const syncResult=await page.evaluate(contents.slice(begin,end)+'userId='+JSON.stringify(owner)+';return integrate('+JSON.stringify([peerCopy])+');})();');
     const present=await page.evaluate(({owner,peerCopy})=>{
      const inspect=()=>new Promise((ok,no)=>{
       const q=indexedDB.open('athat-docs-unified-v2-'+owner);
       q.onerror=()=>no(q.error);
       q.onsuccess=()=>{const db=q.result,tx=db.transaction('documents'),r=tx.objectStore('documents').get(peerCopy.id);r.onsuccess=()=>{db.close();ok(r.result??null)};r.onerror=()=>no(r.error)};
      });
      return inspect();
     },{owner,peerCopy});
     assert.equal(syncResult.added,0,'do not recreate a locally trashed record during automatic sync');
     assert.equal(present,null);
     assert.equal(await other.evaluate(({owner,id})=>new Promise((ok,no)=>{
      const q=indexedDB.open('athat-docs-unified-v2-'+owner);
      q.onerror=()=>no(q.error);q.onsuccess=()=>{const db=q.result,r=db.transaction('documents').objectStore('documents').get(id);r.onsuccess=()=>{db.close();ok(r.result?.id)};r.onerror=()=>no(r.error)};
     }),{owner,id:peerCopy.id}),peerCopy.id,'local trash did not remove the other device copy');
    }finally{await other.close()}
    await pressTool('سلة المحذوفات');
    const bin=root.getByRole('dialog',{name:'سلة محذوفات الأعمال'});
    await bin.getByRole('button',{name:'استرجاع: '+fixture[1].title,exact:true}).click();
    await bin.getByText('السلة فاضية.',{exact:true}).waitFor();
    await bin.getByRole('button',{name:'إغلاق',exact:true}).click();
    assert.equal(await root.getByRole('button',{name:fixture[1].title,exact:true}).count(),1);
    await addColumn();
    const property=root.getByRole('dialog',{name:'إعدادات الأعمدة',exact:true});
    await property.getByText('خاصية جديدة',{exact:true}).waitFor();
    await property.getByLabel('اسم الخاصية',{exact:true}).fill('عدد المستفيدين');
    await property.getByRole('button',{name:'رقم',exact:true}).click();
    await property.getByLabel('لون العمود',{exact:true}).selectOption('sage');
    await property.getByLabel('تنسيق النص',{exact:true}).selectOption('bold');
    await property.getByRole('button',{name:'حفظ',exact:true}).click();
    await root.getByText('تم حفظ العمود على هذا الجهاز.',{exact:true}).waitFor();
    const cell=root.getByLabel('عدد المستفيدين · '+fixture[1].title,{exact:true});
    await cell.fill('١٢');await cell.press('Tab');
    await root.getByText('حُفظت قيمة العمود على هذا الجهاز.',{exact:true}).waitFor();
    await settleFixture();await page.reload();await page.locator('#appMain').waitFor({state:'visible'});
    await cell.waitFor();
    assert.equal(await cell.inputValue(),'12');
    assert.equal(await cell.locator('..').getAttribute('data-column-color'),'sage');
    assert.equal(await cell.locator('..').getAttribute('data-column-font'),'bold');
    await testScroll();
    await cell.scrollIntoViewIfNeeded();
    const cellInBounds=await cell.evaluate(el=>{const a=el.closest('.work-table-grid').getBoundingClientRect(),h=el.closest('tr').firstElementChild.getBoundingClientRect(),r=el.getBoundingClientRect();return r.left>=a.left-2&&r.right<=h.left+2});
    assert.ok(cellInBounds,'custom field is uncovered and readable while the student stays pinned');
    if(process.env.WORK_FILTER_PREVIEW_DIR)await root.screenshot({path:process.env.WORK_FILTER_PREVIEW_DIR+'/unified-table-custom-'+width+'.png'});
    await openColumns();
    await columnsMenu.getByRole('button',{name:'عدد المستفيدين',exact:true}).click();
    await property.getByRole('button',{name:'إزالة الخاصية',exact:true}).click();
    await cell.waitFor({state:'hidden'});
    await openColumns();await columnsMenu.getByRole('button',{name:'عدد المستفيدين (تمت إزالته)',exact:true}).click();
    await property.getByRole('button',{name:'استرجاع الخاصية',exact:true}).click();
    await cell.waitFor();assert.equal(await cell.inputValue(),'12');
    assert.equal(new URL(page.url()).pathname,'/works');
    await settleFixture();await page.goto(origin+'/works');await page.locator('#appMain').waitFor({state:'visible'});
    await root.getByRole('button',{name:fixture[1].title,exact:true}).waitFor();
    assert.equal(await root.locator('tbody tr').count(),1);
    assert.equal(await root.evaluate(el=>el.scrollWidth<=el.clientWidth+2),true);
    await root.getByRole('button',{name:fixture[1].title,exact:true}).click();
    const article=page.locator('#docsWorkArticle');await article.locator('[data-print]:enabled').waitFor();
    assert.equal(await article.locator('#docsWorkArticleTitle').textContent(),fixture[1].title);
    await article.locator('[data-close]').click();
    await root.waitFor();assert.equal(new URL(page.url()).pathname,'/works');
    await settleFixture();await page.locator('#workspace-worktable').getByRole('button',{name:'الأقسام والأدوات',exact:true}).click();
    assert.equal(new URL(page.url()).pathname,'/');
    if(width===390){
     await page.locator('#docsOpenWorksTable').click();
     // Filter the actual custom field, then configure a named view without changing the default columns.
     await root.getByRole('button',{name:'مسح كل الفلاتر'}).click();
     await root.getByRole('button',{name:'فلترة',exact:true}).click();
     await drawer.getByText('الأعمدة المخصصة',{exact:true}).click();
     await drawer.getByRole('button',{name:'فلترة عدد المستفيدين',exact:true}).click();
     await quick.getByRole('checkbox',{name:'12',exact:true}).check();
     await quick.getByRole('button',{name:'تطبيق',exact:true}).click();
     await drawer.getByRole('button',{name:'إغلاق',exact:true}).click();
     assert.equal(await root.locator('tbody .work-table-link').count(),1);
     assert.equal(await root.getByRole('button',{name:fixture[1].title,exact:true}).count(),1);
     await root.getByRole('button',{name:'مسح كل الفلاتر'}).click();
     await root.getByRole('button',{name:'العروض المحفوظة',exact:true}).click();
     const vDialog=root.getByRole('dialog',{name:'العروض المحفوظة'});
     await vDialog.getByRole('button',{name:'إعدادات العرض',exact:true}).click();
     const setup=root.getByRole('dialog',{name:'إعدادات العرض'});
     const sortField=setup.getByLabel('عمود الفرز 1',{exact:true});
     await sortField.selectOption({label:'التاريخ الهجري'});
     await setup.getByLabel('اتجاه الفرز 1',{exact:true}).selectOption('asc');
     await setup.getByLabel('تجميع الصفوف حسب',{exact:true}).selectOption('status');
     await setup.getByRole('checkbox',{name:'التاريخ الهجري',exact:true}).uncheck();
     await setup.getByRole('button',{name:'تطبيق إعدادات العرض'}).click();
     await vDialog.getByRole('button',{name:'تحديث العرض',exact:true}).click();
     await vDialog.getByRole('button',{name:'إغلاق',exact:true}).click();
     assert.equal(await root.locator('thead').getByText('التاريخ الهجري',{exact:true}).count(),0);
     assert.deepEqual(await root.locator('tbody .work-table-link').allTextContents(),[fixture[0].title,fixture[1].title]);
     const firstGroup=root.locator('.work-group-toggle').first();
     await firstGroup.click();
     assert.equal(await root.locator('tbody .work-table-link').count(),1);
     await firstGroup.click();
     assert.equal(await root.locator('tbody .work-table-link').count(),2);
     await settleFixture();await page.reload();await page.locator('#appMain').waitFor({state:'visible'});
     await root.locator('.work-group-toggle').first().waitFor();
     assert.equal(await root.locator('thead').getByText('التاريخ الهجري',{exact:true}).count(),0);
     await root.getByRole('button',{name:'العروض المحفوظة',exact:true}).click();
     await vDialog.getByRole('combobox',{name:'العروض المحفوظة',exact:true}).selectOption('');
     await vDialog.getByRole('button',{name:'إغلاق',exact:true}).click();
     assert.equal(await root.locator('thead').getByText('التاريخ الهجري',{exact:true}).count(),1);
     assert.equal(await root.locator('.work-group-toggle').count(),0);
     // Compare batch save and undo against real IndexedDB, not the rendered counts alone.
     await pressTool('تحديد صفوف');
     for(const doc of fixture)await root.getByRole('checkbox',{name:'تحديد السجل: '+doc.title,exact:true}).check();
     await root.getByRole('button',{name:'تعديل المحدد',exact:true}).click();
     const batch=root.getByRole('dialog',{name:'معاينة التعديل الجماعي'});
     await batch.getByLabel('الحقل للتعديل الجماعي',{exact:true}).selectOption('status');
     await batch.getByLabel('القيمة الجديدة للجميع',{exact:true}).selectOption('overdue');
     const readBatch=()=>page.evaluate(({owner,ids})=>new Promise((ok,no)=>{
      const q=indexedDB.open('athat-docs-unified-v2-'+owner);q.onerror=()=>no(q.error);
      q.onsuccess=()=>{const db=q.result,tx=db.transaction(['documents','cloudSnapshots']),result=[];
       for(const id of ids){const d=tx.objectStore('documents').get(id),m=tx.objectStore('cloudSnapshots').get('work-table-meta:local:'+id);result.push([d,m])}
       tx.oncomplete=()=>{db.close();ok(result.map(([d,m])=>[d.result?.status,m.result?.workStatus||'']))};tx.onabort=()=>no(tx.error);
      };
     }),{owner,ids:fixture.map(r=>r.id)});
     const beforeBatch=await readBatch();
     await batch.getByRole('button',{name:'اعتماد التعديل الجماعي',exact:true}).click();
     await root.getByRole('button',{name:'تراجع عن آخر تعديل جماعي',exact:true}).waitFor();
     const applied=await readBatch();
     assert.deepEqual(applied,beforeBatch.map(([original])=>[original,'overdue']));
     const firstStatus=root.getByLabel('حالة العمل · '+fixture[0].title,{exact:true});
     await firstStatus.selectOption('done');
     await root.getByText('تم حفظ التعديل في الجدول.',{exact:true}).waitFor();
     await root.getByRole('button',{name:'تراجع عن آخر تعديل جماعي',exact:true}).click();
     await root.getByText('تغيّرت قيمة أحد السجلات بعد فتح التعديل. لم يُستبدل شيء.',{exact:true}).waitFor();
     assert.deepEqual(await readBatch(),[[beforeBatch[0][0],'done'],[beforeBatch[1][0],'overdue']]);
     await firstStatus.selectOption('overdue');
     await root.getByText('تم حفظ التعديل في الجدول.',{exact:true}).waitFor();
     await root.getByRole('button',{name:'تراجع عن آخر تعديل جماعي',exact:true}).click();
     await root.getByText('تم التراجع عن التعديل الجماعي.',{exact:true}).waitFor();
     assert.deepEqual(await readBatch(),beforeBatch);
    }
    await page.locator('#docsOpenWorksTable').waitFor({state:'attached'});assert.deepEqual(unexpectedErrors(),[]);
   }finally{await page.close();}
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});

test('the signed-in work hub creates originals using existing forms and returns to the same table',{timeout:90000},async()=>{
 const uid='usr_work_hub_fixture';
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(path.startsWith('/api/')){
   const signed=path==='/api/auth/me';
   const students=path==='/api/students';
   res.writeHead(signed||students?200:503,{'content-type':'application/json','cache-control':'no-store'});
   res.end(JSON.stringify(signed?{ok:true,user:{id:uid,name:'حساب تجربة الجدول',loginIdentifier:'hub@example.invalid'}}:students?{ok:true,students:[{key:'fixture-pupil',name:'طالب تجربة الجدول',student_no:'419',grade:'الأول المتوسط',classroom:'1'}]}:{ok:false,code:'OFFLINE_FIXTURE'}));return;
  }
  const response=await worker.fetch(new Request('https://docs.athat.app'+path),{});
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  const engine=process.env.DOCS_BROWSER_ENGINE;
  browser=engine==='webkit'?await webkit.launch():await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  for(const width of [390,820]){
   const page=await browser.newPage({viewport:{width,height:850},serviceWorkers:'block'});
   page.setDefaultTimeout(10000);
   const origin='http://127.0.0.1:'+server.address().port;
   await page.route(new RegExp('^(?!'+origin+'/).*://'),route=>route.abort());
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(origin+'/works');
   const table=page.locator('#docsWorksTable'),newWork=table.getByRole('button',{name:'＋ عمل جديد',exact:true}),dialog=page.locator('#docsNewWorkDialog');
   await newWork.waitFor();
   assert.equal(new URL(page.url()).pathname,'/works');
   assert.equal(await page.locator('#docsEditorialHome').isVisible(),false);
   await newWork.click();
   for(const name of ['برنامج','جلسة إرشادية','متابعة غياب','سجل حالة','مهمة أو عمل يومي','جميع النماذج','إلغاء'])assert.equal(await dialog.getByRole('button',{name,exact:true}).isVisible(),true,name);
   assert.ok(await dialog.evaluate(el=>el.getBoundingClientRect().width<=innerWidth));
   await dialog.getByRole('button',{name:'إلغاء',exact:true}).click();await newWork.waitFor();
   const title='متابعة غياب للاختبار '+width;
   await newWork.click();await dialog.getByRole('button',{name:'متابعة غياب',exact:true}).click();
   await page.locator('#docTitle').fill(title);
   const student=page.locator('#docStudentSelect');
   await student.locator('option[value="fixture-pupil"]').waitFor({state:'attached'});
   await student.selectOption('fixture-pupil');
   assert.equal(await page.locator('#saveDocReturn').textContent(),'حفظ والعودة للجدول');
   await page.locator('#editor [data-jump="saveDoc"]').click();
   await page.locator('#saveDocReturn').click();
   const row=table.getByRole('button',{name:title,exact:true});await row.waitFor().catch(async e=>{console.log('work fixture',await page.locator('#docsEditorSaveStatus').textContent(),await page.locator('#docsWorksTable tbody').allTextContents(),await page.locator('#docTitle').inputValue(),errors);throw e});
   assert.equal(await table.locator('tbody .work-pinned-student').textContent(),'طالب تجربة الجدول');
   assert.equal(await table.locator('tbody tr').count(),1,'only one original was created');
   await row.click();
   const article=page.locator('#docsWorkArticle');await article.locator('[data-print]:enabled').waitFor();
   assert.equal(await article.locator('#docsWorkArticleTitle').textContent(),title);
   await article.locator('[data-close]').click();await newWork.waitFor();
   await newWork.click();await dialog.getByRole('button',{name:'جميع النماذج',exact:true}).click();
   const picker=page.locator('#docsUnifiedTemplate');
   await picker.waitFor();await picker.selectOption({index:1});
   await page.locator('#editor').waitFor();
   assert.equal(await page.locator('#saveDocReturn').textContent(),'حفظ والعودة للجدول');
   await page.locator('#closeEditor').click();await newWork.waitFor();
   assert.equal(await table.locator('tbody tr').count(),1,'closing an untouched form does not add a row');
   await table.getByRole('button',{name:'العروض المحفوظة',exact:true}).click();
   const views=table.getByRole('dialog',{name:'العروض المحفوظة'});
   await views.getByRole('combobox').selectOption({label:'أعمال مرتبطة بالطلاب'});
   await views.getByRole('button',{name:'إغلاق',exact:true}).click();await row.waitFor();
   await page.locator('#docsWorksSections').click();
   await page.locator('#docsEditorialHome').waitFor({state:'visible'});
   await page.locator('#docsFixedHome').click();await page.locator('#docsOpenWorksTable').click();await row.waitFor();
   assert.deepEqual(errors,[]);
   await page.close();
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});

test('work readiness reports a missing proof, edits the same saved program and clears the finding',{timeout:90000},async()=>{
 const uid='usr_readiness_proof_fixture';
 const data={id:'work-ready-original',title:'برنامج توعوي تجريبي للاختبار',kind:'البرامج والأعمال',hijriDate:'1448/05/10',school:'مدرسة التجربة',fields:{'ما تم تنفيذه':'نُفّذ البرنامج وشارك الطلاب في مجموعة من الأنشطة التوعوية.'},status:'مكتمل',photos:[]};
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(path.startsWith('/api/')){
   const signed=path==='/api/auth/me';
   const body=signed?{ok:true,user:{id:uid,name:'حساب الجاهزية التجريبي',loginIdentifier:'readiness@example.invalid'}}:
    path==='/api/guidance/records'?{ok:true,records:[{source_table:'programs',source_record_id:'index-only',title:'برنامج ما عندنا تفاصيله',status:'مكتمل'}]}:
    {ok:true,students:[],rows:[],records:[],categories:[],insights:{}};
   return res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify(body));
  }
  const response=await worker.fetch(new Request('https://docs.athat.app'+path),{});
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  for(const width of [390,820]){
   const page=await browser.newPage({viewport:{width,height:850},serviceWorkers:'block'});page.setDefaultTimeout(14000);
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   const origin='http://127.0.0.1:'+server.address().port,waitQuiet=await watchFixtureNetwork(page,origin);
   await page.route(new RegExp('^(?!'+origin+'/).*://'),route=>route.abort());
   await page.addInitScript(uid=>localStorage.setItem('athat-docs-local-write-consent-v1-'+uid,'no'),uid);
   await page.goto(origin+'/works');
   const table=page.locator('#docsWorksTable');await table.waitFor();
   await page.evaluate(({uid,data})=>new Promise((resolve,reject)=>{
    const req=indexedDB.open('athat-docs-unified-v2-'+uid);
    req.onsuccess=()=>{const conn=req.result,tx=conn.transaction('documents','readwrite');tx.objectStore('documents').put(data);tx.oncomplete=()=>{conn.close();resolve()};tx.onabort=()=>reject(tx.error)};
    req.onerror=()=>reject(req.error);
   }),{uid,data});
   await waitQuiet();await page.reload();await table.getByRole('button',{name:data.title,exact:true}).waitFor();
   await page.locator('#docsWorksSections').click();
   await page.locator('#docsCompactHomeGrid [data-home-group=management]').click();
   const readiness=page.locator('#docsWorkReadiness'),card=readiness.locator('.docs-readiness-row');
   await card.getByText('أرفق شاهدًا للتنفيذ',{exact:true}).waitFor();
   assert.equal(await card.count(),1);
   assert.equal(await card.getByRole('heading').textContent(),data.title);
   assert.equal(await readiness.getByText('برنامج ما عندنا تفاصيله',{exact:true}).count(),0);
   assert.equal(await readiness.getByRole('button',{name:'المواعيد والخطط',exact:true}).isVisible(),true);
   await card.getByRole('button',{name:'استكمل: '+data.title,exact:true}).click();
   await page.locator('#editor').waitFor();
   assert.equal(await page.locator('#docTitle').inputValue(),data.title);
   assert.equal(await page.locator('#docStatus').inputValue(),'مكتمل');
   await page.locator('#photoInput').setInputFiles({name:'witness.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGO8VqHBgA0wYRUdtBIAKQkBhkRJxL4AAAAASUVORK5CYII=','base64')});
   await page.locator('#evidencePreview img').waitFor({state:'attached'});
   const saveReturn=page.locator('#saveDocReturn');
   if(!await saveReturn.isVisible())await page.locator('#editor [data-jump="saveDoc"]').click();
   assert.deepEqual(errors,[]);assert.equal(await saveReturn.textContent(),'حفظ والعودة للجاهزية');await saveReturn.click();
   await readiness.getByText('لا توجد نواقص ظاهرة في السجلات المفحوصة.',{exact:true}).waitFor();
   const stored=await page.evaluate(uid=>new Promise((resolve,reject)=>{
    const req=indexedDB.open('athat-docs-unified-v2-'+uid);
    req.onsuccess=()=>{const conn=req.result,q=conn.transaction('documents').objectStore('documents').getAll();q.onsuccess=()=>{conn.close();resolve(q.result)};q.onerror=()=>reject(q.error)};
    req.onerror=()=>reject(req.error);
   }),uid);
   assert.equal(stored.length,1);assert.equal(stored[0].id,data.id);assert.equal(stored[0].status,'مكتمل');assert.equal(stored[0].photos.length,1);
   await readiness.getByRole('button',{name:'جدول أعمالي',exact:true}).click();
   await table.getByRole('button',{name:data.title,exact:true}).waitFor();
   await page.close();
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
});

test('the signed-in home summary shows private-safe counts and opens the same records in the existing table',{timeout:75000},async()=>{
 const records=[
  {id:'home-done',kind:'البرامج والأعمال',title:'عنوان برنامج خاص',studentName:'اسم طالب خاص',status:'مكتمل',hijriDate:'1448/05/15'},
  {id:'home-active',kind:'متابعة غياب',title:'عنوان متابعة خاص',status:'قيد التنفيذ',hijriDate:'1448/05/20',dueHijri:'1440/01/01'},
  {id:'home-draft',kind:'جلسة إرشادية',title:'عنوان جلسة خاصة',status:'مسودة',hijriDate:'1448/05/22'},
  {id:'home-old',kind:'محضر لجنة',title:'محضر فصل سابق',status:'معتمد',hijriDate:'1447/08/06'},
  {id:'home-archive',kind:'برنامج',title:'مؤرشف خاص',status:'مؤرشف',hijriDate:'1448/05/21'},
 ];
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(path.startsWith('/api/')){res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({ok:true,user:{id:owner,name:'حساب اصطناعي',loginIdentifier:'works@example.invalid'},records:[],students:[],peers:[],rows:[],index:[],categories:[],messages:[],hasMore:false}));return;}
  const r=await worker.fetch(new Request('https://docs.athat.app'+path),{});res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
 });
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));let browser;
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:390,height:830},serviceWorkers:'block'});
  const origin='http://127.0.0.1:'+server.address().port;
  await page.goto(origin);
  const summary=page.locator('#docsWorkHomeSummary'),table=page.locator('#docsWorksTable');
  await summary.waitFor();
  assert.equal(new URL(page.url()).pathname,'/');
  assert.equal(await summary.evaluate(el=>el===document.querySelector('#docsEditorialHome').firstElementChild),true);
  await page.evaluate(({owner,records})=>new Promise((ok,no)=>{const r=indexedDB.open('athat-docs-unified-v2-'+owner);r.onerror=()=>no(r.error);r.onsuccess=()=>{const db=r.result,tx=db.transaction('documents','readwrite');for(const record of records)tx.objectStore('documents').put(record);tx.oncomplete=()=>{db.close();ok()};tx.onerror=()=>no(tx.error)}}),{owner,records});
  await page.reload();await summary.waitFor();
  await page.waitForFunction(()=>/^[١1]$/.test(document.querySelector('#docsWorkHomeSummary [data-home-metric=draft] strong')?.textContent||''));
  assert.equal(await page.locator('#docsStartupNotice').isVisible(),false,await page.locator('#docsStartupNotice').textContent());
  const period=summary.getByLabel('فترة ملخص الأعمال');await period.selectOption('1448-1');
  const value=mode=>summary.locator('[data-home-metric="'+mode+'"] strong');
  await page.waitForFunction(()=>/^[١1]$/.test(document.querySelector('[data-home-metric=draft] strong')?.textContent));
  assert.match(await value('done').textContent(),/^[١1]$/);
  assert.match(await value('active').textContent(),/^[١1]$/);
  assert.match(await value('followup').textContent(),/^[٢2]$/);
  await period.selectOption('all');assert.match(await value('done').textContent(),/^[٢2]$/);
  await period.selectOption('1448-1');
  assert.equal(await summary.locator('.docs-summary-cards').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),2);
  await page.setViewportSize({width:820,height:900});
  assert.equal(await summary.locator('.docs-summary-cards').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),4);
  assert.equal(await summary.evaluate(el=>el.scrollWidth<=el.clientWidth+2),true);
  await summary.locator('[data-home-metric=followup]').click();
  assert.doesNotMatch(await summary.innerText(),/اسم طالب|عنوان برنامج|عنوان متابعة|محضر فصل سابق/);
  await summary.getByRole('button',{name:/شاهد تنفيذ ناقص/}).click();await table.waitFor();
  assert.equal(new URL(page.url()).pathname,'/works');
  assert.deepEqual(await table.locator('tbody .work-table-link').allTextContents(),['عنوان برنامج خاص']);
  await table.getByRole('button',{name:/إزالة الملخص/}).click();
  assert.equal(await table.locator('tbody .work-table-link').count(),records.length);
  await page.locator('#docsFixedHome').click();await summary.waitFor();
  assert.equal(new URL(page.url()).pathname,'/');
  await page.evaluate(()=>document.dispatchEvent(new Event('athat-docs-logout')));
  assert.equal(await summary.isVisible(),false);
  assert.equal(await summary.locator('#docsWorkHomeDetail').innerText(),'');
 }finally{await browser?.close();await new Promise(ok=>server.close(ok));}
});

test('select all filtered work across pages with preview, atomic save, undo and scope reset',{timeout:75000},async()=>{
 const records=Array.from({length:313},(_,i)=>({id:'bulk-'+i,title:(i<200?'مواظبة تجريبية ':'عمل خارج الفلتر ')+i,kind:'متابعة',status:'قيد التنفيذ',hijriDate:'1448/05/18'}));
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(path.startsWith('/api/')){
   res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({ok:true,user:{id:owner,name:'حساب اصطناعي',loginIdentifier:'works@example.invalid'},records:[],students:[],peers:[],rows:[],index:[],categories:[],messages:[],hasMore:false}));return;
  }
  const r=await worker.fetch(new Request('https://docs.athat.app'+path),{});
  res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
 });
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));let browser;
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:390,height:830},serviceWorkers:'block'});
  const origin='http://127.0.0.1:'+server.address().port;
  await page.route(url=>url.origin!==origin,route=>route.abort());
  await page.goto(origin+'/works');await page.locator('#appMain').waitFor({state:'visible'});
  await page.evaluate(({owner,records})=>new Promise((ok,no)=>{
   const req=indexedDB.open('athat-docs-unified-v2-'+owner);
   req.onerror=()=>no(req.error);
   req.onsuccess=()=>{const conn=req.result,tx=conn.transaction('documents','readwrite');for(const row of records)tx.objectStore('documents').put(row);tx.oncomplete=()=>{conn.close();ok()};tx.onabort=()=>no(tx.error)};
  }),{owner,records});
  await page.reload();await page.locator('#appMain').waitFor({state:'visible'});
  const table=page.locator('#docsWorksTable'),search=table.getByRole('searchbox'),selectAll=table.getByRole('button',{name:'تحديد نتائج الفلتر',exact:true});
  const batch=table.getByRole('dialog',{name:'معاينة التعديل الجماعي'});
  const state=()=>page.evaluate(owner=>new Promise((ok,no)=>{
   const req=indexedDB.open('athat-docs-unified-v2-'+owner);
   req.onsuccess=()=>{const db=req.result,tx=db.transaction(['cloudSnapshots','documents']);const pass=tx.objectStore('cloudSnapshots').getAll(),docs=tx.objectStore('documents').getAll();
    tx.oncomplete=()=>{db.close();ok({edited:pass.result.filter(r=>r.id?.startsWith('work-table-meta:local:bulk-')).map(r=>[r.id,r.workStatus]),originals:docs.result.map(r=>r.status)})};tx.onabort=()=>no(tx.error);};req.onerror=()=>no(req.error);
  }),owner);
  await search.fill('مواظبة تجريبية');await selectAll.click();
  assert.equal(await table.locator('tbody input:checked').count(),50);
  assert.match(await table.locator('.work-selection-bar').innerText(),/محدد ٢٠٠ سجل/);
  await table.getByRole('button',{name:'عرض المزيد',exact:true}).click();
  assert.equal(await table.locator('tbody input:checked').count(),100);
  await search.fill('عمل خارج الفلتر');
  assert.equal(await table.locator('tbody input:checked').count(),0);
  assert.equal(await table.getByRole('button',{name:'تعديل المحدد',exact:true}).isDisabled(),true);
  await search.fill('مواظبة تجريبية');await selectAll.click();
  await table.getByRole('button',{name:'تعديل المحدد',exact:true}).click();
  await batch.getByLabel('الحقل للتعديل الجماعي',{exact:true}).selectOption('status');
  await batch.getByLabel('القيمة الجديدة للجميع',{exact:true}).selectOption('overdue');
  assert.match(await batch.innerText(),/سيتغير ٢٠٠ من ٢٠٠ سجل محدد/);
  assert.deepEqual((await state()).edited,[]);
  await batch.getByRole('button',{name:'اعتماد التعديل الجماعي',exact:true}).click();
  const undo=table.getByRole('button',{name:'تراجع عن آخر تعديل جماعي',exact:true});await undo.waitFor();
  const applied=await state();assert.equal(applied.edited.length,200);
  assert.ok(applied.edited.every(([id,status])=>Number(id.split('bulk-')[1])<200&&status==='overdue'));
  assert.equal(applied.originals.length,313);assert.ok(applied.originals.every(s=>s==='قيد التنفيذ'));
  await undo.click();await undo.waitFor({state:'hidden'});assert.deepEqual((await state()).edited,[]);
 }finally{await browser?.close();await new Promise(ok=>server.close(ok));}
});
