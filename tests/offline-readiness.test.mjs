import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Script,runInNewContext} from 'node:vm';
import {inflateSync} from 'node:zlib';
const worker=readFileSync(new URL('../worker.js',import.meta.url),'utf8');
const match=worker.match(/if\(path==="\/sw\.js"\)return new Response\(("(?:\\.|[^"\\])*"),\{headers:/);
assert.ok(match,'Embedded Service Worker source exists');
const sw=JSON.parse(match[1]);
const page=JSON.parse(worker.match(/^const PAGE=("(?:\\.|[^"\\])*");/)[1]);
test('offline shell installs only when all executable assets are cached',()=>{
 assert.match(sw,/const CACHE_NAME='athat-docs-shell-v77';/);
 assert.doesNotMatch(sw,/const CACHE_NAME='athat-docs-shell-v47';/);
 for(const asset of ['/brand.svg?v=24','/brand-copper.png?v=27','/app-icon.svg?v=27','/pwa-icon-192.png?v=27','/pwa-icon-512.png?v=27','/icon.png?v=27','/share-logo.png?v=27']) assert.ok(sw.includes(asset), 'Offline brand asset missing: '+asset);
 assert.match(sw,/OFFLINE_CORE_MISSING/);
 assert.match(sw,/Promise\.all\(\['\/', '\/peer-sync\.js', '\/auto-sync\.js'\]/);
 assert.match(sw,/url\.pathname\.startsWith\('\/api\/'\)/);
 assert.doesNotThrow(()=>new Script(sw));
});
test('offline setup requires authenticated password and same verified account',()=>{
 assert.match(worker,/path==="\/api\/auth\/verify-device-password"/);
 assert.match(worker,/docsVerifyDestructivePassword\(request,env,"device"\)/);
 assert.match(worker,/purpose==="device"&&docsEmail\(data\.email\)!==docsEmail\(user\.loginIdentifier\)/);
 assert.match(worker,/device-unlock-verify:/);
 assert.match(page,/docsOfflineAccessCard/);
 assert.match(page,/docsAuth\('verify-device-password',\{password,email\}\)/);
 assert.match(page,/docsOfflineShellReady/);
});
test('home counts persisted original and local derived record only once',()=>{
 assert.match(page,/unique\.add\('a4:'\+String\(document\.sourceA4\)\)/);
 assert.match(page,/unique\.add\('a4:'\+id\)/);
 assert.doesNotMatch(page,/docs\.length\+keys\.size/);
});

test('explicit update link checks service worker without clearing local data or forcing reload',()=>{assert.match(page,/searchParams\.get\('update'\)==='1'/);assert.match(page,/await registration\.update\(\)/);assert.match(page,/addEventListener\('online',\(\)=>check\(true\)\)/);assert.match(page,/pending\.state==='activated'/);});

test('PWA manifest and service worker are permitted by restrictive application CSP',async()=>{const {default:app}=await import('data:text/javascript;base64,'+Buffer.from(worker).toString('base64'));const base='https://docs.athat.app';const home=await app.fetch(new Request(base+'/'),{});assert.equal(home.status,200);const csp=home.headers.get('content-security-policy');assert.match(csp,/default-src 'none'/);assert.match(csp,/manifest-src 'self'/);assert.match(csp,/worker-src 'self'/);const manifest=await app.fetch(new Request(base+'/manifest.webmanifest?v=19'),{});assert.equal(manifest.status,200);assert.match(manifest.headers.get('content-type'),/application\/manifest\+json/);const data=await manifest.json();assert.equal(data.theme_color,'#fbf6ee');assert.equal(data.background_color,'#fbf6ee');assert.equal(data.id,'/');assert.equal(data.start_url,'/');assert.equal(data.display,'standalone');for(const size of [192,512]){const icon=data.icons.find(i=>i.sizes===size+'x'+size);assert.ok(icon);const response=await app.fetch(new Request(base+icon.src),{});assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'image/png');const png=Buffer.from(await response.arrayBuffer());assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(png.readUInt32BE(16),size);assert.equal(png.readUInt32BE(20),size);}});

test('legacy manifest URLs serve the same updated metadata and maskable icons keep all artwork safe',async()=>{
 const {default:app}=await import('data:text/javascript;base64,'+Buffer.from(worker).toString('base64'));
 const base='https://docs.athat.app';
 const current=await (await app.fetch(new Request(base+'/manifest.webmanifest'),{})).json();
 for(const suffix of ['?v=14','?v=17','?v=18','?v=19','?v=21'])assert.deepEqual(await (await app.fetch(new Request(base+'/manifest.webmanifest'+suffix),{})).json(),current);
 assert.match(sw,/const installAsset=/);
 assert.match(sw,/fetch\(request,\{cache:'no-store'\}\)/);
 assert.match(page,/href="\/manifest\.webmanifest"/);
 for(const size of [192,512]){
  const icon=current.icons.find(i=>i.sizes===size+'x'+size&&i.purpose==='maskable');
  assert.ok(icon);
  const response=await app.fetch(new Request(base+icon.src),{});
  assert.equal(response.status,200);
  assert.match(response.headers.get('cache-control'),/no-cache/);
  const png=Buffer.from(await response.arrayBuffer());
  assert.equal(png.readUInt32BE(16),size);
  assert.equal(png.readUInt32BE(20),size);
  const chunks=[];for(let p=8;p<png.length;){const n=png.readUInt32BE(p);if(png.toString('ascii',p+4,p+8)==='IDAT')chunks.push(png.subarray(p+8,p+8+n));p+=12+n}
  const filtered=inflateSync(Buffer.concat(chunks)),stride=size*4+1,pixels=Buffer.alloc(filtered.length);let artwork=0;
  const paeth=(a,b,c)=>{const p=a+b-c,da=Math.abs(p-a),db=Math.abs(p-b),dc=Math.abs(p-c);return da<=db&&da<=dc?a:db<=dc?b:c};
  for(let y=0;y<size;y++){const start=y*stride,filter=filtered[start];assert.ok(filter<=4);
   for(let j=1;j<stride;j++){const i=start+j,a=j>4?pixels[i-4]:0,b=y?pixels[i-stride]:0,c=y&&j>4?pixels[i-stride-4]:0;
    pixels[i]=(filtered[i]+[0,a,b,(a+b)>>1,paeth(a,b,c)][filter])&255;
   }
  }
  for(let y=0;y<size;y++){const row=y*(size*4+1);for(let x=0;x<size;x++){const p=row+1+x*4;assert.equal(pixels[p+3],255);if(pixels[p]!==255||pixels[p+1]!==255||pixels[p+2]!==255){artwork++;assert.ok(Math.hypot(x+.5-size/2,y+.5-size/2)<=size*.4,'artwork outside Android safe zone')}}}
  assert.ok(artwork>size*size*.02);
 }
});

test('offline manifest is served from the local cache without attempting a network fetch',async()=>{
 const handlers={};let network=0;
 const manifest=new Response(JSON.stringify({name:'Fixture'}),{headers:{'content-type':'application/manifest+json'}});
 const cache={match:async key=>key==='/manifest.webmanifest'?manifest.clone():undefined};
 runInNewContext(sw,{URL,Response,self:{location:{origin:'https://docs.athat.app'},navigator:{onLine:false},addEventListener:(name,fn)=>handlers[name]=fn},caches:{open:async()=>cache},fetch:async()=>{network++;throw Error('offline')}});
 let response;handlers.fetch({request:new Request('https://docs.athat.app/manifest.webmanifest?v=19'),respondWith:promise=>response=promise});
 assert.equal((await response).status,200);assert.equal(network,0);assert.equal((await (await response).json()).name,'Fixture');
});

test('the original uploaded copper logo is served verbatim, independently of the A4 footer',async()=>{
 const {default:app}=await import('data:text/javascript;base64,'+Buffer.from(worker).toString('base64'));
 const base='https://docs.athat.app';
 const original=readFileSync(new URL('../assets/copper/brand.png',import.meta.url));
 const brand=await app.fetch(new Request(base+'/brand-copper.png?v=27'),{});
 assert.equal(brand.headers.get('content-type'),'image/png');
 assert.deepEqual(Buffer.from(await brand.arrayBuffer()),original);
 assert.match(page,/<img src="\/brand-copper\.png\?v=27"/);
 const icon=await (await app.fetch(new Request(base+'/app-icon.svg?v=27'),{})).text();
 const linked=icon.match(/data:image\/png;base64,([^"]+)/);
 assert.ok(linked);assert.deepEqual(Buffer.from(linked[1],'base64'),readFileSync(new URL('../assets/copper/icon-192.png',import.meta.url)));
 const footer=await (await app.fetch(new Request(base+'/brand.svg?v=24'),{})).text();
 assert.match(footer,/linearGradient/);assert.match(footer,/fill-rule="evenodd"/);assert.doesNotMatch(footer,/<rect/);
 assert.match(page,/const ORIGINAL_ATHAT_A4_FOOTER_LOGO="\/brand\.svg\?v=24"/);
 assert.match(page,/const DOCS_COPPER_A4_FOOTER_LOGO="\/brand-copper\.png\?v=27"/);
 assert.match(page,/siteLogo\.src=location\.origin\+DOCS_COPPER_A4_FOOTER_LOGO/);
});

test('explicit PWA update accepts the deployed manifest theme',()=>{assert.match(page,/manifest\.theme_color!==['"]#fbf6ee['"]/);assert.doesNotMatch(page,/manifest\.theme_color!==['"]#484443['"]/);});

 test('install and update keep the same app identity and expose a user-driven installation control',()=>{assert.ok(page.includes('docsInstallApp'));assert.ok(page.includes('beforeinstallprompt'));assert.ok(page.includes('docsInstallConfirm'));assert.ok(page.includes('href="/?update=1"'));assert.ok(page.includes('docs-complete-brand'));});

 test('public link preview uses the same square brand artwork, without any account-specific data',async()=>{const {default:app}=await import('data:text/javascript;base64,'+Buffer.from(worker).toString('base64'));const base='https://docs.athat.app';const html=await (await app.fetch(new Request(base+'/'),{})).text();assert.ok(html.includes('property="og:image" content="'+base+'/share-logo.png?v=27"'));assert.ok(html.includes('name="twitter:image" content="'+base+'/share-logo.png?v=27"'));const png=Buffer.from(await (await app.fetch(new Request(base+'/share-logo.png?v=27'),{})).arrayBuffer());const icon=Buffer.from(await (await app.fetch(new Request(base+'/pwa-icon-512.png?v=27'),{})).arrayBuffer());assert.equal(png.readUInt32BE(16),512);assert.equal(png.readUInt32BE(20),512);assert.deepEqual(png,icon);});
test('secondary sections navigation uses real canonical records and retains all services',()=>{assert.ok(page.includes("primaryHomeFrame.append(compactHomeGrid)"));assert.ok(page.includes("editorialHome.append(primaryHomeFrame,docsProfessionalQuick)"));assert.ok(page.includes("workspacePages.followup.prepend(editorialSummary)"));assert.ok(page.includes("editorialUtilities.append(mobileRecent,orangeSearch)"));assert.ok(!page.includes('data-editorial="works"'));assert.ok(!page.includes("['مكتبة المستندات','جميع السجلات الأصلية'"));assert.ok(page.includes("docsWorkCenterCounts(originals)"));assert.ok(page.includes("docsOpenOriginalList(b.querySelector('span').textContent"));assert.ok(page.includes("['home','جدول أعمالي']"));assert.ok(page.includes("['المتابعة اليومية','المواعيد والمهام والحالات'"));assert.ok(page.includes('docs-approved-editorial-brand-v24'));assert.ok(page.includes("if(owner!==activeUser)return;docsWorkOpen(row)"));assert.ok(page.includes("editorialSummary.querySelectorAll('strong')"));});
