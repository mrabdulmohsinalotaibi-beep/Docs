import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';

test('guest and member can reach contact; private owner inbox shows messages and can archive them',{timeout:50000},async()=>{
 const code=await readFile(new URL('../src/worker-runtime.js',import.meta.url),'utf8');
 const owner={id:code.match(/const DOCS_OWNER_ID="([^"]+)"/)[1],role:'owner',loginIdentifier:code.match(/const DOCS_OWNER_EMAIL="([^"]+)"/)[1],name:'مدير تجريبي'};
 const member={id:'usr_contact_browser_synthetic',role:'user',loginIdentifier:'member@example.invalid',name:'عضو تجريبي'};
 const messages=[];
 let fail=true;
 const server=createServer(async(req,res)=>{
  const u=new URL(req.url,'https://docs.athat.app'),path=u.pathname,cookie=req.headers.cookie||'';
  const user=cookie.includes('scenario=owner')?owner:cookie.includes('scenario=member')?member:null;
  try{
   if(path.startsWith('/api/')){
    const body=req.method==='POST'?JSON.parse(await (async()=>{let data='';for await(const c of req)data+=c;return data})()||'{}'):{};
    let status=200,value={ok:true,students:[],records:[],users:[],index:[],peers:[],rows:[],alerts:[],hasMore:false};
    if(path==='/api/auth/me'){status=user?200:401;value=user?{ok:true,user}:{ok:false,code:'UNAUTHORIZED'}}
    if(path==='/api/contact'){
     if(fail){fail=false;status=503;value={ok:false,message:'تعذّر الاتصال تجريبيًا.'};}
     else {messages.push({id:body.id,category:body.category,subject:body.subject,body:body.message,reply_email:body.email,source:user?'account':'guest',created_at:Date.now(),read_at:null,archived_at:null});status=201;value={ok:true,received:true,id:body.id};}
    }
    if(path==='/api/admin/contact'){
     assert.equal(user,owner);
     const id=body.id||u.searchParams.get('id'),message=messages.find(m=>m.id===id);
     if(req.method==='POST'){if(body.action==='read')message.read_at=Date.now();if(body.action==='archive')message.archived_at=Date.now();if(body.action==='restore')message.archived_at=null;}
     else if(id)value={ok:true,message};
     else value={ok:true,unread:messages.filter(m=>!m.archived_at&&!m.read_at).length,messages:messages.filter(m=>Boolean(m.archived_at)===(u.searchParams.get('folder')==='archived')).map(({body,reply_email,...m})=>m)};
    }
    res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify(value));return;
   }
   const r=await worker.fetch(new Request(u),{});res.writeHead(r.status,Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
  }catch(e){res.writeHead(500).end(String(e))}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  async function scenario(role,width){
   const c=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
   if(role)await c.addCookies([{name:'scenario',value:role,url:origin}]);
   const p=await c.newPage();p.setDefaultTimeout(9000);await p.goto(origin);return {c,p};
  }
  const msg='اقتراح تجريبي لا يتضمن بيانات طلاب. النص <مراجعة> كما كتبته.';
  async function fill(page,subject){
   const dialog=page.getByRole('dialog',{name:'تواصل معنا'});
   await dialog.waitFor();await dialog.getByLabel('البريد للتواصل').fill('guest@example.invalid');await dialog.getByLabel('الموضوع').fill(subject);
   await dialog.getByLabel('الرسالة',{exact:true}).fill(msg);await dialog.getByRole('button',{name:'إرسال للإدارة',exact:true}).click();
   return dialog;
  }
  const g=await scenario(null,390);
  await g.p.locator('#docsContactGuest').click();
  const gf=await fill(g.p,'اقتراح من زائر');
  await gf.getByRole('status').getByText(/النص ما زال موجودًا/).waitFor();
  assert.equal(await gf.getByLabel('الرسالة',{exact:true}).inputValue(),msg);
  await gf.getByRole('button',{name:'إرسال للإدارة',exact:true}).click();
  await gf.getByRole('status').getByText(/وصلت رسالتك/).waitFor();
  assert.equal(await gf.getByLabel('الرسالة',{exact:true}).inputValue(),'');
  assert.equal(await gf.evaluate(el=>el.getBoundingClientRect().width<=innerWidth),true);
  await g.c.close();
  const m=await scenario('member',390);
  await m.p.locator('#appMain').waitFor();await m.p.locator('#docsFixedMenu summary').click();
  assert.equal(await m.p.locator('#docsGoAdmin').isVisible(),false);
  await m.p.locator('#docsContactMenuButton').click();
  const mf=await fill(m.p,'رسالة من مستخدم');
  await mf.getByRole('status').getByText(/وصلت رسالتك/).waitFor();
  await m.c.close();
  const a=await scenario('owner',820);
  await a.p.locator('#appMain').waitFor();await a.p.locator('#docsFixedMenu summary').click();await a.p.locator('#docsGoAdmin').click();
  await a.p.locator('[data-admin-tab=contact]').click();
  const list=a.p.locator('#docsContactList'),detail=a.p.locator('#docsContactDetails');
  await list.getByRole('button',{name:'اقتراح من زائر',exact:true}).click();
  await detail.getByText(msg,{exact:true}).waitFor();
  await detail.getByText(/guest@example.invalid/).waitFor();
  assert.equal(await detail.locator('.docs-contact-message').evaluate(el=>el.childElementCount),0);
  await a.p.locator('[data-admin-tab=contact]').getByText('رسائل الموقع (1)',{exact:true}).waitFor();
  await detail.getByRole('button',{name:'أرشفة',exact:true}).click();
  await list.getByRole('button',{name:'اقتراح من زائر',exact:true}).waitFor({state:'hidden'});
  await a.p.locator('#docsContactFolder').selectOption('archived');
  await list.getByRole('button',{name:'اقتراح من زائر',exact:true}).click();
  await detail.getByRole('button',{name:'إعادة إلى الوارد',exact:true}).click();
  await list.getByRole('button',{name:'اقتراح من زائر',exact:true}).waitFor({state:'hidden'});
  await a.c.close();
 }finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r))}
});
