import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';
import {watchFixtureNetwork} from './browser-fixture-settle.mjs';

const userA='usr_screen_lock_browser_primary',userB='usr_screen_lock_browser_other';
const phrase='synthetic screen phrase';
const demoPassword='synthetic account password';
const storageKey=id=>'docs-screen-lock:v1:'+id;
const mobile=[390,844],tablet=[820,1180];
test('local screen lock settings, shortcut, guarded recovery, and privacy across mobile and tablet',{timeout:85000},async()=>{
 let active=userA;
 const server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'https://docs.athat.app');
   if(url.pathname.startsWith('/api/')){
    let status=200,payload={ok:true,students:[],records:[],index:[],categories:[],insights:{},peers:[],rows:[],hasMore:false};
    if(url.pathname==='/api/auth/me')payload={ok:true,user:{id:active,name:'حساب اختبار القفل',loginIdentifier:active+'@example.invalid'}};
    if(url.pathname==='/api/auth/verify-device-password'){
     const parts=[];for await(const c of req)parts.push(c);
     const value=JSON.parse(Buffer.concat(parts).toString());
     if(value.password!==demoPassword||value.email!==active+'@example.invalid'){status=401;payload={ok:false,code:'INVALID_PASSWORD'};}
     else payload={ok:true,verified:true};
    }
    res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(payload));return;
   }
   const r=await worker.fetch(new Request(url),{});res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
  }catch(e){res.writeHead(500);res.end(String(e));}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():
   await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  for(const [width,height] of [mobile,tablet]){
   active=userA;
   const context=await browser.newContext({viewport:{width,height},serviceWorkers:'block'});
   const page=await context.newPage(),errors=[];
   const waitQuiet=await watchFixtureNetwork(page,url);
   const settleBeforeNavigation=()=>process.env.DOCS_BROWSER_ENGINE==='webkit'||process.env.DOCS_TEST_SETTLE==='1'?waitQuiet():page.waitForLoadState('networkidle');
   const settledReload=async()=>{await settleBeforeNavigation();await page.reload()};
   page.on('pageerror',error=>{
    // WebKit reports canceled fixture GETs as access-control exceptions when a tab reloads or signs out.
    const canceledFixtureRequest=process.env.DOCS_BROWSER_ENGINE==='webkit'&&
      ['students','guidance/records','students/a4'].some(path=>error.message.endsWith('/127.0.0.1:'+server.address().port+'/api/'+path+' due to access control checks.'));
    if(!canceledFixtureRequest)errors.push(error.message);
   });
   page.on('dialog',d=>d.accept());
   await page.addInitScript(()=>{const real=Date.now;let gap=0;Date.now=()=>real()+gap;window.advanceScreenLockTestClock=ms=>{gap+=ms;};});
   try{
    await page.goto(url);await page.locator('#appMain').waitFor({state:'visible'});
    const app=page.locator('#appMain'),gate=page.locator('#docsScreenLockGate');
    const panel=page.locator('#docsScreenLockSettings'),secret=panel.getByLabel('عبارة قفل الشاشة (٨ أحرف على الأقل)',{exact:true});
    async function settings(){
     await page.locator('#docsFixedMenu>summary').click();
     await page.locator('#workspaceSettingsLink').click();
     await page.locator('[data-ds-tab="privacy"]').click();
     await panel.waitFor({state:'visible'});
    }
    async function unlocked(){
     await gate.getByLabel('عبارة قفل الشاشة',{exact:true}).fill(phrase);
     await gate.getByRole('button',{name:'فتح القفل',exact:true}).click();
     await gate.waitFor({state:'hidden'});
    }
    await settings();
    await secret.fill(phrase);
    await panel.getByLabel('أعد إدخال عبارة القفل').fill('a different synthetic phrase');
    await panel.getByRole('button',{name:'تفعيل قفل الشاشة'}).click();
    assert.match(await panel.locator('#docsScreenLockSettingsStatus').innerText(),/غير متطابقتين/);
    await secret.fill(phrase);
    await panel.getByLabel('أعد إدخال عبارة القفل').fill(phrase);
    await panel.getByRole('button',{name:'تفعيل قفل الشاشة'}).click();
    await panel.getByRole('button',{name:'قفل الشاشة الآن'}).waitFor();
    const persisted=await page.evaluate(k=>localStorage.getItem(k),storageKey(userA));
    assert.ok(persisted);assert.equal(JSON.parse(persisted).minutes,5);assert.equal(persisted.includes(phrase),false);
    // Exercise the real menu entry, not a synthetic lock call.
    await page.locator('#docsFixedMenu>summary').click();
    await page.locator('#docsScreenLockShortcut').click();
    await gate.waitFor({state:'visible'});
    assert.equal(await app.isVisible(),false);
    assert.equal(await gate.evaluate(el=>el.contains(document.activeElement)),true);
    assert.equal(await gate.evaluate(el=>el.getBoundingClientRect().width<=innerWidth),true);
    await page.keyboard.press('Escape');assert.equal(await gate.isVisible(),true);
    assert.equal(await page.evaluate(()=>{
     const query=[...document.styleSheets].flatMap(sheet=>{try{return [...sheet.cssRules]}catch{return []}}).filter(rule=>rule.conditionText==='print');
     return query.some(rule=>rule.cssText.includes('data-docs-screen-locked'));
    }),true);
    if(process.env.DOCS_BROWSER_ENGINE!=='webkit'){
     await page.emulateMedia({media:'print'});
     assert.equal(await page.locator('body').evaluate(x=>getComputedStyle(x).display),'none');
     await page.emulateMedia({media:'screen'});
    }
    await gate.getByLabel('عبارة قفل الشاشة',{exact:true}).fill('wrong synthetic phrase');
    await gate.getByRole('button',{name:'فتح القفل',exact:true}).click();
    await gate.locator('#docsScreenLockNotice').getByText(/تعذّر فتح القفل/).waitFor();
    const retry=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).retryAt,storageKey(userA));
    assert.ok(retry>0);
    await settledReload();await gate.waitFor({state:'visible'});
    // Account-level controls still allow signing out while this screen is hidden.
    await settleBeforeNavigation();
    await gate.getByRole('button',{name:'تسجيل الخروج',exact:true}).click();
    await page.locator('#authGate').waitFor({state:'visible'});
    assert.equal(await page.evaluate(k=>localStorage.getItem(k)!==null,storageKey(userA)),true);
    active=userB;await settledReload();await app.waitFor({state:'visible'});assert.equal(await gate.isVisible(),false);
    active=userA;await settledReload();await gate.waitFor({state:'visible'});
    await gate.getByRole('button',{name:'فتح القفل',exact:true}).waitFor({state:'visible'});
    await unlocked();
    await page.evaluate(id=>localStorage.setItem('athat-docs-local-write-consent-v1-'+id,'no'),userA);
    if(!await page.locator('#docsWorksTable').isVisible()){await page.locator('#docsFixedHome').click();await page.locator('#docsOpenWorksTable').click();}
  await page.locator('#docsWorksTable .work-main-action').click();
  await page.locator('#docsNewWorkDialog').getByRole('button',{name:'جميع النماذج',exact:true}).click();
    await page.locator('#templates button').first().click();
    const title=page.locator('#docTitle');
    await title.fill('مسودة تجريبية غير محفوظة');
    await page.evaluate(()=>window.advanceScreenLockTestClock(301000));
    await gate.waitFor({state:'visible'});
    await gate.getByRole('button',{name:'تسجيل الخروج',exact:true}).click();
    await gate.getByText(/لم يكتمل تسجيل الخروج؛ لم تُحذف سجلاتك/).waitFor();
    assert.equal(await gate.isVisible(),true,'a locked dirty draft must not be discarded');
    await unlocked();
    assert.equal(await title.inputValue(),'مسودة تجريبية غير محفوظة');
    await page.locator('#saveDoc').click();
    await page.locator('#docsEditorSaveStatus[data-state="saved"]').waitFor();
    await page.locator('#closeEditor').click();
    await settings();
    await panel.getByRole('button',{name:'قفل الشاشة الآن'}).click();
    await gate.waitFor({state:'visible'});
    await settledReload();await gate.waitFor({state:'visible'});
    await gate.getByText('نسيت عبارة القفل؟',{exact:true}).click();
    const accountPassword=gate.getByLabel('كلمة مرور حساب مستندات الذات',{exact:true});
    await accountPassword.fill('wrong account password');
    await gate.getByRole('button',{name:'التحقق وإزالة القفل'}).click();
    await gate.locator('#docsScreenLockNotice').getByText(/لم يجرِ التحقق من الحساب/).waitFor();
    assert.equal(await gate.isVisible(),true);
    await accountPassword.fill(demoPassword);
    await gate.getByRole('button',{name:'التحقق وإزالة القفل'}).click();
    await gate.waitFor({state:'hidden'});
    assert.equal(await app.isVisible(),true);
    assert.equal(await page.evaluate(k=>localStorage.getItem(k),storageKey(userA)),null);
    const saved=await page.evaluate(id=>new Promise((resolve,reject)=>{
     const open=indexedDB.open('athat-docs-unified-v2-'+id);open.onerror=()=>reject(open.error);open.onsuccess=()=>{
      const database=open.result,req=database.transaction('documents').objectStore('documents').getAll();
      req.onerror=()=>{database.close();reject(req.error);};
      req.onsuccess=()=>{database.close();resolve(req.result.map(row=>row.title));};
     };
    }),userA);
    assert.ok(saved.includes('مسودة تجريبية غير محفوظة'),'reset leaves the saved original intact');
    assert.deepEqual(errors,[]);
   }finally{await context.close();}
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
