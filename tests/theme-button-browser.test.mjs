import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';
test('compact theme button opens accessible choices and persists selection',{timeout:60000},async()=>{
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/api/auth/me'){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({ok:true,user:{id:'usr_light_fixture',name:'حساب تجربة الألوان',loginIdentifier:'light@example.invalid'}}));return}
  if(path.startsWith('/api/')){res.writeHead(401,{'content-type':'application/json'});res.end('{"ok":false}');return}
  const response=await worker.fetch(new Request('https://docs.athat.app'+path),{});
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  await page.addInitScript(()=>localStorage.setItem('athat-docs-ui-theme-v3','terracotta'));
  await page.goto('http://127.0.0.1:'+server.address().port+'/works',{waitUntil:'load'});
  const canvas=page.locator('body'),table=page.locator('#docsWorksTable');
  await table.waitFor();
  assert.equal(await canvas.getAttribute('data-docs-theme'),'warm-light');
  const bg=el=>el.evaluate(node=>getComputedStyle(node).backgroundColor);
  for(const width of [390,820]){
   await page.setViewportSize({width,height:844});
   assert.equal(await bg(canvas),'rgb(251, 246, 238)');
   assert.equal(await bg(page.locator('header.top')),'rgb(251, 246, 238)');
   assert.equal(await bg(page.locator('#docsFixedHome')),'rgba(0, 0, 0, 0)');
   assert.equal(await bg(table),'rgb(255, 253, 249)');
   const action=table.getByRole('button',{name:'＋ عمل جديد',exact:true});
   assert.equal(await bg(action),'rgb(135, 81, 31)');
   assert.equal(await action.evaluate(node=>getComputedStyle(node).color),'rgb(255, 253, 249)');
   assert.equal(await table.evaluate(node=>node.scrollWidth<=node.clientWidth+2),true);
   if(process.env.DOCS_LIGHT_SCREENSHOTS)await page.screenshot({path:process.env.DOCS_LIGHT_SCREENSHOTS+'/worktable-'+width+'.png'});
  }
  await page.locator('#docsWorksSections').click();
  const cards=page.locator('#docsCompactHomeGrid button[data-home-group]');
  assert.equal(await cards.count(),6);
  assert.ok(new Set(await cards.evaluateAll(i=>i.map(node=>getComputedStyle(node).backgroundColor))).size>=4);
  await page.locator('#docsFixedHome').click();
  const button=page.locator('#docsThemeButton'),menu=page.locator('#docsThemeMenu');
  assert.equal(await page.locator('#docsThemeSelect').count(),0);
  assert.equal(await menu.isVisible(),false);
  if(!await page.locator('#docsFixedMenu').evaluate(el=>el.open))await page.locator('#docsFixedMenu>summary').click();await button.click();
  await menu.locator('[data-theme-choice="terracotta"]').click();
  assert.equal(await bg(canvas),'rgb(18, 14, 10)');
  await button.click();await menu.locator('[data-theme-choice="mono"]').click();
  assert.equal(await page.locator('body').getAttribute('data-docs-theme'),'mono');
  assert.equal(await menu.isVisible(),false);
  await page.reload({waitUntil:'load'});
  assert.equal(await page.locator('body').getAttribute('data-docs-theme'),'mono');
  if(!await page.locator('#docsFixedMenu').evaluate(el=>el.open))await page.locator('#docsFixedMenu>summary').click();await button.click();
  await page.keyboard.press('Escape');
  assert.equal(await menu.isVisible(),false);
  assert.equal(await button.getAttribute('aria-expanded'),'false');
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
});
