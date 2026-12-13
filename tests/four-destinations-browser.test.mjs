import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
import worker from '../worker.js';
import {openSections} from './work-hub-fixture-nav.mjs';

const user={id:'usr_four_destinations_fixture',name:'حساب تجريبي معزول',schoolName:'مدرسة تجريبية',loginIdentifier:'fixture@example.invalid'};

test('opt-in workspace opens all four routes and retains original records on reverting',{timeout:80000},async()=>{
 const server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'https://docs.athat.app');
   if(url.pathname.startsWith('/api/')){
    const reply=url.pathname==='/api/auth/me'?{ok:true,user}:{ok:true,verified:true,students:[],peers:[],records:[],rows:[],index:[],categories:[],messages:[],insights:{},hasMore:false};
    res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify(reply));return;
   }
   const r=await worker.fetch(new Request(url),{});
   res.writeHead(r.status,Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
  }catch(e){res.writeHead(500).end(String(e));}
 });
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const origin='http://127.0.0.1:'+server.address().port;
  const defaultPage=await browser.newPage({serviceWorkers:'block'});
  try{
   await defaultPage.goto(origin+'/');
   await defaultPage.getByRole('navigation',{name:'وجهات مستندات الذات'}).waitFor({timeout:8000});
   await defaultPage.locator('#docsTodayWorkspace').waitFor({timeout:8000});
  }finally{await defaultPage.close();}
  for(const width of [320,390,820,1350]){
   const p=await browser.newPage({viewport:{width,height:920},serviceWorkers:'block'});
   try{
    p.setDefaultTimeout(7500);p.on('dialog',d=>d.accept());const errors=[];p.on('pageerror',e=>errors.push(e.message));
    await p.goto(origin+'/?layout=classic');
    await p.locator('#appMain').waitFor();
    await openSections(p);
    await p.locator('#docsOpenWorksTable').click();
    const original='البرنامج المحفوظ سابقًا '+width;
    const later='برنامج محفوظ من الواجهة الجديدة '+width;
    const table=p.locator('#docsWorksTable');
    const noOverflow=async()=>assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'page must not scroll horizontally; the table may scroll independently');
    const auditType=async name=>{
     const large=await p.evaluate(()=>Array.from(document.querySelectorAll('#appMain *')).filter(el=>
      !el.closest('.paper,.doc-a4,.s360-a4-paper,#docsUnifiedPreview,.docs-pdf-preview-paper,svg,[aria-hidden=true]') &&
      el.getClientRects().length && getComputedStyle(el).visibility==='visible' &&
      Array.from(el.childNodes).some(n=>n.nodeType===3&&/[\p{L}\p{N}]/u.test(n.textContent)) &&
      parseFloat(getComputedStyle(el).fontSize)>20.1
     ).map(el=>[el.tagName,el.id||el.className||el.parentElement?.className,Math.round(parseFloat(getComputedStyle(el).fontSize)),el.innerText.trim().slice(0,42)]));
     assert.deepEqual(large,[],name+' visible UI text above 20px at '+width);
    };
    const snap=async name=>{await auditType(name);if(width===390&&process.env.DOCS_POLISH_CAPTURE)await p.screenshot({path:process.env.DOCS_POLISH_CAPTURE+'/'+name+'.png'});};
    const saveProgram=async(title)=>{
     await p.locator('#editor.visible').waitFor();
     if(await p.locator('#docsFourNav').count())await auditType('editor');
     await p.locator('#docTitle').fill(title);
     const step=p.locator('#editor [data-jump=saveDoc]');if(await step.isVisible())await step.click();
     await p.locator('#saveDoc').click();
     await p.locator('#docsEditorSaveStatus[data-state=saved]').waitFor();
     await p.locator('#closeEditor').click();
    };
    await table.getByRole('button',{name:/عمل جديد/}).click();
    await p.locator('#docsNewWorkDialog').getByRole('button',{name:'برنامج',exact:true}).click();
    await saveProgram(original);
    await table.getByText(original,{exact:true}).first().waitFor();
    await p.goto(origin+'/?layout=four');
    const nav=p.getByRole('navigation',{name:'وجهات مستندات الذات'});
    await nav.waitFor();
    await p.locator('#docsTodayWorkspace').waitFor();
    await p.locator('#docsDailyBrief [data-daily-filter=today]').waitFor();
    await noOverflow();
    const sizes=await nav.getByRole('button').evaluateAll(items=>items.map(b=>[b.offsetWidth,b.offsetHeight]));
    assert.equal(sizes.length,4);
    assert.equal(await nav.getByRole('button',{name:'اليوم',exact:true}).locator('span').evaluate(el=>getComputedStyle(el).color),'rgb(56, 38, 28)','active destination has espresso text on the ivory page');
    assert.ok(sizes.every(([w,h])=>Math.abs(w-sizes[0][0])<=1&&h===sizes[0][1]&&h>=44));
    const typography=async(selector,value)=>assert.equal(await p.locator(selector).first().evaluate(el=>getComputedStyle(el).fontSize),value,selector+' at '+width);
    await typography('.docs-today-heading h1','20px');
    await typography('.docs-today-heading p:last-child','15px');
    await typography('#docsDailyBrief h2','17px');
    await typography('#docsWorksTable .work-table-top h2','17px');
    await typography('#docsFourNav button span','13px');
    await typography('#docsDailyBrief [data-daily-filter]>strong','18px');
    assert.equal(await p.locator('#appMain').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(250, 246, 239)');
    const primary=await p.locator('[data-today-create]').evaluate(el=>({bg:getComputedStyle(el).backgroundColor,fg:getComputedStyle(el).color}));
    assert.deepEqual(primary,{bg:'rgb(133, 72, 33)',fg:'rgb(255, 253, 249)'});
    const relativeLuminance=rgb=>rgb.match(/\d+/g).slice(0,3).map(n=>{const x=n/255;return x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4;}).reduce((sum,x,i)=>sum+x*[0.2126,0.7152,0.0722][i],0);
    assert.ok((relativeLuminance(primary.fg)+.05)/(relativeLuminance(primary.bg)+.05)>=4.5,'primary action text has adequate contrast');
    await snap('today');
    await table.getByText(original,{exact:true}).first().waitFor();
    assert.equal(await p.getByRole('button',{name:/عمل جديد/}).filter({visible:true}).count(),1);
    await nav.getByRole('button',{name:'الطلاب',exact:true}).click();
    await p.locator('#docsFourStudentTools').getByRole('button',{name:'استيراد السلوك PDF'}).waitFor();
    await typography('#workspace-students .docs-today-heading h1','20px');
    await typography('#workspace-students .docs-today-heading p:last-child','15px');
    await noOverflow();await snap('students');
    await p.getByRole('button',{name:'بحث عن طالب',exact:true}).click();
    assert.equal(await p.locator('#student360Search').evaluate(el=>document.activeElement===el),true);
    assert.equal(await nav.getByRole('button',{name:'الطلاب',exact:true}).getAttribute('aria-current'),'page');
    await nav.getByRole('button',{name:'التقارير',exact:true}).click();
    await p.locator('#workspace-section [data-subsection=school]').waitFor();
    await typography('#workspace-section .docs-section-hero h1','20px');
    await typography('#workspace-section .docs-section-hero p','15px');
    await typography('#workspace-section .docs-section-group h2','17px');
    await typography('#workspace-section .docs-section-card strong','16px');
    await typography('#workspace-section .docs-section-card small','13px');
    await noOverflow();assert.equal(await p.locator('.docs-four-step').count(),0);await snap('reports');
    await p.locator('#workspace-section [data-subsection=school]').click();
    await p.locator('#docsSchoolReports').waitFor();
    await auditType('school reports');
    await nav.getByRole('button',{name:'التقارير',exact:true}).click();
    await p.locator('#workspace-section [data-subsection=portfolio]').click();
    await p.getByRole('heading',{name:/ملف الإنجاز/}).filter({visible:true}).first().waitFor();
    await auditType('portfolio');
    await nav.getByRole('button',{name:'التقارير',exact:true}).click();
    await p.locator('#workspace-section [data-subsection=school]').click();
    await p.locator('#docsSchoolReports').waitFor();

    await nav.getByRole('button',{name:'اليوم',exact:true}).click();
    await p.locator('#docsTodayWorkspace').waitFor();
    assert.equal(await p.locator('#workspace-worktable .docs-section-return').count(),0,'Today must not retain a return to Reports');
    await nav.getByRole('button',{name:'البرامج',exact:true}).click();
    await p.locator('#workspace-section [data-subsection=schedule]').waitFor();
    await nav.getByRole('button',{name:'اليوم',exact:true}).click();
    await p.locator('#docsTodayWorkspace').waitFor();
    assert.equal(await p.locator('#workspace-worktable .docs-section-return').count(),0,'Today must not retain a return to Programs');
    await nav.getByRole('button',{name:'البرامج',exact:true}).click();
    await nav.getByRole('button',{name:'الطلاب',exact:true}).click();
    assert.equal(await p.locator('#workspace-students .docs-section-return').count(),0,'Students is a top-level destination, not a Programs subpage');
    await nav.getByRole('button',{name:'البرامج',exact:true}).click();
    await p.locator('#workspace-section [data-subsection=new]').waitFor();await noOverflow();await snap('programs');
    await typography('#workspace-section .docs-section-hero h1','20px');
    await typography('#workspace-section .docs-section-card strong','16px');
    await p.locator('#workspace-section [data-subsection=new]').click();
    await saveProgram(later);
    await nav.getByRole('button',{name:'اليوم',exact:true}).click();
    await table.getByText(later,{exact:true}).first().waitFor();
    await p.locator('#docsFixedMenu>summary').click();
    await p.locator('#docsFixedMenu [data-primary-group=configuration]').click();
    const settings=p.locator('#docsSettingsHub').filter({visible:true});
    const storageCard=p.locator('#workspace-section [data-subsection=storage]').filter({visible:true});
    await settings.or(storageCard).first().waitFor();
    if(await storageCard.isVisible())await storageCard.click();
    await settings.waitFor();
    await settings.locator('[data-ds-tab=storage]').click();
    await auditType('settings');
    await nav.getByRole('button',{name:'اليوم',exact:true}).click();
    await table.getByText(later,{exact:true}).first().waitFor();

    await p.locator('#docsFixedMenu>summary').click();
    await p.locator('#docsLayoutSwitch').click();
    await p.waitForURL(/layout=classic/);
    await p.locator('#appMain').waitFor();
    await table.getByText(original,{exact:true}).first().waitFor();
    await table.getByText(later,{exact:true}).first().waitFor();
    assert.equal(await nav.count(),0);
    await p.goto(origin+'/');
    assert.equal(await nav.count(),0,'classic preference is retained at the main link');
    assert.deepEqual(errors,[]);
    console.log('Four destinations and rollback preserved both records at '+width+'px');
   }finally{await p.close();}
  }
 }finally{await browser?.close();await new Promise(ok=>server.close(ok));}
});
