import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';

test('Hulul-inspired dark branding keeps the mobile and tablet home, menu and theme preference usable',{timeout:55000},async()=>{
 const user={id:'usr_hulul_fixture',name:'حساب تجربة',loginIdentifier:'fixture@example.invalid'};
 const server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'https://docs.athat.app');
   if(url.pathname.startsWith('/api/')){
    const payload=url.pathname==='/api/auth/me'?{ok:true,user}:{ok:true,students:[],records:[],rows:[],peers:[],index:[],categories:[],hasMore:false};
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
   const errors=[];page.on('pageerror',err=>errors.push(err.message));
   await page.goto(origin);
   await page.locator('#appMain').waitFor({state:'visible'});
   const logo=page.locator('#docsFixedHome img'), menu=page.locator('#docsFixedMenu'),content=menu.locator('.docs-account-menu-content');
   await logo.waitFor();
   await page.waitForFunction(()=>document.querySelector('#docsFixedHome img')?.naturalWidth===1254);
   assert.match(await logo.getAttribute('src'),/^\/brand-hulul\.png\?v=26$/);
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
   assert.deepEqual(styles,{bg:'rgb(5, 13, 15)',card:'rgb(16, 35, 38)',primary:'rgb(34, 197, 209)',overflow:false},'viewport '+width);
   if(process.env.DOCS_BRAND_SCREENSHOTS)await page.screenshot({path:process.env.DOCS_BRAND_SCREENSHOTS+'/home-'+width+'.png'});
   await menu.locator('summary').first().click();
   await content.waitFor();
   assert.equal(await content.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(16, 35, 38)');
   const bounds=await content.boundingBox();
   assert.ok(bounds.x>=0&&bounds.x+bounds.width<=width+1,'menu fits viewport '+width);
   if(process.env.DOCS_BRAND_SCREENSHOTS)await page.screenshot({path:process.env.DOCS_BRAND_SCREENSHOTS+'/menu-'+width+'.png'});
   await content.locator('#docsThemeButton').click();
   await content.locator('[data-theme-choice=mono]').click();
   assert.equal(await page.locator('body').getAttribute('data-docs-theme'),'mono');
   // Open the saved choice in the same browser context without canceling background account reads.
   const reopened=await page.context().newPage();
   await reopened.goto(origin);
   await reopened.locator('body[data-docs-theme=mono]').waitFor();
   await reopened.close();
   await page.bringToFront();
   if(!(await menu.evaluate(el=>el.open)))await menu.locator('summary').first().click();
   await content.locator('#docsThemeButton').click();
   await content.locator('[data-theme-choice=terracotta]').click();
   await page.locator('body[data-docs-theme=terracotta]').waitFor();
   await menu.locator('summary').first().click();
   await page.locator('#docsCompactHomeGrid button[data-home-group=student-affairs]').click();
   await page.locator('#workspace-section').waitFor({state:'visible'});
   assert.equal(await page.locator('#workspace-section .docs-section-hero').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(16, 35, 38)');
   await page.locator('#workspace-section .docs-section-crumb').getByRole('button',{name:'الرئيسية',exact:true}).click();
   const manage=page.locator('#docsCompactHomeGrid button[data-home-group=management]');
   await manage.click();
   const workday=page.locator('#docsWorkdayBoard');
   const home=workday.getByRole('button',{name:'الرئيسية',exact:true});
   await home.waitFor({state:'visible'});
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
   assert.deepEqual(classes,{home:'rgb(21, 48, 52)',filter:'rgb(242, 247, 246)',inactive:'rgb(16, 35, 38)',selected:'rgb(21, 48, 52)',plans:'rgb(242, 247, 246)',number:'nowrap'},'workday controls at '+width);
   if(process.env.DOCS_BRAND_SCREENSHOTS)await page.screenshot({path:process.env.DOCS_BRAND_SCREENSHOTS+'/workday-'+width+'.png'});
   await home.click();
   await manage.waitFor();
   assert.equal(await manage.evaluate(el=>el===document.activeElement),true);
   assert.equal(await workday.isVisible(),false);
   const newQuick=page.locator('#docsProfessionalQuick [data-quick=new]');
   const emergency=page.locator('#docsProfessionalQuick [data-quick=emergency]');
   assert.equal(await newQuick.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(21, 48, 52)');
   assert.equal(await emergency.evaluate(el=>getComputedStyle(el).color),'rgb(255, 211, 211)');
   const health=page.locator('#docsMobileHealth>summary');
   // The compact health control is rendered only at mobile and tablet widths.
   if(width<1120){
    await health.waitFor({state:'visible'});
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('#docsMobileHealth>summary')).color==='rgb(242, 247, 246)');
   }
   await page.locator('#docsCompactHomeGrid button[data-home-group=configuration]').click();
   await page.locator('#workspace-section [data-subsection=storage]').click();
   const settings=page.locator('#docsSettingsHub');
   await settings.waitFor({state:'visible'});
   const settingsPanel=settings.locator('.ds-nav').first();
   assert.equal(await settingsPanel.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(16, 35, 38)');
   if(process.env.DOCS_BRAND_SCREENSHOTS)await page.screenshot({path:process.env.DOCS_BRAND_SCREENSHOTS+'/settings-'+width+'.png'});
   await page.emulateMedia({media:'print'});
   assert.equal(await page.locator('html').evaluate(el=>getComputedStyle(el).getPropertyValue('--hulul-bg').trim()),'','dark palette must not affect print');
   assert.deepEqual(errors,[]);
   await context.close();
  }
 }finally{await browser?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
});
