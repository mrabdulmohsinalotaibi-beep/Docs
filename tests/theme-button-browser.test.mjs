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
  const canvas=page.locator('body'),nav=page.locator('#docsFourNav');
  const open=page.locator('#docsFixedMenu>summary'),button=page.locator('#docsThemeButton'),menu=page.locator('#docsThemeMenu');
  await nav.waitFor();
  assert.equal(await canvas.getAttribute('data-docs-theme'),'warm-light');
  assert.equal(await page.locator('#docsThemeSelect').count(),0);
  assert.equal(await menu.isVisible(),false);
  const css=(el,name)=>el.evaluate((node,key)=>getComputedStyle(node)[key],name);
  const lum=rgb=>rgb.match(/\d+/g).slice(0,3).map(n=>{const x=n/255;return x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4}).reduce((sum,x,i)=>sum+x*[0.2126,0.7152,0.0722][i],0);
  const contrast=(a,b)=>{const l=[lum(a),lum(b)].sort((x,y)=>y-x);return (l[0]+.05)/(l[1]+.05);};
  const showMenu=async()=>{
   if(!await page.locator('#docsFixedMenu').evaluate(el=>el.open))await open.click();
   if(!await menu.isVisible())await button.click();
   await menu.waitFor();
  };
  const nextTheme=async(name,id)=>{
   await showMenu();
   assert.equal(await menu.locator('[aria-pressed=true]').count(),1);
   await menu.getByRole('button',{name,exact:true}).click();
   assert.equal(await canvas.getAttribute('data-docs-theme'),id);
   assert.equal(await menu.isVisible(),false);
   assert.equal(await button.getAttribute('aria-expanded'),'false');
   if(await page.locator('#docsFixedMenu').evaluate(el=>el.open))await open.click();
  };
  for(const width of [320,390,820]){
   await page.setViewportSize({width,height:850});
   for(const [name,id,bg,actionBg] of [
    ['عاجي ونحاسي','warm-light','rgb(250, 246, 239)','rgb(133, 72, 33)'],
    ['أبيض وفحمي','mono','rgb(255, 255, 255)','rgb(52, 52, 52)'],
    ['ليلي دافئ','terracotta','rgb(33, 31, 30)','rgb(214, 157, 117)']
   ]){
    await nav.getByRole('button',{name:'اليوم',exact:true}).click();
    await nextTheme(name,id);
    assert.equal(await css(canvas,'backgroundColor'),bg,id+' viewport '+width);
    assert.equal(await css(page.locator('#appMain'),'backgroundColor'),bg);
    assert.equal(await css(page.locator('header.top'),'backgroundColor'),bg);
    for(const sel of ['#docsTodayWorkspace .docs-today-heading h1','#docsTodayWorkspace .docs-today-heading p:last-child','#docsFourNav button[aria-current=page] span']){
     assert.ok(contrast(await css(page.locator(sel),'color'),bg)>=4.5,sel+' in '+id);
    }
    const action=page.locator('[data-today-create]');
    assert.equal(await css(action,'backgroundColor'),actionBg);
    assert.ok(contrast(await css(action,'color'),actionBg)>=4.5);
    assert.equal(await css(page.locator('#docsTodayWorkspace .docs-today-heading h1'),'fontSize'),'20px');
    if(width===390&&process.env.DOCS_LIGHT_SCREENSHOTS)await page.screenshot({path:process.env.DOCS_LIGHT_SCREENSHOTS+'/'+id+'-today.png'});
    for(const route of ['الطلاب','البرامج','التقارير']){
     await nav.getByRole('button',{name:route,exact:true}).click();
     await page.locator('#appMain .workspace-page:visible h1').first().waitFor();
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,route+' '+id);
     if(route==='الطلاب'){
      const hero=page.locator('#workspace-students .s360-hero').first();
      const headline=hero.locator('h3,h2').first();
      assert.equal(await css(hero,'backgroundImage'),'none');
      assert.ok(contrast(await css(headline,'color'),await css(hero,'backgroundColor'))>=4.5,'student overview heading '+id);
     }
     if(route!=='الطلاب'){
      const title=page.locator('#workspace-section .docs-section-card strong:visible').first();
      assert.ok(contrast(await css(title,'color'),bg)>=4.5,route+' '+id);
     }
     if(width===390&&process.env.DOCS_LIGHT_SCREENSHOTS)await page.screenshot({path:process.env.DOCS_LIGHT_SCREENSHOTS+'/'+id+'-'+route+'.png'});
    }
   }
  }
  await page.reload({waitUntil:'load'});
  await nav.waitFor();
  assert.equal(await canvas.getAttribute('data-docs-theme'),'terracotta','theme persists on the device');
  assert.equal(await css(canvas,'backgroundColor'),'rgb(33, 31, 30)');
  await showMenu();await page.keyboard.press('Escape');
  assert.equal(await menu.isVisible(),false);
  assert.equal(await button.getAttribute('aria-expanded'),'false');
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
});
