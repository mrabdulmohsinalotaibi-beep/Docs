import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';
const owner='usr_works_table_fixture';
const fixture=[{id:'test-works-1',title:'برنامج الانضباط التجريبي',kind:'برنامج',status:'قيد التنفيذ',hijriDate:'1448/05/18',body:'شاهد تجريبي خاص'},{id:'test-works-2',title:'لقاء تجريبي خاص',kind:'لقاء',status:'مكتمل',hijriDate:'1448/05/22'}];
test('custom work filters keep originals, save variants and open the actual print-ready document',{timeout:60000},async()=>{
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
    await page.goto(origin);await page.locator('#appMain').waitFor({state:'visible'});
    await page.evaluate(({owner,fixture})=>new Promise((ok,no)=>{
     const open=indexedDB.open('athat-docs-unified-v2-'+owner);
     open.onerror=()=>no(open.error);
     open.onsuccess=()=>{const data=open.result,tx=data.transaction('documents','readwrite');for(const record of fixture)tx.objectStore('documents').put(record);tx.oncomplete=()=>{data.close();ok()};tx.onabort=()=>no(tx.error)};
    }),{owner,fixture});
    await settleFixture();await page.reload();await page.locator('#appMain').waitFor({state:'visible'});
    await page.locator('#docsOpenWorksTable').click();const root=page.locator('#docsWorksTable');
    await root.getByRole('button',{name:fixture[0].title,exact:true}).waitFor();
    assert.equal(await root.locator('tbody tr').count(),2);
    const drawer=page.locator('#docsWorkFilterDrawer'),quick=page.locator('#docsWorkColumnFilter');
    const mobile=width===390;
    const openRowActions=async record=>{
     if(!mobile)return;
     const actions=root.getByRole('button',{name:'خيارات السجل: '+record.title,exact:true});
     if(await actions.getAttribute('aria-expanded')!=='true')await actions.click();
    };
    const directFilter=async label=>{
     if(mobile)await root.getByRole('button',{name:/^فلترة(?: |$)/}).click();
     await (mobile?drawer:root).getByRole('button',{name:'فلترة '+label,exact:true}).click();
    };
    const finishDirectFilter=async()=>{if(mobile)await drawer.getByRole('button',{name:'إغلاق',exact:true}).click()};
    if(mobile){
     assert.equal(await root.locator('thead').isVisible(),false);
     assert.equal(await root.getByRole('button',{name:'حذف: '+fixture[0].title,exact:true}).isVisible(),false);
     assert.equal(await root.getByLabel('نوع العمل · '+fixture[0].title,{exact:true}).isVisible(),false);
     if(process.env.WORK_FILTER_PREVIEW_DIR)await root.screenshot({path:process.env.WORK_FILTER_PREVIEW_DIR+'/mobile-cards-390.png'});
     await page.setViewportSize({width:320,height:850});
     assert.equal(await root.evaluate(el=>el.scrollWidth<=el.clientWidth+2),true);
     if(process.env.WORK_FILTER_PREVIEW_DIR)await root.screenshot({path:process.env.WORK_FILTER_PREVIEW_DIR+'/mobile-cards-320.png'});
     await page.setViewportSize({width,height:900});
    }
    await openRowActions(fixture[0]);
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
    await openRowActions(fixture[0]);await statusEdit.waitFor();assert.equal(await statusEdit.inputValue(),'done');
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
    const geometry=await drawer.evaluate(el=>{const r=el.getBoundingClientRect();return {top:r.top,right:innerWidth-r.right,bottom:innerHeight-r.bottom};});
    assert.ok(Math.abs(geometry.right)<=2);
    assert.ok(Math.abs(width===390?geometry.bottom:geometry.top)<=2);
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
    await openRowActions(fixture[0]);await statusEdit.selectOption('');
    await root.getByText('تم حفظ التعديل في الجدول.',{exact:true}).waitFor();
    if(mobile)await root.getByRole('button',{name:'فلترة',exact:true}).click();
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
    await root.getByRole('button',{name:'عرض للزيارة'}).click();
    const visit=page.locator('#docsTableVisit');await visit.waitFor();
    assert.doesNotMatch(await visit.textContent(),/لقاء تجريبي خاص|شاهد تجريبي خاص/);
    await visit.getByRole('button',{name:'إغلاق'}).click();
    await openRowActions(fixture[1]);
    await root.getByRole('button',{name:'حذف: '+fixture[1].title,exact:true}).click();
    const confirmDelete=root.getByRole('dialog',{name:'تأكيد حذف السجل'});
    await confirmDelete.waitFor();
    assert.match(await confirmDelete.innerText(),/هل تؤكد حذف «لقاء تجريبي خاص»/);
    assert.match(await confirmDelete.innerText(),/سلة هذا الجهاز فقط/);
    await confirmDelete.getByRole('button',{name:'لا، إلغاء',exact:true}).click();
    assert.equal(await root.getByRole('button',{name:fixture[1].title,exact:true}).count(),1);
    await root.getByRole('button',{name:'حذف: '+fixture[1].title,exact:true}).click();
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
    await root.getByRole('button',{name:'سلة المحذوفات',exact:true}).click();
    const bin=root.getByRole('dialog',{name:'سلة محذوفات الأعمال'});
    await bin.getByRole('button',{name:'استرجاع: '+fixture[1].title,exact:true}).click();
    await bin.getByText('السلة فاضية.',{exact:true}).waitFor();
    await bin.getByRole('button',{name:'إغلاق',exact:true}).click();
    assert.equal(await root.getByRole('button',{name:fixture[1].title,exact:true}).count(),1);
    await root.getByRole('button',{name:'إضافة عمود',exact:true}).click();
    const property=root.getByRole('dialog',{name:'إعدادات الأعمدة',exact:true});
    await property.getByText('خاصية جديدة',{exact:true}).waitFor();
    await property.getByLabel('اسم الخاصية',{exact:true}).fill('عدد المستفيدين');
    await property.getByRole('button',{name:'رقم',exact:true}).click();
    await property.getByLabel('لون العمود',{exact:true}).selectOption('sage');
    await property.getByLabel('تنسيق النص',{exact:true}).selectOption('bold');
    await property.getByRole('button',{name:'حفظ',exact:true}).click();
    await root.getByText('تم حفظ العمود على هذا الجهاز.',{exact:true}).waitFor();
    const cell=root.getByLabel('عدد المستفيدين · '+fixture[1].title,{exact:true});
    await openRowActions(fixture[1]);
    await cell.fill('١٢');await cell.press('Tab');
    await root.getByText('حُفظت قيمة العمود على هذا الجهاز.',{exact:true}).waitFor();
    await settleFixture();await page.reload();await page.locator('#appMain').waitFor({state:'visible'});
    await openRowActions(fixture[1]);await cell.waitFor();
    assert.equal(await cell.inputValue(),'12');
    assert.equal(await cell.locator('..').getAttribute('data-column-color'),'sage');
    assert.equal(await cell.locator('..').getAttribute('data-column-font'),'bold');
    if(mobile){
     await root.getByRole('button',{name:'إضافة عمود',exact:true}).click();
     await property.getByText('إدارة الأعمدة',{exact:true}).click();
     await property.getByRole('button',{name:'عدد المستفيدين',exact:true}).click();
    }else await root.getByRole('button',{name:'إعدادات عمود: عدد المستفيدين',exact:true}).click();
    await property.getByRole('button',{name:'إزالة الخاصية',exact:true}).click();
    await cell.waitFor({state:'hidden'});
    await root.getByRole('button',{name:'إضافة عمود',exact:true}).click();
    await property.getByText('إدارة الأعمدة',{exact:true}).click();
    await property.getByRole('button',{name:'عدد المستفيدين (تمت إزالته)',exact:true}).click();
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
    await page.locator('#workspace-worktable').getByRole('button',{name:'← الرئيسية',exact:true}).click();
    assert.equal(new URL(page.url()).pathname,'/');
    await page.locator('#docsOpenWorksTable').waitFor();assert.deepEqual(unexpectedErrors(),[]);
   }finally{await page.close();}
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
