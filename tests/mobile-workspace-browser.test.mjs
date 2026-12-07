import {openSections} from './work-hub-fixture-nav.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
import worker from '../worker.js';

test('mobile workspace preserves routes, recent originals, account isolation and error visibility',{timeout:65000},async()=>{
 let account='usr_mobile_fixture_a';
 const server=createServer(async(req,res)=>{
  if(req.url.startsWith('/api/')){
   if(req.url==='/api/auth/logout')account='usr_mobile_fixture_b';
   const payload=/^\/api\/auth\/(me|login)$/.test(req.url)?{ok:true,user:{id:account,name:'حساب تجريبي',loginIdentifier:'fixture@example.invalid'}}:{ok:true,peers:[],messages:[],students:[],records:[],index:[],categories:[],insights:{},rows:[],hasMore:false};
   res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify(payload));return;
  }
  const r=await worker.fetch(new Request('https://docs.athat.app'+req.url),{});res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'load'});await page.locator('#appMain').waitFor({state:'visible'});
  await page.setViewportSize({width:960,height:1200});
  await openSections(page);await page.locator('#docsEditorialHome').waitFor({state:'visible'});
  assert.equal(await page.locator('#docsOrangeHomeGrid').isVisible(),false);
  assert.equal(await page.locator('#docsEditorialHome #docsCompactHomeGrid').isVisible(),true);
  assert.equal(await page.locator('#docsOrangeSearch').isVisible(),true);
  assert.equal(await page.locator('#docsFixedMenu nav button[data-primary-group]').count(),6);
  assert.equal(await page.locator('#docsFixedHome').isVisible(),true);
  assert.equal(await page.locator('header.top > details:visible').count(),1,'one visible header menu');
  assert.equal(await page.locator('header.top > button#docsFixedHome').count(),0,'no redundant home button');
  assert.equal(await page.locator('#docsFixedHome img').count(),1,'logo returns home');
  await page.locator('#docsFixedMenu>summary').click();
  assert.equal(await page.locator('#docsFixedMenu [data-menu-home]').isVisible(),true);
  assert.equal(await page.locator('#docsFixedMenu #logoutDocs').isVisible(),true);
  await page.keyboard.press('Escape');assert.equal(await page.locator('#docsFixedMenu').evaluate(el=>el.open),false);
  await openSections(page);
  assert.equal(await page.locator('#docsEditorialHome [data-editorial="forms"]').isVisible(),true);
  assert.equal(await page.locator('#workspaceNav').isVisible(),false);
  assert.equal(await page.locator('#workspace-home .hero').isVisible(),false);
  assert.equal(await page.locator('#docsEditorialHome h1').textContent(),'مستندات الذات');
  assert.equal(await page.locator('#docsEditorialHome h1').evaluate(el=>getComputedStyle(el).color),'rgb(50, 37, 29)');
  assert.match(await page.locator('header.top .logo img').getAttribute('src'),/brand-copper\.png\?v=27/);
  for(const width of [320,390,768,960,1280]){
   await page.setViewportSize({width,height:1000});
   const brand=await page.locator('header.top .logo').evaluate(el=>{
    const image=el.querySelector('img'),box=el.getBoundingClientRect(),img=image.getBoundingClientRect(),css=getComputedStyle(image);
    return {width:box.width,height:box.height,imgWidth:img.width,imgHeight:img.height,inside:img.left>=box.left-1&&img.right<=box.right+1&&img.top>=box.top-1&&img.bottom<=box.bottom+1,fit:css.objectFit,loaded:image.complete&&image.naturalWidth>0,square:image.naturalWidth===image.naturalHeight,overflow:document.documentElement.scrollWidth>innerWidth+1};
   });
   assert.ok(brand.width>=100,'logo is legible at '+width);
   if(width<=760){
    const chrome=await page.locator('#docsCompactHomeGrid button[data-home-group]').first().evaluate(el=>{
     const css=getComputedStyle(el),r=el.getBoundingClientRect();return {height:r.height,padding:parseFloat(css.paddingBlockStart),label:parseFloat(getComputedStyle(el.querySelector('strong')).fontSize)};
    });
    assert.ok(chrome.height>=44&&chrome.height<=108&&chrome.padding<=8&&chrome.label>=13, JSON.stringify({width,chrome}));
    assert.ok(brand.width<=102,'compact logo fits app chrome at '+width);
   }

   assert.ok(await page.locator('header.top .logo').evaluate(el=>Math.abs((el.getBoundingClientRect().left+el.getBoundingClientRect().right)/2-innerWidth/2)<=2),'logo centered at '+width);
   assert.ok(await page.locator('#appMain').evaluate(el=>Math.abs((el.getBoundingClientRect().left+el.getBoundingClientRect().right)/2-innerWidth/2)<=2),'workspace centered at '+width);
   assert.ok(Math.abs(brand.width-brand.height)<=1,'logo container remains square at '+width);
   assert.ok(Math.abs(brand.imgWidth-brand.imgHeight)<=1,'image remains square at '+width);
   assert.ok(brand.inside&&brand.loaded&&brand.square&&!brand.overflow,'full logo must fit viewport at '+width);
   assert.equal(brand.fit,'contain');assert.equal(await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(251, 246, 238)');assert.equal(await page.locator('#workspace-home').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(251, 246, 238)');assert.equal(await page.locator('#docsEditorialHome').isVisible(),true);assert.equal(await page.locator('#docsOrangeHomeGrid').isVisible(),false);
  }
  await page.setViewportSize({width:390,height:844});
  assert.deepEqual(await page.locator('#docsCompactHomeGrid button').evaluateAll(nodes=>nodes.map(n=>n.dataset.homeGroup)),['management','student-affairs','communication','documentation','education','configuration']);assert.deepEqual(await page.locator('#workspaceNav button[data-workspace]').evaluateAll(nodes=>nodes.map(n=>n.dataset.workspace)),['home','students','more']);assert.equal(await page.locator('#docsEditorialHome #docsMobileRecent').count(),0);assert.equal(await page.locator('#docsEditorialSummary').isVisible(),false);await page.locator('#docsCompactHomeGrid [data-home-group="configuration"]').scrollIntoViewIfNeeded();assert.ok(await page.locator('#docsCompactHomeGrid [data-home-group="configuration"]').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight+2),'all category controls remain reachable by scrolling');
  await openSections(page);await page.locator('#docsCompactHomeGrid [data-home-group="management"]').click();
  await page.getByRole('heading',{name:'جاهزية الأعمال',exact:true}).waitFor();
  await page.locator('[data-readiness-schedule]').click();
  await page.locator('#docsWorkdayBoard').waitFor({state:'visible'});
  assert.equal(await page.locator('#docsWorkdayBoard [data-workday-filter]').count(),5);
  assert.equal(await page.locator('#workspace-section [data-subsection="work"]').count(),0,'management must not require a second navigation layer');
  for(const id of ['students','plans','behavior','cases','achievement','committees','records','reports','portfolio','tools','settings']){
   await openSections(page);await page.locator('#docsCompactHomeGrid [data-home-group="'+{"work":"management","plans":"management","students":"student-affairs","behavior":"student-affairs","cases":"student-affairs","achievement":"student-affairs","committees":"communication","records":"documentation","reports":"documentation","portfolio":"documentation","tools":"education","settings":"configuration"}[id]+'"]').click();if(id==='plans')await page.locator('[data-readiness-schedule]').click();await page.locator('#workspace-section [data-subsection="'+id+'"]').click();
   await page.locator('#workspace-section').waitFor({state:'visible'});
   assert.equal(await page.locator('#workspace-section').getAttribute('data-section'),id);
   assert.equal(await page.locator('#workspace-section [data-section-action="main"]').isVisible(),true);
   await page.locator('#workspace-section input[type="search"]').fill('no-match-123456');assert.equal(await page.locator('#workspace-section [data-section-action="main"]').isVisible(),false);
   await page.locator('#workspace-section input[type="search"]').clear();assert.equal(await page.locator('#workspace-section [data-section-action="main"]').isVisible(),true);
   assert.equal(await page.locator('#workspace-home').isVisible(),false);
  }
  await openSections(page);await page.locator('#docsCompactHomeGrid [data-home-group="'+{"work":"management","plans":"management","students":"student-affairs","behavior":"student-affairs","cases":"student-affairs","achievement":"student-affairs","committees":"communication","records":"documentation","reports":"documentation","portfolio":"documentation","tools":"education","settings":"configuration"}["achievement"]+'"]').click();await page.locator('#workspace-section [data-subsection="'+"achievement"+'"]').click();await page.locator('#workspace-section [data-section-action="main"]').click();await page.locator('#workspace-category').waitFor({state:'visible'});assert.equal(await page.locator('#workspace-category [data-category-title]').textContent(),'التحصيل الدراسي');await openSections(page);await page.locator('#docsCompactHomeGrid [data-home-group="'+{"work":"management","plans":"management","students":"student-affairs","behavior":"student-affairs","cases":"student-affairs","achievement":"student-affairs","committees":"communication","records":"documentation","reports":"documentation","portfolio":"documentation","tools":"education","settings":"configuration"}["reports"]+'"]').click();await page.locator('#workspace-section [data-subsection="'+"reports"+'"]').click();await page.locator('#workspace-section [data-section-action="main"]').click();await page.locator('#workspace-category').waitFor({state:'visible'});assert.equal(await page.locator('#workspace-category [data-category-title]').textContent(),'التقارير والتحليلات');await page.locator('#docsFixedMenu summary').click();await page.locator('#docsFixedMenu nav [data-primary-group="'+{"work":"management","plans":"management","students":"student-affairs","behavior":"student-affairs","cases":"student-affairs","achievement":"student-affairs","committees":"communication","records":"documentation","reports":"documentation","portfolio":"documentation","tools":"education","settings":"configuration"}['tools']+'"]').click();await page.locator('#workspace-section [data-subsection="'+'tools'+'"]').click();await page.locator('#workspace-section [data-section-action="main"]').click();await page.locator('#workspace-more .docs-centered-links button').filter({hasText:'القياس والتقويم'}).click();await page.locator('#workspace-measure').waitFor({state:'visible'});assert.equal(await page.locator('#workspace-measure #docsMeasureCenter').isVisible(),true,'measurement center must be inside the independent workspace');assert.equal(await page.locator('#workspace-measure #docsSurveyAdmin').isVisible(),true,'survey center must be inside the independent workspace');assert.equal(await page.locator('#docsMeasureCenter').count(),1);
  await page.locator('#docsFixedMenu summary').click();await page.locator('#docsFixedMenu nav [data-primary-group="'+{"work":"management","plans":"management","students":"student-affairs","behavior":"student-affairs","cases":"student-affairs","achievement":"student-affairs","committees":"communication","records":"documentation","reports":"documentation","portfolio":"documentation","tools":"education","settings":"configuration"}['tools']+'"]').click();await page.locator('#workspace-section [data-subsection="'+'tools'+'"]').click();await page.locator('#workspace-section [data-section-action="main"]').click();await page.locator('#workspace-more .docs-centered-links button').filter({hasText:'المتابعة اليومية'}).click();assert.equal(await page.locator('#workspace-followup #docsFollowupCenter').isVisible(),true);
  await page.locator('#docsFixedMenu summary').click();await page.locator('#docsFixedMenu nav [data-primary-group="'+{"work":"management","plans":"management","students":"student-affairs","behavior":"student-affairs","cases":"student-affairs","achievement":"student-affairs","committees":"communication","records":"documentation","reports":"documentation","portfolio":"documentation","tools":"education","settings":"configuration"}['tools']+'"]').click();await page.locator('#workspace-section [data-subsection="'+'tools'+'"]').click();await page.locator('#workspace-section [data-section-action="main"]').click();assert.equal(await page.locator('#workspace-more .docs-centered-links').isVisible(),true);
  await page.locator('#workspace-more .docs-centered-links button').filter({hasText:'الرسائل والتواصل'}).click();assert.equal(await page.locator('#workspace-messages').isVisible(),true);
  await openSections(page);await page.locator('#docsEditorialHome [data-editorial="forms"]').click();
  await page.locator('#workspace-forms').waitFor({state:'visible'});
  assert.equal(await page.locator('#docsUnifiedTemplate').isVisible(),true);
   const domain=page.locator('#docsTemplateDomain'),picker=page.locator('#docsUnifiedTemplate');assert.equal(await domain.isVisible(),true);const allOptions=await picker.locator('option').count();await domain.selectOption('behavior');assert.ok(await picker.locator('option').count()>1);assert.ok(await picker.locator('option').count()<allOptions);assert.ok((await picker.locator('option').allTextContents()).some(x=>x.includes('خطة تعديل السلوك')));assert.ok(!(await picker.locator('option').allTextContents()).some(x=>x.includes('الحالات الاجتماعية')));await domain.selectOption('');assert.equal(await picker.locator('option').count(),allOptions);
  await openSections(page);

  await page.evaluate(async()=>{
   const db=await new Promise((r,j)=>{const q=indexedDB.open('athat-docs-unified-v2-usr_mobile_fixture_a');q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});
   await new Promise((r,j)=>{const tx=db.transaction('documents','readwrite');tx.objectStore('documents').put({id:'mobile-recent-original',title:'مسودة حديثة للحساب الأول',kind:'محضر اجتماع',body:'محتوى تجريبي',fields:{},photos:[],signers:[],status:'مسودة',created:'2026-11-25T09:00:00Z',updated:'2026-11-26T09:00:00Z'});tx.oncomplete=r;tx.onerror=()=>j(tx.error)});db.close();
  });
  await page.reload({waitUntil:'load'});
  await openSections(page);await page.locator('#docsCompactHomeGrid [data-home-group="'+{"work":"management","plans":"management","students":"student-affairs","behavior":"student-affairs","cases":"student-affairs","achievement":"student-affairs","committees":"communication","records":"documentation","reports":"documentation","portfolio":"documentation","tools":"education","settings":"configuration"}["records"]+'"]').click();await page.locator('#workspace-section [data-subsection="'+"records"+'"]').click();await page.locator('#workspace-section [data-section-action="main"]').click();const recent=page.locator('#workspace-documents #docsMobileRecentList button');await recent.waitFor({state:'visible'});
  assert.match(await recent.innerText(),/مسودة حديثة للحساب الأول/);assert.equal(await page.locator('#docsEditorialSummary [data-home-count="all"] strong').textContent(),'1');
  await recent.click();await page.locator('#docsWorkArticle').waitFor({state:'visible'});assert.equal(await page.locator('#docsWorkArticleTitle').textContent(),'مسودة حديثة للحساب الأول');assert.equal(await page.locator('#editor').isVisible(),false);assert.equal(await page.locator('#docsWorkArticle [data-share]').isEnabled(),true);assert.equal(await page.locator('#docsWorkArticle [data-print]').isEnabled(),true);await page.locator('#docsWorkArticle [data-edit]').click();await page.locator('#editor.visible').waitFor();assert.equal(await page.locator('#docTitle').inputValue(),'مسودة حديثة للحساب الأول');await page.locator('#docsAiEntry').click();assert.equal(await page.locator('#aiResearch').isVisible(),true);assert.equal(await page.locator('#athatAi').count(),1);assert.equal(await page.locator('#docTitle').inputValue(),'مسودة حديثة للحساب الأول');await page.locator('#closeEditor').click();await page.locator('#docsWorkArticle [data-close]').click();
  await openSections(page);
  await page.locator('#docsFixedMenu summary').click();await page.locator('#docsFixedMenu nav [data-primary-group="'+{"work":"management","plans":"management","students":"student-affairs","behavior":"student-affairs","cases":"student-affairs","achievement":"student-affairs","committees":"communication","records":"documentation","reports":"documentation","portfolio":"documentation","tools":"education","settings":"configuration"}['tools']+'"]').click();await page.locator('#workspace-section [data-subsection="'+'tools'+'"]').click();await page.locator('#workspace-section [data-section-action="main"]').click();await page.locator('#workspace-more .docs-centered-links button').filter({hasText:'النسخ الاحتياطية'}).click();await page.locator('#workspace-settings #dsPanelStorage').waitFor({state:'visible'});assert.equal(await page.locator('#dsPanelStorage #docsStorageBackup').isVisible(),true);assert.equal(await page.locator('#docsStorageBackup').count(),1);
  await openSections(page);await page.locator('[data-editorial="works"]').click();await page.locator('#docsMobileViews>summary').click();await page.locator('#docsViewSelector [data-view="programs"]').click();assert.equal(await page.locator('#docsProgramBundle').isVisible(),true);
  assert.equal(await page.locator('#workspace-forms').isVisible(),true);await page.locator('[data-forms="works"]').click();await page.locator('#docsMobileArchiveFilter').selectOption('archive');assert.equal(await page.locator('[data-tab="archive"]').getAttribute('class'),'active');
  await page.setViewportSize({width:1280,height:900});await page.locator('#docsViewSelector > [data-view="programs"]').waitFor({state:'visible',timeout:5000});await page.locator('[data-tab="archive"]').waitFor({state:'visible',timeout:5000});assert.equal(await page.locator('#docsViewSelector [data-view="programs"]').isVisible(),true);assert.equal(await page.locator('[data-tab="archive"]').isVisible(),true);
  await page.locator('#docsFixedMenu>summary').click();await page.locator('#workspaceSettingsLink').click();await page.locator('#workspace-settings').waitFor({state:'visible'});
  await page.setViewportSize({width:320,height:760});await openSections(page);assert.equal(await page.locator('#docsMobileRecentList button').count(),1);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  const indicators=page.locator('#docsLiveIndicators'),local=indicators.locator('#docsLocalIndicator'),peer=indicators.locator('#docsPeerIndicator');
  await indicators.waitFor({state:'visible'});
  assert.deepEqual(await indicators.locator('span[aria-hidden=true]').allTextContents(),['الحفظ','المزامنة']);
  assert.equal(await indicators.evaluate(el=>getComputedStyle(el).flexWrap),'nowrap');
  for(const width of [320,820,1280]){
   await page.setViewportSize({width,height:900});
   assert.ok(Math.abs((await local.boundingBox()).y-(await peer.boundingBox()).y)<1);
  }
  await page.evaluate(()=>{
   window.dispatchEvent(new CustomEvent('docs:peer-status',{detail:{state:'neutral',message:'بانتظار جهاز آخر'}}));
   window.dispatchEvent(new CustomEvent('docs:local-status',{detail:{state:'red',message:'تعذر حفظ المستند'}}));
  });
  assert.equal(await peer.getAttribute('data-state'),'yellow');
  assert.equal(await local.getAttribute('data-state'),'red');
  const dotColor=node=>node.locator('i').evaluate(el=>getComputedStyle(el).backgroundColor);
  assert.equal(await dotColor(local),'rgb(211, 63, 54)');
  assert.equal(await dotColor(peer),'rgb(226, 168, 34)');
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('docs:peer-status',{detail:{state:'green',message:'تمت المزامنة'}})));
  assert.equal(await dotColor(peer),'rgb(22, 156, 80)');
  assert.match(await local.locator('.docs-live-detail').textContent(),/تعذر حفظ المستند/);
  assert.equal(await page.locator('#docsMobileHealth').count(),0);
  await page.setViewportSize({width:390,height:844});
  await page.clock.setFixedTime(new Date('2026-12-12T21:00:04Z'));
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  const reminder=page.locator('#docsDailyReminderNotice');await reminder.waitFor({state:'visible'});
  assert.equal(await reminder.evaluate(el=>getComputedStyle(el).position),'static');
  const h=await indicators.boundingBox(),r=await reminder.boundingBox(),m=await page.locator('#appMain').boundingBox();
  assert.ok(r.y>=h.y+h.height-1&&r.y+r.height<=m.y+1);
  await reminder.getByRole('button',{name:'لا، ليس الآن'}).click();
  await reminder.waitFor({state:'detached'});
  await page.locator('#docsFixedMenu>summary').click();await page.locator('#logoutDocs').click();await page.locator('#authGate').waitFor({state:'visible'});assert.equal(await page.locator('#docsMobileRecentList button').count(),0);
  await page.locator('#emailInput').fill('fixture@example.invalid');await page.locator('#passwordInput').fill('FixturePassword123');await page.locator('#submitAuth').click();await page.locator('#appMain').waitFor({state:'visible'});assert.equal(await page.locator('#docsMobileRecentList button').count(),0);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await new Promise(r=>server.close(r))}
});
