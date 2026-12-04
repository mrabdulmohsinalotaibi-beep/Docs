import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
import worker from '../worker.js';
test('tablet and phone group account actions without duplicate shortcuts or overflow',{timeout:60000},async()=>{
 const user={id:'usr_menu_browser_fixture',name:'حساب تجريبي',loginIdentifier:'ui@example.invalid',role:'user'};
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path.startsWith('/api/')){
   const payload=path==='/api/auth/me'?{ok:true,user}:{ok:true,peers:[],users:[],notifications:[],students:[],records:[],index:[],categories:[],insights:{},rows:[],hasMore:false};
   res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(payload));return;
  }
  const response=await worker.fetch(new Request('https://docs.athat.app'+path),{});
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  for(const viewport of [{width:800,height:1280},{width:390,height:740},{width:320,height:560},{width:740,height:390}]){
   const page=await browser.newPage({viewport});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   try{
    await page.goto('http://127.0.0.1:'+server.address().port);
    await page.locator('#authGate').waitFor({state:'hidden'});
    const summary=page.locator('#docsFixedMenu>summary');
    await summary.click();
    await page.locator('#docsThemeButton').waitFor({state:'visible'});
    assert.equal(await page.locator('.docs-menu-admin').isVisible(),false);
    assert.equal(await page.locator('#workspaceSettingsLink').isVisible(),true);
    assert.equal(await page.locator('#docsFixedMenu nav [data-primary-group="configuration"]').count(),1);
    assert.equal(await page.locator('#workspaceAdminLink').isVisible(),false);
    assert.equal(await page.locator('#docsFixedMenu nav button[data-primary-group]').count(),6);
    // Expose the built-in controls only in this isolated browser to validate manager layout.
    await page.locator('#docsAdminHeaderTools').evaluate(el=>el.hidden=false);
    await page.locator('.docs-menu-admin').waitFor({state:'visible'});
    const geometry=await page.locator('.docs-account-menu-content').evaluate(el=>{
     const r=el.getBoundingClientRect();
     const buttons=['docsThemeButton','docsInstallApp','docsGoAdmin','docsAdminBell','logoutDocs'].map(id=>{
      const b=el.querySelector('#'+id),x=b.getBoundingClientRect();return {l:x.left,w:x.width,t:x.top,b:x.bottom,h:x.height,label:(b.textContent||'').trim()};
     });
     return {left:r.left,right:r.right,bottom:r.bottom,visibleHeight:el.clientHeight,contentHeight:el.scrollHeight,buttons};
    });
    assert.ok(geometry.left>=0&&geometry.right<=viewport.width+1&&geometry.bottom<=viewport.height,JSON.stringify(geometry));
    assert.deepEqual(geometry.buttons.map(x=>x.label),['المظهر','تثبيت / تحديث التطبيق','لوحة المدير','تنبيهات الإدارة0','تسجيل خروج']);
    for(let i=0;i<geometry.buttons.length;i++){
     const b=geometry.buttons[i];assert.ok(b.h>=43&&Math.abs(b.l-geometry.buttons[0].l)<=1&&Math.abs(b.w-geometry.buttons[0].w)<=1);
     if(i)assert.ok(geometry.buttons[i-1].b<b.t);
    }
    if(viewport.height<=740)assert.ok(geometry.contentHeight>geometry.visibleHeight);
    await page.locator('#docsThemeButton').click();
    await page.locator('#docsThemeMenu').waitFor({state:'visible'});
    await page.locator('#docsThemeButton').click();
    await page.locator('#docsInstallApp').click();
    await page.locator('#docsInstallPanel').waitFor({state:'visible'});
    assert.equal(await page.locator('#docsFixedMenu').evaluate(el=>el.open),false);
    await page.locator('#docsInstallClose').click();
    assert.equal(await summary.evaluate(el=>document.activeElement===el),true);
    assert.deepEqual(errors,[]);
   }finally{await page.close();}
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
