import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';

test('amber branding keeps the mobile and tablet home, menu and theme preference usable',{timeout:55000},async()=>{
 const user={id:'usr_amber_fixture',name:'حساب تجربة',loginIdentifier:'fixture@example.invalid'};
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
   const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
   page.setDefaultTimeout(7500);
   const errors=[];page.on('pageerror',err=>errors.push(err.message));
   await page.goto(origin);
   await page.locator('#appMain').waitFor({state:'visible'});
   const logo=page.locator('#docsFixedHome img'), menu=page.locator('#docsFixedMenu'),content=menu.locator('.docs-account-menu-content');
   await logo.waitFor();
   await page.waitForFunction(()=>document.querySelector('#docsFixedHome img')?.naturalWidth===1254);
   assert.match(await logo.getAttribute('src'),/^\/brand-amber\.png\?v=25$/);
   assert.equal(await logo.evaluate(el=>getComputedStyle(el).objectFit),'contain');
   const box=await logo.boundingBox();assert.ok(box.width>=64&&Math.abs(box.width-box.height)<=1);
   const styles=await page.evaluate(()=>{
    const css=sel=>getComputedStyle(document.querySelector(sel));
    return {
     bg:css('#workspace-home').backgroundColor,card:css('#docsCompactHomeGrid button[data-home-group]').backgroundColor,
     primary:css('#newBtn').backgroundColor,overflow:document.documentElement.scrollWidth>innerWidth
    };
   });
   assert.deepEqual(styles,{bg:'rgb(248, 245, 238)',card:'rgb(255, 255, 255)',primary:'rgb(38, 38, 38)',overflow:false},'viewport '+width);
   if(process.env.DOCS_BRAND_SCREENSHOTS)await page.screenshot({path:process.env.DOCS_BRAND_SCREENSHOTS+'/home-'+width+'.png'});
   await menu.locator('summary').first().click();
   await content.waitFor();
   assert.equal(await content.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(38, 38, 38)');
   const bounds=await content.boundingBox();
   assert.ok(bounds.x>=0&&bounds.x+bounds.width<=width+1,'menu fits viewport '+width);
   if(process.env.DOCS_BRAND_SCREENSHOTS)await page.screenshot({path:process.env.DOCS_BRAND_SCREENSHOTS+'/menu-'+width+'.png'});
   await content.locator('#docsThemeButton').click();
   await content.locator('[data-theme-choice=mono]').click();
   assert.equal(await page.locator('body').getAttribute('data-docs-theme'),'mono');
   // Let initial account fixture reads finish before navigation; WebKit reports canceled fetches as access-control errors.
   await page.waitForLoadState('networkidle');
   await page.reload();
   await page.locator('body[data-docs-theme=mono]').waitFor();
   await page.locator('#appMain').waitFor({state:'visible'});
   await menu.locator('summary').first().click();
   await content.locator('#docsThemeButton').click();
   await content.locator('[data-theme-choice=terracotta]').click();
   await page.locator('body[data-docs-theme=terracotta]').waitFor();
   await menu.locator('summary').first().click();
   await page.locator('#docsCompactHomeGrid button[data-home-group=student-affairs]').click();
   await page.locator('#workspace-section').waitFor({state:'visible'});
   assert.equal(await page.locator('#workspace-section .docs-section-hero').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
   await page.waitForLoadState('networkidle');
   assert.deepEqual(errors,[]);
   await page.close();
  }
 }finally{await browser?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
});
