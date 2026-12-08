import {openSections} from './work-hub-fixture-nav.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';

test('Copper dark branding keeps the mobile and tablet home, menu and theme preference usable',{timeout:55000},async()=>{
 const user={id:'usr_hulul_fixture',name:'حساب تجربة',loginIdentifier:'fixture@example.invalid'};
 const student={key:'brand-test-student',name:'طالب تجريبي للألوان',student_no:'01821',grade:'الأول المتوسط',classroom:'1'};
 const server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'https://docs.athat.app');
   if(url.pathname.startsWith('/api/')){
    const payload=url.pathname==='/api/auth/me'?{ok:true,user}:{ok:true,students:url.pathname==='/api/students'?[student]:[],records:[],rows:[],peers:[],index:[],categories:[],hasMore:false};
    res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify(payload));return;
   }
   const response=await worker.fetch(new Request(url),{});
   res.writeHead(response.status,Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
  }catch{res.writeHead(500).end()}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const origin='http://127.0.0.1:'+server.address().port;
  for(const width of [390,820,1366]){
   const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
   const page=await context.newPage();
   page.setDefaultTimeout(7500);
   const frameStyle=async frame=>{
    const style=await frame.evaluate(el=>{
     const shell=getComputedStyle(el),title=el.querySelector(':scope > h2'),heading=getComputedStyle(title);
     return {background:shell.backgroundColor,outline:shell.borderTopWidth,band:heading.backgroundColor,trim:heading.borderInlineStartWidth,text:heading.color,weight:Number(heading.fontWeight)};
    });
    assert.equal(style.outline,'1px');
    assert.equal(style.trim,'4px');
    assert.ok(style.weight>=750);
    return {background:style.background,band:style.band,text:style.text};
   };
   const copperFrame={background:'rgb(29, 21, 16)',band:'rgb(53, 37, 25)',text:'rgb(255, 241, 223)'};
   const errors=[];page.on('pageerror',err=>errors.push(err.message));
   await page.addInitScript(id=>{localStorage.setItem('athat-docs-local-write-consent-v1-'+id,'yes');if(!localStorage.getItem('athat-docs-ui-theme-v4'))localStorage.setItem('athat-docs-ui-theme-v4','terracotta')},user.id);
   await page.goto(origin);
   await page.locator('#appMain').waitFor({state:'visible'});await openSections(page);
   const logo=page.locator('#docsFixedHome img'), menu=page.locator('#docsFixedMenu'),content=menu.locator('.docs-account-menu-content');
   await logo.waitFor();
   await page.waitForFunction(()=>document.querySelector('#docsFixedHome img')?.naturalWidth===1254);
   assert.match(await logo.getAttribute('src'),/^\/brand-copper\.png\?v=27$/);
   assert.equal(await logo.evaluate(el=>getComputedStyle(el).objectFit),'contain');
   const box=await logo.boundingBox();assert.ok(box.width>=64&&Math.abs(box.width-box.height)<=1);
   const mark=await logo.evaluate(el=>{
    const css=getComputedStyle(el.parentElement),canvas=document.createElement('canvas');
    canvas.width=canvas.height=8;
    const ctx=canvas.getContext('2d');ctx.drawImage(el,0,0,8,8);
    return {fill:css.backgroundColor,border:css.borderTopWidth,filter:getComputedStyle(el).filter,alpha:ctx.getImageData(0,0,1,1).data[3]};
   });
   assert.deepEqual({fill:mark.fill,border:mark.border},{fill:'rgba(0, 0, 0, 0)',border:'0px'});
   assert.ok(mark.alpha<=3,"source logo corner is at least 98 percent transparent");
   assert.match(mark.filter,/brightness\(1\.45\)/);
   const styles=await page.evaluate(()=>{
    const css=sel=>getComputedStyle(document.querySelector(sel));
    return {
     bg:css('#workspace-home').backgroundColor,card:css('#docsCompactHomeGrid button[data-home-group]').backgroundColor,
     primary:css('#newBtn').backgroundColor,overflow:document.documentElement.scrollWidth>innerWidth
    };
   });
   assert.deepEqual(styles,{bg:'rgb(18, 14, 10)',card:'rgb(37, 27, 19)',primary:'rgb(207, 138, 64)',overflow:false},'viewport '+width);
   const homeFrame=page.getByRole('region',{name:'الأقسام الرئيسية',exact:true});
   assert.equal(await homeFrame.locator('button[data-home-group]').count(),6);
   assert.deepEqual(await frameStyle(homeFrame),copperFrame);
   assert.deepEqual(await frameStyle(page.getByRole('region',{name:'إجراءات سريعة',exact:true})),copperFrame);
   if(process.env.DOCS_BRAND_SCREENSHOTS)await page.screenshot({path:process.env.DOCS_BRAND_SCREENSHOTS+'/home-'+width+'.png'});
   await menu.locator('summary').first().click();
   await content.waitFor();
   assert.equal(await content.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(37, 27, 19)');
   const bounds=await content.boundingBox();
   assert.ok(bounds.x>=0&&bounds.x+bounds.width<=width+1,'menu fits viewport '+width);
   const logout=content.getByRole('button',{name:'تسجيل خروج',exact:true});
   const actionTone=el=>{const c=getComputedStyle(el);return [c.backgroundColor,c.color,c.borderTopColor]};
   // Account actions are neutral; only actual emergency actions keep the alert palette.
   const neutral=['rgb(23, 18, 14)','rgb(245, 238, 229)','rgb(113, 81, 53)'];
   assert.deepEqual(await logout.evaluate(actionTone),neutral);
   assert.deepEqual(await content.locator('#docsInstallApp').evaluate(actionTone),neutral);
   await logout.hover();
   assert.deepEqual(await logout.evaluate(actionTone),['rgb(53, 39, 26)','rgb(245, 238, 229)','rgb(207, 138, 64)']);
   await page.mouse.move(1,1);
   if(process.env.DOCS_BRAND_SCREENSHOTS)await page.screenshot({path:process.env.DOCS_BRAND_SCREENSHOTS+'/menu-'+width+'.png'});
   await content.locator('#docsThemeButton').click();
   await content.locator('[data-theme-choice=mono]').click();
   assert.equal(await page.locator('body').getAttribute('data-docs-theme'),'mono');
   assert.deepEqual(await frameStyle(homeFrame),{background:'rgb(247, 247, 247)',band:'rgb(232, 232, 232)',text:'rgb(36, 36, 36)'});
   // Open the saved choice in the same browser context without canceling background account reads.
   const reopened=await page.context().newPage();
   await reopened.goto(origin);await openSections(reopened);
   await reopened.locator('body[data-docs-theme=mono]').waitFor();
   await reopened.close();
   await page.bringToFront();
   if(!(await menu.evaluate(el=>el.open)))await menu.locator('summary').first().click();
   await content.locator('#docsThemeButton').click();
   await content.locator('[data-theme-choice=terracotta]').click();
   await page.locator('body[data-docs-theme=terracotta]').waitFor();
   await menu.locator('summary').first().click();
   await openSections(page);await page.locator('#docsCompactHomeGrid button[data-home-group=student-affairs]').click();
   await page.locator('#workspace-section').waitFor({state:'visible'});
   assert.equal(await page.locator('#workspace-section .docs-section-hero').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(37, 27, 19)');
   const primaryGroup=page.getByRole('region',{name:'أقسام شؤون الطلاب',exact:true});
   assert.deepEqual(await frameStyle(primaryGroup),copperFrame);
   const search=page.locator('.docs-section-search');
   await search.fill('لا عنوان مطابق إطلاقاً');
   assert.equal(await primaryGroup.locator('.docs-section-card:visible').count(),0);
   await primaryGroup.getByText('لا توجد نتائج مطابقة.').waitFor();
   await search.fill('');
   await primaryGroup.locator('[data-subsection=behavior]').getByText('السلوك والمواظبة',{exact:true}).waitFor();
   await primaryGroup.locator('[data-subsection=students]').click();
   await page.getByRole('heading',{name:'فتح الأداة',exact:true}).waitFor();
   const groups=page.locator('#workspace-section .docs-section-group:visible');
   assert.ok(await groups.count()>=2);
   for(const group of await groups.all())assert.deepEqual(await frameStyle(group),copperFrame);
   if(process.env.DOCS_BRAND_SCREENSHOTS)await page.screenshot({path:process.env.DOCS_BRAND_SCREENSHOTS+'/section-'+width+'.png'});
   await page.locator('#workspace-section .docs-section-crumb').getByRole('button',{name:'الرئيسية',exact:true}).click();
   const manage=page.locator('#docsCompactHomeGrid button[data-home-group=management]');
   await manage.click();await page.locator('[data-readiness-schedule]').click();
   const workday=page.locator('#docsWorkdayBoard');
   const home=workday.getByRole('button',{name:'الرئيسية',exact:true});
   await home.waitFor({state:'visible'});
   await workday.locator('#docsWorkdayResultsTitle').waitFor();
   assert.deepEqual(await frameStyle(workday.getByRole('region',{name:'البحث وتصفية الأعمال',exact:true})),copperFrame);
   assert.deepEqual(await frameStyle(workday.locator('[data-workday-list]')),copperFrame);
   const classes=await workday.evaluate(el=>{
    const css=s=>getComputedStyle(el.querySelector(s));
    return {
     home:css('[data-workday-home]').backgroundColor,
     filter:css('[data-workday-filter]:not([aria-pressed=true])').color,
     inactive:css('[data-workday-filter]:not([aria-pressed=true])').backgroundColor,
     selected:css('[data-workday-filter][aria-pressed=true]').backgroundColor,
     plans:css('[data-subsection=plans]').color,number:css('[data-workday-filter]>strong').whiteSpace
    };
   });
   assert.deepEqual(classes,{home:'rgb(53, 39, 26)',filter:'rgb(245, 238, 229)',inactive:'rgb(37, 27, 19)',selected:'rgb(53, 39, 26)',plans:'rgb(245, 238, 229)',number:'nowrap'},'workday controls at '+width);
   if(process.env.DOCS_BRAND_SCREENSHOTS)await page.screenshot({path:process.env.DOCS_BRAND_SCREENSHOTS+'/workday-'+width+'.png'});
   await home.click();
   await manage.waitFor();
   assert.equal(await manage.evaluate(el=>el===document.activeElement),true);
   assert.equal(await workday.isVisible(),false);
   const newQuick=page.locator('#docsProfessionalQuick [data-quick=new]');
   const emergency=page.locator('#docsProfessionalQuick [data-quick=emergency]');
   assert.equal(await newQuick.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(53, 39, 26)');
   assert.equal(await emergency.evaluate(el=>getComputedStyle(el).color),'rgb(255, 211, 211)');
   const health=page.locator('#docsLiveIndicators');
   await health.waitFor({state:'visible'});
   assert.deepEqual(await health.locator('[aria-hidden=true]:not(i)').allTextContents(),['الحفظ','المزامنة']);
   assert.ok(await health.locator('.docs-live-indicator').first().evaluate(el=>getComputedStyle(el).color==='rgb(245, 238, 229)'));
   await openSections(page);await page.locator('#docsCompactHomeGrid button[data-home-group=configuration]').click();
   await page.locator('#workspace-section [data-subsection=storage]').click();
   const settings=page.locator('#docsSettingsHub');
   await settings.waitFor({state:'visible'});
   const settingsPanel=settings.locator('.ds-nav').first();
   assert.equal(await settingsPanel.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(37, 27, 19)');
   if(process.env.DOCS_BRAND_SCREENSHOTS)await page.screenshot({path:process.env.DOCS_BRAND_SCREENSHOTS+'/settings-'+width+'.png'});
   await openSections(page);
   await openSections(page);await page.locator('#docsCompactHomeGrid [data-home-group=student-affairs]').click();
   await page.locator('#workspace-section [data-subsection=students]').click();
   await page.locator('#workspace-section [data-section-action=main]').click();
   await page.locator('#studentRoster button').filter({hasText:student.name}).click();
   const profile=page.locator('#student360Detail');
   await profile.waitFor();
   const profileStyle=await profile.evaluate(root=>{
    const skin=el=>{const css=getComputedStyle(el);return [css.backgroundColor,css.color,css.backgroundImage]};
    const action=root.querySelector('[data-professional-action=absence]')||root.querySelector('[data-professional-action]:not([data-professional-action=emergency])');
    const upload=document.querySelector('#studentImportFile')||document.querySelector('#students360Page input[type=file]');
    const fileButton=getComputedStyle(upload,'::file-selector-button');
    return {surface:skin(root)[0],gradient:skin(root)[2],title:skin(root.querySelector('#student360Title'))[1],action:skin(action).slice(0,2),emergency:skin(root.querySelector('[data-professional-action=emergency]')).slice(0,2),file:[fileButton.backgroundColor,fileButton.color]};
   });
   assert.deepEqual(profileStyle,{surface:'rgb(37, 27, 19)',gradient:'none',title:'rgb(245, 238, 229)',action:['rgb(60, 44, 29)','rgb(245, 238, 229)'],emergency:['rgb(54, 28, 33)','rgb(255, 211, 211)'],file:['rgb(60, 44, 29)','rgb(245, 238, 229)']},'student profile at '+width);
   const vault=profile.getByRole('button',{name:'فتح التشفير',exact:true});
   assert.equal(await vault.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(60, 44, 29)');
   if(process.env.DOCS_BRAND_SCREENSHOTS)await page.screenshot({path:process.env.DOCS_BRAND_SCREENSHOTS+'/profile-'+width+'.png'});
   for(const tab of await profile.locator('#studentProfileTabs [data-s360page]').all()){
    await tab.click();
    assert.equal(await tab.getAttribute('aria-current'),'page');
    assert.equal(await profile.evaluate(el=>getComputedStyle(el).backgroundImage),'none');
   }
   if(width<=820){
    await openSections(page);
    await page.locator('#docsEditorialHome [data-editorial="forms"]').click();
    await page.locator('#templates button').first().click();
    const status=page.locator('#docsEditorSaveStatus');
    await status.waitFor({state:'visible'});
    assert.equal(await status.getAttribute('role'),'status');
    for(const state of ['draft','saved','pending','saving','error']){
     if(state==='saved'){
      await page.locator('#docTitle').fill('اختبار تباين حالة الحفظ');
      const saveStep=page.locator('#editor [data-jump="saveDoc"]');
      if(await saveStep.isVisible())await saveStep.click();
      await page.locator('#saveDoc').click();
      await page.locator('#docsEditorSaveStatus[data-state=saved]').waitFor();
      assert.match(await status.innerText(),/محفوظ على هذا الجهاز/);
     }else if(state!=='draft'){
      // Check the computed colors for transient and failure states without manipulating storage.
      await status.evaluate((el,state)=>el.dataset.state=state,state);
     }
     assert.equal(await status.getAttribute('data-state'),state);
     const measured=await status.evaluate(el=>{
      const css=getComputedStyle(el);
      const luminance=value=>value.match(/\d+/g).slice(0,3).map(ch=>Number(ch)/255)
       .map(ch=>ch<=0.04045?ch/12.92:((ch+0.055)/1.055)**2.4)
       .reduce((sum,ch,i)=>sum+ch*[0.2126,0.7152,0.0722][i],0);
      const tones=[luminance(css.color),luminance(css.backgroundColor)].sort((a,b)=>b-a);
      return {color:css.color,contrast:(tones[0]+0.05)/(tones[1]+0.05)};
     });
     assert.ok(measured.contrast>=4.5,state+' at '+width+'px: '+measured.contrast);
     if(state==='saved')assert.equal(measured.color,'rgb(255, 229, 198)');
     if(state==='error')assert.equal(measured.color,'rgb(255, 211, 211)');
     if(state==='saved'&&process.env.DOCS_BRAND_SCREENSHOTS)await status.screenshot({path:process.env.DOCS_BRAND_SCREENSHOTS+'/save-'+width+'.png'});
    }
   }
   await page.emulateMedia({media:'print'});
   assert.equal(await page.locator('html').evaluate(el=>getComputedStyle(el).getPropertyValue('--hulul-bg').trim()),'','dark palette must not affect print');
   assert.equal(await page.locator('#appMain').evaluate(el=>getComputedStyle(el).getPropertyValue('--docs-frame-bg').trim()),'','section frames must not affect print');
   assert.deepEqual(errors,[]);
   await context.close();
  }
 }finally{await browser?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
});
