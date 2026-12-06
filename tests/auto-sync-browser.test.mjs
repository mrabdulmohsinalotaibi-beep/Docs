import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {chromium,webkit} from 'playwright-core';
import worker from '../worker.js';

test('three signed-in devices exchange local records automatically and reconnect without propagating trash',{timeout:100000},async()=>{
 const db=new DatabaseSync(':memory:');
 db.exec(await readFile(new URL('../migrations/device-sync-signaling.sql',import.meta.url),'utf8'));
 const d1={prepare(query){return{bind(...args){const st=db.prepare(query.replace(/\?\d+/g,'?'));const ordered=[...query.matchAll(/\?(\d+)/g)].map(m=>args[Number(m[1])-1]);return{all:async()=>({results:st.all(...ordered)}),first:async()=>st.get(...ordered),run:async()=>({meta:st.run(...ordered)})}}}}};
 const owner='usr_three_sync_fixture',foreign='usr_other_sync_fixture',sessions=new Map(), relayPayloads=[],relayStates=[];
 const tokens=await Promise.all([owner,foreign].map(async (id,i)=>{
  const token='dsk_'+String(i+1).repeat(64);
  sessions.set('session:'+Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex'),{user:{id}});
  return token;
 }));
 const env={DOCS_DB:d1,DOCS_AUTH_KV:{get:async id=>sessions.get(id),list(){throw Error('sync must not list')}}};
 const server=createServer(async(req,res)=>{
  try{
   const origin='http://'+req.headers.host;
   if(req.url.startsWith('/fixture')){
    res.writeHead(200,{'content-type':'text/html','cache-control':'no-store'});
    res.end('<!doctype html><title>sync fixture</title><output id="status"></output><script>window.addEventListener("docs:peer-status",event=>document.querySelector("#status").textContent=event.detail.state+":"+event.detail.message);</script><script src="/auto-sync.js"></script>');return;
   }
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const body=Buffer.concat(chunks);
   const isFixture=req.headers.cookie?.includes('test_other=1');
   const headers=new Headers(req.headers);if(req.url==='/api/device-sync'){relayPayloads.push(body.toString());headers.set('cookie','__Host-athat_docs_session='+tokens[isFixture?1:0]);}
   const response=await worker.fetch(new Request(origin+req.url,{method:req.method,headers,...(body.length?{body}:{})}),env);
   let data=Buffer.from(await response.arrayBuffer());
   if(req.url==='/api/device-sync'){
    const call=JSON.parse(body.toString()),result=JSON.parse(data.toString());
    relayStates.push([call.device.at(-1),call.type||call.action,response.status,result.code,result.messages?.length,call.sdp?.split('a=candidate:').length-1]);
   }
   // Keep the genuine WebRTC client on the loopback test network; don't query external STUN in tests.
   if(req.url==='/auto-sync.js')data=Buffer.from(data.toString().replace("iceServers:[{urls:'stun:stun.l.google.com:19302'}]","iceServers:[]").replace('setTimeout(()=>tick(epoch),delay)','setTimeout(()=>tick(epoch),Math.min(delay,700))'));
   res.writeHead(response.status,Object.fromEntries(response.headers));res.end(data);
  }catch(err){res.statusCode=500;res.end('fixture failed: '+err.message);}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+server.address().port;
 const native=process.env.DOCS_NATIVE_RTC_TEST==='1',fixturePages=new Map(),delivery=new Map();
 function pageOf(id){return fixturePages.get(Number(id.split('-')[0]));}
 function deliver(id,action,packet){
  const page=pageOf(id);if(!page||page.isClosed())return Promise.resolve();
  return page.evaluate(({id,action,packet})=>{window.fixtureReceive?.(id,action,packet)}, {id,action,packet});
 }
 let browser;
 try{
  browser=process.env.DOCS_BROWSER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox','--disable-dev-shm-usage','--disable-features=WebRtcHideLocalIpsWithMdns','--allow-loopback-in-peer-connection']});
  const devices=await Promise.all([1,2,3,4].map(async num=>{
   const context=await browser.newContext({serviceWorkers:'block'});
   if(num===4)await context.addCookies([{name:'test_other',value:'1',url}]);
   await context.addInitScript(({num,native})=>{
    Object.defineProperty(document,'visibilityState',{get:()=> 'visible'});
    if(!native){
     let online=true;Object.defineProperty(navigator,'onLine',{get:()=>online});
     window.fixtureOnline=value=>{online=value;window.dispatchEvent(new Event(value?'online':'offline'));};
    }
    if(native){
     window.fixturePC=[];const Real=window.RTCPeerConnection;
     window.RTCPeerConnection=class extends Real{constructor(...args){super(...args);window.fixturePC.push(this);}};
    }else{
     // Cloud test sandboxes may provide no UDP ICE candidates. Simulate only the DataChannel
     // transport; all account auth, D1 signaling, client timers, data frames and IndexedDB are real.
     const locals=new Map();let counter=0;
     window.fixtureReceive=(id,action,payload)=>{
      const c=locals.get(id)?.channel;if(!c)return;
      if(action==='ready')c.readyState='open';
      if(action==='open'&&c.readyState==='open')c.onopen?.();
      if(action==='data'&&c.readyState==='open')c.onmessage?.({data:payload});
      if(action==='close'&&c.readyState!=='closed'){c.readyState='closed';c.onclose?.();}
     };
     window.RTCPeerConnection=class extends EventTarget{
      constructor(){super();this.id=num+'-'+(++counter);this.iceGatheringState='complete';this.signalingState='stable';this.connectionState='new';locals.set(this.id,this);}
      createDataChannel(label){
       const pc=this;this.channel={label,readyState:'connecting',bufferedAmount:0,send(data){void window.fixtureLink('data',pc.id,pc.other,data);},close(){
        if(this.readyState==='closed')return;this.readyState='closed';this.onclose?.();if(pc.other)void window.fixtureLink('close',pc.id,pc.other);
       }};return this.channel;
      }
      packet(type){return {type,sdp:'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=x-fixture:'+this.id+'\r\n'};}
      async createOffer(){return this.packet('offer')}
      async createAnswer(){return this.packet('answer')}
      async setLocalDescription(d){this.localDescription=d;this.signalingState=d.type==='offer'?'have-local-offer':'stable'}
      async setRemoteDescription(d){
       this.remoteDescription=d;this.other=d.sdp.match(/a=x-fixture:([0-9-]+)/)[1];
       if(d.type==='offer'){this.signalingState='have-remote-offer';this.ondatachannel?.({channel:this.createDataChannel('docs-auto')})}
       else{this.signalingState='stable';this.connectionState='connected';await window.fixtureLink('connect',this.id,this.other);}
      }
      close(){this.connectionState='closed';this.channel?.close();locals.delete(this.id)}
     };
    }

    localStorage.setItem('athat-docs-auto-device-v1','dev_'+String(num).repeat(32));
   },{num,native});
   const page=await context.newPage();fixturePages.set(num,page);
   if(!native)await page.exposeFunction('fixtureLink',async(action,from,to,data)=>{
    if(action==='connect'){
     await Promise.all([deliver(from,'ready'),deliver(to,'ready')]);
     await Promise.all([deliver(from,'open'),deliver(to,'open')]);return;
    }
    const route=from+'>'+to;
    const next=(delivery.get(route)||Promise.resolve()).catch(()=>{}).then(()=>deliver(to,action,data));
    delivery.set(route,next);await next;
   });
   await page.goto(url+'/fixture');
   const account=num===4?foreign:owner;
   await page.evaluate(async({account,num})=>{
    const db=await new Promise((ok,no)=>{
     const q=indexedDB.open('athat-docs-unified-v2-'+account,3);
     q.onupgradeneeded=()=>{for(const name of ['documents','deletions','cloudSnapshots'])q.result.createObjectStore(name,{keyPath:'id'})};
     q.onerror=()=>no(q.error);q.onsuccess=()=>ok(q.result);
    });
    await new Promise((ok,no)=>{const tx=db.transaction('documents','readwrite');tx.objectStore('documents').put({id:'fixture-'+num,title:'private-marker-'+num});tx.oncomplete=ok;tx.onabort=()=>no(tx.error)});
    db.close();document.dispatchEvent(new CustomEvent('athat-docs-login',{detail:{userId:account}}));
   },{account,num});
   return {context,page,account};
  }));
  const ids=(d)=>d.page.evaluate(async account=>new Promise((ok,no)=>{const q=indexedDB.open('athat-docs-unified-v2-'+account,3);q.onerror=()=>no(q.error);q.onsuccess=()=>{const r=q.result.transaction('documents').objectStore('documents').getAllKeys();r.onerror=()=>no(r.error);r.onsuccess=()=>{q.result.close();ok(r.result)}}}),d.account);
  const same=devices.slice(0,3);
  try{await Promise.all(same.map(d=>d.page.getByText(/^green:/).waitFor({timeout:30000})));}catch(error){
   throw new Error(JSON.stringify({statuses:await Promise.all(devices.map(d=>d.page.locator('#status').textContent())),presence:db.prepare('SELECT COUNT(*) n FROM docs_sync_presence').get(),signals:db.prepare('SELECT kind,COUNT(*) n FROM docs_sync_signals GROUP BY kind').all(),signalsIO:relayStates.filter(x=>x[1]!=='poll').slice(-24),rtc:await Promise.all(devices.map(d=>d.page.evaluate(()=>(window.fixturePC||[]).map(p=>[p.connectionState,p.iceConnectionState,p.iceGatheringState,p.signalingState,(p.localDescription?.sdp.match(/a=candidate:/g)||[]).length,(p.remoteDescription?.sdp.match(/a=candidate:/g)||[]).length]))))}),{cause:error});
  }
  await Promise.all(same.map(d=>d.page.waitForFunction(async owner=>await new Promise(ok=>{const q=indexedDB.open('athat-docs-unified-v2-'+owner,3);q.onsuccess=()=>{const k=q.result.transaction('documents').objectStore('documents').count();k.onsuccess=()=>{q.result.close();ok(k.result===3)}}}),owner,{timeout:45000})));
  assert.deepEqual(await ids(devices[3]),['fixture-4']);
  if(native)await same[0].context.setOffline(true);else await same[0].page.evaluate(()=>window.fixtureOnline(false));
  await same[0].page.getByText(/بانتظار الإنترنت/).waitFor();
  await same[1].page.evaluate(owner=>new Promise((ok,no)=>{
   const q=indexedDB.open('athat-docs-unified-v2-'+owner,3);
   q.onsuccess=()=>{const db=q.result,tx=db.transaction(['documents','cloudSnapshots'],'readwrite');const doc=tx.objectStore('documents'),trash=tx.objectStore('cloudSnapshots');
    const r=doc.get('fixture-1');r.onsuccess=()=>{trash.put({id:'work-table-trash-local:fixture-1',kind:'work-table-local-trash',owner,record:r.result});doc.delete('fixture-1');doc.put({id:'fixture-new',title:'private-marker-new'});};
    tx.oncomplete=()=>{db.close();ok()};tx.onabort=()=>no(tx.error);
   };
  }),owner);
  if(native)await same[0].context.setOffline(false);else await same[0].page.evaluate(()=>window.fixtureOnline(true));
  await same[0].page.waitForFunction(async owner=>await new Promise(ok=>{const q=indexedDB.open('athat-docs-unified-v2-'+owner,3);q.onsuccess=()=>{const k=q.result.transaction('documents').objectStore('documents').get('fixture-new');k.onsuccess=()=>{q.result.close();ok(Boolean(k.result))}}}),owner,{timeout:45000});
  assert.ok((await ids(same[0])).includes('fixture-1'),'another device retains its copy');
  assert.ok(!(await ids(same[1])).includes('fixture-1'),'incoming sync does not recreate an item in device trash');
  assert.ok(relayPayloads.some(x=>x.includes('"sdp"')));
  assert.ok(relayPayloads.every(x=>!x.includes('private-marker')));
 }finally{
  if(browser)await browser.close();
  await new Promise(resolve=>server.close(resolve));db.close();
 }
});
