import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
import worker from '../worker.js';
test('work management opens the workday directly, separates explicit deadlines and opens existing records', {timeout:50000},async()=>{
 const user={id:'usr_workday_browser_fixture',name:'حساب تجريبي',loginIdentifier:'workday@example.invalid'};
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path.startsWith('/api/')){
   const payload=path==='/api/auth/me'?{ok:true,user}:{ok:true,peers:[],users:[],students:[],records:[],index:[],categories:[],insights:{},rows:[],hasMore:false};
   res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(payload));return;
  }
  const response=await worker.fetch(new Request('https://docs.athat.app'+path),{});
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  for(const viewport of [{width:390,height:800},{width:800,height:1280}]){
   const page=await browser.newPage({viewport});
   try{
    const origin='http://127.0.0.1:'+server.address().port;
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin);await page.locator('#authGate').waitFor({state:'hidden'});
    await page.evaluate(async uid=>{
     const parts=new Intl.DateTimeFormat('en-US-u-ca-islamic-umalqura-nu-latn',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Riyadh'}).formatToParts(new Date());
     const date=k=>parts.find(p=>p.type===k).value; const today=[date('year'),date('month'),date('day')].join('/'), future=String(Number(date('year'))+1)+'/01/01';
     const data=[
      ['p1','برنامج اليوم','البرامج والأعمال','قيد التنفيذ',today],
      ['p2','برنامج قادم','البرامج والأعمال','قيد التنفيذ',future],
      ['p3','برنامج بلا موعد','البرامج والأعمال','مسودة',''],
      ['p4','برنامج منجز','البرامج والأعمال','مكتمل',today],
      ['p5','سجل المواظبة الخاص','سجل حصر الغياب والتأخير','قيد التنفيذ',today],
      ['p6','برنامج مؤرشف','البرامج والأعمال','مؤرشف',today]
     ];
     const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('athat-docs-unified-v2-'+uid);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
     try{await new Promise((resolve,reject)=>{const t=db.transaction('documents','readwrite'),s=t.objectStore('documents');for(const [id,title,kind,status,due] of data)s.put({id,title,kind,status,created:new Date(2016,0,1).toISOString(),fields:due?{'موعد التنفيذ الهجري':due}:{}});t.oncomplete=resolve;t.onabort=()=>reject(t.error);});}finally{db.close();}
    },user.id);
    await page.reload();await page.locator('#authGate').waitFor({state:'hidden'});
    await page.locator('#docsCompactHomeGrid [data-home-group="management"]').click();
    const board=page.locator('#docsWorkdayBoard'), list=board.locator('[data-workday-list]');
    await list.getByRole('heading',{name:'برنامج اليوم',exact:true}).waitFor();
    assert.equal(await list.locator('article').count(),1);
    await board.locator('[data-workday-filter="upcoming"]').click();
    await list.getByRole('heading',{name:'برنامج قادم',exact:true}).waitFor();
    await board.locator('[data-workday-filter="action"]').click();
    await list.getByRole('heading',{name:'برنامج بلا موعد',exact:true}).waitFor();
    assert.match(await list.textContent(),/حدد موعد العمل/);
    assert.doesNotMatch(await list.textContent(),/مضى الموعد|المواظبة|مؤرشف/);
    await board.locator('[data-workday-filter="all"]').click();
    assert.equal(await list.locator('article').count(),4);
    await board.getByRole('searchbox').fill('اليوم');
    assert.equal(await list.locator('article').count(),1);
    assert.ok(await board.evaluate(e=>e.scrollWidth<=e.clientWidth+2));
    await list.getByRole('button',{name:'فتح السجل',exact:true}).click();
    await page.locator('#docsWorkArticle').waitFor({state:'visible'});
    await page.locator('#docsWorkArticle [data-close]').click();
    await list.getByRole('button',{name:'تعديل الحالة',exact:true}).click();
    await page.locator('#editor').waitFor({state:'visible'});
    assert.equal(await page.locator('#docTitle').inputValue(),'برنامج اليوم');
    await page.locator('#closeEditor').click();
    await page.locator('#docsFixedMenu>summary').click();
    await page.locator('#docsFixedMenu [data-primary-group="management"]').click();
    await board.getByRole('heading',{name:'أعمالي اليوم',exact:true}).waitFor();
    await list.getByRole('button',{name:'إضافة شاهد',exact:true}).click();
    await page.locator('#editor').waitFor({state:'visible'});
    assert.equal(await page.locator('#docTitle').inputValue(),'برنامج اليوم');
    assert.deepEqual(errors,[]);
   }finally{await page.close();}
  }
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
});
