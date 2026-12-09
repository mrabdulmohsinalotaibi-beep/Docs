import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawnSync} from 'node:child_process';
import {chromium,firefox,webkit} from 'playwright-core';
import worker from '../worker.js';

const user={id:'usr_a4_paging_fixture',name:'حساب طباعة تجريبي',loginIdentifier:'a4@example.invalid'};
const printButton='طباعة / حفظ PDF';
const engine=process.env.A4_TEST_ENGINE||'chromium';
const cssPixels=mm=>mm*96/25.4;
const countPDF=buf=>Buffer.from(buf).toString('latin1').match(/\/Type \/Page\b/g)?.length||0;

async function fixture(run){
 const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');
  if(url.pathname.startsWith('/api/')){
   const data=url.pathname==='/api/auth/me'?{ok:true,user}:{ok:true,records:[],rows:[],students:[],peers:[],users:[],categories:[],index:[],insights:{},hasMore:false};
   res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data));return;
  }
  const response=await worker.fetch(new Request('https://docs.athat.app'+url.pathname+url.search),{});
  // The actual editor is exercised separately. This test-only hook lets us feed
  // a batch and boundary-length fixtures into the same popup renderer.
  const body=url.searchParams.has('testPrintBatch')?(await response.text()).replace('function printOriginalA4Docs(', 'window.testPrintBatch=printOriginalA4Docs;function printOriginalA4Docs('):Buffer.from(await response.arrayBuffer());
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(body);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await {chromium,firefox,webkit}[engine].launch(engine==='chromium'?{executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']}:{});
  const origin='http://127.0.0.1:'+server.address().port;
  await run(browser,origin);
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
}

async function popupFrom(page,action){
 // The dedicated popup is first opened as about:blank; wait for the own toolbar to become ready.
 const pp=page.waitForEvent('popup');pp.catch(()=>{});
 await action();
 const popup=await pp;
 await popup.getByRole('button',{name:printButton,exact:true}).waitFor();
 await popup.locator('.original-print-footer img').first().evaluate(img=>img.decode());
 return popup;
}
async function testPrintFromClick(page,models){
 await page.evaluate(models=>{
  const button=document.createElement('button');button.id='syntheticA4Batch';button.textContent='Synthetic A4 print';
  button.style.cssText='position:fixed;bottom:0;left:0;z-index:1000000';
  button.onclick=()=>{button.remove();window.testPrintBatch([],models);};
  document.body.append(button);
 },models);
 await page.locator('#syntheticA4Batch').click();
}
async function assertSheets(popup,expected){
 const sheets=popup.locator('.original-print-sheet');
 assert.equal(await sheets.count(),expected);
 for(const medium of ['screen','print']){
  await popup.emulateMedia({media:medium});
  const dimensions=await sheets.evaluateAll(els=>els.map(sheet=>{
   const rect=sheet.getBoundingClientRect(),logo=sheet.querySelector('.original-print-footer img').getBoundingClientRect();
   const content=sheet.querySelector('.original-print-content').getBoundingClientRect();
   return {width:rect.width,height:rect.height,footerGap:rect.bottom-logo.bottom,bodyGap:logo.top-content.bottom,midCheck:(rect.right+rect.left-logo.right-logo.left)/2};
  }));
  for(const dim of dimensions){
   assert.ok(Math.abs(dim.width-cssPixels(210))<2 && Math.abs(dim.height-cssPixels(296))<2,JSON.stringify(dim));
   assert.ok(dim.footerGap>cssPixels(5)&&dim.footerGap<cssPixels(13),JSON.stringify(dim));
   assert.ok(dim.bodyGap>0,JSON.stringify(dim));
   assert.ok(Math.abs(dim.midCheck)<1,JSON.stringify(dim));
  }
 }
 const previews=sheets.locator('.original-print-footer img');
 assert.ok(await previews.evaluateAll(imgs=>imgs.every(img=>img.alt==='شعار الذات'&&img.complete&&img.naturalWidth>0)));
}

async function verifyPDF(popup,count,options={}){
 if(engine!=='chromium')return; // Chromium is the engine Playwright can export via Page.printToPDF.
 if(options.probe){
  await popup.evaluate(()=>{
   for(const f of document.querySelectorAll('.original-print-footer')){
    const mark=document.createElement('span');mark.textContent='FOOTERPROBE';
    mark.style.cssText='position:absolute;font:8px Arial;color:black;left:20%;pointer-events:none';
    f.append(mark);
   }
  });
 }
 const pdf=await popup.pdf({preferCSSPageSize:true,printBackground:true});
 assert.equal(countPDF(pdf),count);
 // On hosts with Poppler, check actual trailer positions and content preservation,
 // not only computed screen geometry. Standard browser CI still checks page count.
 const pdftotext=spawnSync('pdftotext',['-bbox','-','-'],{input:pdf,maxBuffer:10*1024*1024});
 if(pdftotext.error?.code==='ENOENT')return;
 assert.equal(pdftotext.status,0,String(pdftotext.stderr));
 const text=String(pdftotext.stdout),pages=text.split('<page').slice(1);
 assert.equal(pages.length,count);
 for(const p of pages){
  const dims=p.match(/width="([\d.]+)" height="([\d.]+)"/);
  assert.ok(Math.abs(+dims[1]-595.28)<2&&Math.abs(+dims[2]-841.89)<2,'A4 physical dimensions');
  if(options.probe){
   const positions=[...p.matchAll(/yMin="([\d.]+)"[^>]*>FOOTERPROBE<\/word>/g)];
   assert.equal(positions.length,1,'exactly one footer on each page');
   assert.ok(+positions[0][1]>780&&+positions[0][1]<825,'footer sits at the physical bottom');
   assert.match(p,/>(?:DOCUMENTSTART|DOCUMENTEND|LINE|TABLE|WITNESS)/,'no footer-only page');
  }
 }
 for(const expected of options.text||[]){
  const matches=text.split('>'+expected+'</word>').length-1;
  assert.equal(matches,1,expected+' should be visible exactly once in the PDF');
 }
}

test('print official editor preview on phone and tablet without a footer-only page',{timeout:50000},()=>fixture(async(browser,origin)=>{
 for(const width of [390,820]){
  const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  try{
   await page.addInitScript(id=>localStorage.setItem('athat-docs-local-write-consent-v1-'+id,'yes'),user.id);
   await page.goto(origin);await page.locator('#appMain').waitFor({state:'visible'});
   if(!await page.locator('#docsWorksTable').isVisible()){await page.locator('#docsFixedHome').click();await page.locator('#docsOpenWorksTable').click();}
  await page.locator('#docsWorksTable .work-main-action').click();
  await page.locator('#docsNewWorkDialog').getByRole('button',{name:'جميع النماذج',exact:true}).click();
   await page.locator('#templates button.template').first().click();
   await page.locator('#editor.visible').waitFor();
   await page.locator('#docTitle').fill('DOCUMENTSTART A4');
   const saveStep=page.locator('#editor [data-jump="saveDoc"]');
   if(await saveStep.isVisible())await saveStep.click();
   await page.locator('#saveDoc').click();
   await page.locator('#docsEditorSaveStatus[data-state="saved"]').waitFor({timeout:12000});
   await page.locator('#previewDoc').click();
   await page.locator('#docsUnifiedPreview[open]').waitFor({state:'visible'});
   const title=page.locator('#docsOriginalPreview .doc-title');
   assert.equal(await title.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(105, 67, 31)');
   assert.equal(await title.evaluate(el=>getComputedStyle(el).color),'rgb(255, 255, 255)');
   const popup=await popupFrom(page,()=>page.locator('#docsUnifiedPrint').click());
   try{
    await assertSheets(popup,1);
    await verifyPDF(popup,1);
   }finally{await popup.close();}
   assert.deepEqual(errors,[]);
  }finally{await page.close();}
 }
}));

test('A4 batch retains natural line and table breaks and bottom branding on all real pages',{timeout:50000},()=>fixture(async(browser,origin)=>{
 const page=await browser.newPage({viewport:{width:390,height:900},serviceWorkers:'block'});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 try{
  await page.goto(origin+'/?testPrintBatch=1');
  const lines=Array.from({length:156},(_,i)=>'LINELONG'+String(i).padStart(3,'0'));
  const rows=Array.from({length:44},(_,i)=>'TABLELONG'+String(i).padStart(3,'0'));
  const model=(title,fields,attachments=[])=>({id:title,title,fields,attachments,organization:{school:'مدرسة افتراضية'},reference:{hijriDate:'1448/08/01'},signers:[]});
  const p=(label,value)=>({label,kind:'paragraph',value});
  const marker=key=>p('الخلاصة',key);
  const witness={name:'WITNESSPHOTO',type:'image',url:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yH9sAAAAASUVORK5CYII='};
  const popup=await popupFrom(page,()=>testPrintFromClick(page,[
   model('DOCUMENTSTARTFIRST',[marker('DOCUMENTENDFIRST')]),
   model('DOCUMENTSTARTLONG',[p('الملاحظات',lines.map(id=>id+' محتوى تجريبي طويل للاختبار فقط').join('\n')),{label:'الجدول',kind:'table',value: rows.map(id=>id+'|أعمال المدرسة|تجريبي').join('\n')},marker('DOCUMENTENDLONG')],[witness]),
   model('DOCUMENTSTARTLAST',[marker('DOCUMENTENDLAST')])
  ]));
  try{
   const count=await popup.locator('.original-print-sheet').count();
   assert.ok(count>=6&&count<=10,'multi-page report plus two short docs');
   assert.equal(await popup.locator('.original-print-natural').count(),0);
   await assertSheets(popup,count);
   await verifyPDF(popup,count,{probe:true,text:['DOCUMENTSTARTFIRST','DOCUMENTENDFIRST','DOCUMENTSTARTLONG','DOCUMENTENDLONG','DOCUMENTSTARTLAST','DOCUMENTENDLAST','WITNESSPHOTO',...lines,...rows]});
  }finally{await popup.close();}
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
}));

test('very large reports fall back to browser pagination instead of losing overflow',{timeout:50000},()=>fixture(async(browser,origin)=>{
 const page=await browser.newPage({viewport:{width:820,height:1000},serviceWorkers:'block'});
 try{
  await page.goto(origin+'/?testPrintBatch=1');
  const lines=Array.from({length:1200},(_,i)=>'LINELARGE'+String(i).padStart(4,'0')+' محتوى تجريبي').join('\n');
  const popup=await popupFrom(page,()=>testPrintFromClick(page,[{id:'oversize',title:'DOCUMENTSTARTBIG',fields:[
   {kind:'paragraph',value:lines,label:'الملاحظات'},
   {kind:'paragraph',value:'DOCUMENTENDBIG',label:'الخلاصة'}
  ]}]));
  try{
   assert.equal(await popup.locator('.original-print-sheet').count(),0);
   const natural=popup.locator('.original-print-natural');
   assert.equal(await natural.count(),1);
   assert.match(await natural.textContent(),/LINELARGE1199[\s\S]*DOCUMENTENDBIG/);
   if(engine==='chromium'){
    const pdf=await popup.pdf({preferCSSPageSize:true,printBackground:true});
    assert.ok(countPDF(pdf)>20);
    const extracted=spawnSync('pdftotext',['-','-'],{input:pdf});
    if(extracted.error?.code!=='ENOENT'){
     assert.equal(extracted.status,0,String(extracted.stderr));assert.match(String(extracted.stdout),/LINELARGE1199[\s\S]*DOCUMENTENDBIG/);
    }
   }
  }finally{await popup.close();}
 }finally{await page.close();}
}));
