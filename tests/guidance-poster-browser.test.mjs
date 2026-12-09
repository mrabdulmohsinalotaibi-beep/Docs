import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';
import {openSections} from './work-hub-fixture-nav.mjs';

test('guidance poster uses one A4 preview, explicit parent-share confirmation and one program link', {timeout:100000},async()=>{
 const user={id:'usr_poster_fixture',name:'حساب تجريبي',loginIdentifier:'poster@example.invalid'};
 const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'https://docs.athat.app');
  if(url.pathname.startsWith('/api/')){
   res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(url.pathname==='/api/auth/me'?{ok:true,user}:{ok:true,records:[],students:[],users:[],peers:[],rows:[],index:[],hasMore:false}));return;
  }
  const r=await worker.fetch(new Request(url),{});res.writeHead(r.status,Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  for(const viewport of [{width:390,height:844},{width:820,height:1180}]){
   const page=await browser.newPage({viewport,serviceWorkers:'block',acceptDownloads:true});
   try{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{
     window.posterShares=[];window.posterInk=[];window.posterLogoDraw=[];
     const draw=CanvasRenderingContext2D.prototype.drawImage;
     CanvasRenderingContext2D.prototype.drawImage=function(image,...args){
      if(this.canvas.getAttribute('aria-label')==='معاينة المنشور على ورقة A4'){
       window.posterLogoDraw.push({same:image===document.querySelector('header.top .brand .logo img'),src:image.currentSrc,w:args[6],h:args[7]});
      }
      return draw.call(this,image,...args);
     };
     const ctx=CanvasRenderingContext2D.prototype,original=ctx.fillText;
     ctx.fillText=function(text,x,y,...rest){
      if(this.canvas.getAttribute('aria-label')==='معاينة المنشور على ورقة A4'){
       window.posterInk.push({text,x,y,align:this.textAlign});if(window.posterInk.length>500)window.posterInk.splice(0,200);
      }
      return original.call(this,text,x,y,...rest);
     };
     window.posterMode=innerWidth>600?'jpeg-fails':'ok';
     Object.defineProperty(navigator,'canShare',{configurable:true,value:({files})=>window.posterMode!=='unsupported'&&['image/jpeg','image/png'].includes(files?.[0]?.type)});
     Object.defineProperty(navigator,'share',{configurable:true,value:async({files})=>{
      const file=files[0];window.posterShares.push({name:file.name,type:file.type,size:file.size,active:navigator.userActivation?.isActive});
      if(window.posterMode==='jpeg-fails'&&file.type==='image/jpeg')throw new DOMException('fixture native handoff failed','DataError');
      if(window.posterMode==='cancel')throw new DOMException('fixture cancelled','AbortError');
     }});
    });
    page.on('dialog',d=>d.accept());
    await page.goto('http://127.0.0.1:'+server.address().port+'/works');
    const table=page.locator('#docsWorksTable');await table.waitFor({state:'visible'});
    await table.getByRole('button',{name:/عمل جديد/}).click();
    await page.locator('#docsNewWorkDialog').getByRole('button',{name:'منشور توعوي',exact:true}).click();
    const studio=page.locator('#docsPosterStudio'),canvas=studio.locator('canvas');await studio.waitFor({state:'visible'});await studio.locator('canvas[data-orientation="portrait"]').waitFor();
    assert.deepEqual(await canvas.evaluate(el=>[el.width,el.height]),[1588,2246]);
    const logo=await page.evaluate(()=>window.posterLogoDraw.at(-1));
    assert.equal(logo.same,true);assert.match(logo.src,/\/brand-copper\.png/);
    assert.ok(logo.w>=130&&logo.h>=80,'original artwork should be prominent rather than fitting the transparent padding');
    assert.ok(await studio.evaluate(el=>el.scrollWidth<=el.clientWidth+2));
    await studio.locator('[name=school]').fill('العلاء بن الحضرمي');
    const ink=await page.evaluate(()=>window.posterInk);
    assert.ok(ink.some(k=>k.text==='متوسطة العلاء بن الحضرمي'&&k.y<150));
    assert.ok(ink.some(k=>k.text==='التوجيه الطلابي بمتوسطة العلاء بن الحضرمي'&&k.align==='center'&&k.y>950));
    assert.ok(ink.some(k=>k.text.startsWith('التاريخ الهجري:')&&k.y>1000&&k.align==='right'));
    assert.equal(await studio.locator('[name=evidence]').isDisabled(),true);
    await studio.locator('[name=title]').fill('الاستخدام الآمن للإنترنت');
    await studio.locator('[name=body]').fill('ناقشوا أبناءكم في طريقة حماية كلمات المرور، وكيفية التعامل مع الروابط المجهولة.\nإذا وصلك رابط غير معروف فلا تضغط عليه.');
    await studio.locator('[name=reminder]').fill('لا تشارك كلمة المرور.');
    await studio.locator('[name=programId]').selectOption('makkah-1448-t1:internet');
    await studio.locator('[name=evidence]').check();
    await studio.locator('[name=orientation]').selectOption('landscape');
    await studio.locator('[name=palette]').selectOption('olive');
    assert.deepEqual(await canvas.evaluate(el=>[el.width,el.height]),[2246,1588]);
    const read=()=>page.evaluate(async uid=>{
     const db=await new Promise((ok,no)=>{const q=indexedDB.open('athat-docs-unified-v2-'+uid);q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});
     try{return await new Promise((ok,no)=>{const r=db.transaction('documents').objectStore('documents').getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})}finally{db.close();}
    },user.id);
    await studio.locator('[data-poster-save]').click();await studio.getByRole('status').getByText(/حُفظ المنشور/).waitFor();
    const [draft]=await read();
    assert.equal(draft.status,'مسودة');assert.equal(draft.poster.confirmedAt,null);assert.equal(draft.poster.programId,'makkah-1448-t1:internet');assert.equal(draft.poster.evidence,true);assert.equal(draft.school,'متوسطة العلاء بن الحضرمي');
    await studio.locator('[data-poster-share]').click();
    if(viewport.width>600){
     await studio.getByRole('status').getByText(/تعذّر تسليم صورة JPG/).waitFor();
     assert.match(await studio.locator('[data-poster-download]').getAttribute('download'),/\.png$/u);
     assert.equal((await page.evaluate(()=>window.posterShares)).length,1,'failed share must wait for another explicit tap');
     await studio.getByRole('button',{name:'إعادة المحاولة بصورة PNG',exact:true}).click();
    }
    await studio.getByRole('status').getByText(/إذا أرسلت الصورة فعلًا/).waitFor();
    const shares=await page.evaluate(()=>window.posterShares);
    assert.deepEqual(shares.map(({type,name})=>[type,name]),viewport.width>600?[['image/jpeg','athat-poster.jpg'],['image/png','athat-poster.png']]:[['image/jpeg','athat-poster.jpg']]);
    assert.ok(shares.every(s=>s.size>1000&&s.active!==false));
    assert.equal((await read())[0].poster.confirmedAt,null);
    await page.evaluate(()=>{window.posterMode='cancel'});
    await studio.locator('[data-poster-share]').click();
    await studio.getByRole('status').getByText(/أُغلقت المشاركة/).waitFor();
    assert.equal((await read())[0].poster.confirmedAt,null);
    await page.evaluate(()=>{window.posterMode='unsupported'});
    await studio.locator('[data-poster-share]').click();
    await studio.getByRole('status').getByText(/لا يتيح مشاركة صورة مباشرة/).waitFor();
    assert.ok(await studio.locator('[data-poster-download]').isVisible());
    assert.equal((await page.evaluate(()=>window.posterShares)).length,shares.length+1,'unsupported browser must not call share');
    const downloadWait=page.waitForEvent('download');
    await studio.locator('[data-poster-pdf]').click();const pdf=await downloadWait;
    assert.match(pdf.suggestedFilename(),/\.pdf$/);
    if(process.env.DOCS_BROWSER_ENGINE!=='webkit'){
     const stream=await pdf.createReadStream(),chunks=[];for await(const chunk of stream)chunks.push(chunk);
     const bytes=Buffer.concat(chunks).toString('latin1');assert.match(bytes,/\/MediaBox \[0 0 841\.89 595\.28\]/);
    }
    await studio.locator('[data-poster-confirm]').click();await studio.getByRole('status').getByText(/حُسبت في تواصل/).waitFor();assert.ok(await studio.locator('[data-poster-confirm]').isDisabled());
    const rows=await read();assert.equal(rows.length,1);assert.equal(rows[0].id,draft.id);assert.ok(rows[0].poster.confirmedAt);
    await studio.locator('[data-poster-close]').click();
    await openSections(page);
    await page.locator('#docsCompactHomeGrid [data-home-group="communication"]').click();
    await page.locator('[data-subsection="messages"]').click();
    await page.locator('[data-msg-tab="parents"]').click();
    await page.getByText('المنشورات المحتسبة في تواصل أولياء الأمور: 1',{exact:true}).waitFor();
    await page.getByRole('button',{name:'الاستخدام الآمن للإنترنت · تمت المشاركة',exact:true}).waitFor();
    await openSections(page);await page.locator('#docsEditorialHome [data-editorial="forms"]').click();await page.locator('[data-forms="programs"]').click();
    const wk=page.locator('#docsMakkahPlan [data-makkah-week="14"]');
    if(!await wk.evaluate(e=>e.open))await wk.locator('summary').click();
    await wk.getByText('شواهد البرنامج',{exact:true}).waitFor();
    await wk.getByRole('button',{name:'شاهد: الاستخدام الآمن للإنترنت',exact:true}).click();
    assert.equal(await studio.locator('[name=orientation]').inputValue(),'landscape');
    assert.ok(await studio.locator('[name=evidence]').isChecked());
    assert.equal((await read()).length,1,'linking proof must not create or approve a program');
    await studio.locator('[name=programId]').selectOption('makkah-1448-t1:orientation');
    assert.equal(await studio.locator('[name=evidence]').isChecked(),false);
    await studio.getByRole('status').getByText(/فعّل خيار الشاهد من جديد/).waitFor();
    assert.equal((await read())[0].poster.programId,'makkah-1448-t1:internet','selection alone must not change the saved link');
    assert.equal((await read())[0].poster.evidence,true);
    await studio.locator('[data-poster-save]').click();
    await studio.getByRole('status').getByText(/حُفظ المنشور/).waitFor();
    const after=await read();
    assert.equal(after.length,1);
    assert.equal(after[0].id,draft.id);
    assert.equal(after[0].poster.programId,'makkah-1448-t1:orientation');
    assert.equal(after[0].poster.evidence,false,'the new program must not inherit an evidence checkbox');
    await studio.locator('[name=evidence]').check();
    await studio.locator('[data-poster-save]').click();
    await studio.getByRole('status').getByText(/وأُضيف إلى شواهد البرنامج/).waitFor();
    assert.equal((await read())[0].poster.evidence,true);

    await studio.locator('[data-poster-close]').click();
    await wk.getByRole('button',{name:'شاهد: الاستخدام الآمن للإنترنت',exact:true}).waitFor({state:'detached'});
    assert.deepEqual(errors,[]);
   }finally{await page.close();}
  }
 }finally{await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok));}
});
