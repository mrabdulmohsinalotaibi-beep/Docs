import {test} from 'node:test';
import assert from 'node:assert/strict';
import {behaviorPdfColumns,behaviorPdfDate,behaviorPdfMatches,behaviorPdfPage} from '../src/behavior-pdf-import.mjs';

const OPS={constructPath:91,fill:22,endPath:28};
function report(){
 const edges=Array.from({length:13},(_,i)=>20+30*i);
 const rect=(op,x,y,w,h)=>[op,[[0,x,y,1,x+w,y,1,x+w,y+h,1,x,y+h,4]]];
 const paths=[rect(OPS.endPath,0,0,400,210),
  ...edges.map(x=>rect(OPS.fill,x,100,.2,50)),
  ...[100,125,150].map(y=>rect(OPS.fill,20,y,360,.2))];
 const rows=['١','طالب اختباري','الأول المتوسط','١','إيجابي','','وصف اختباري','','','١٤٤٨-٠٦-\n٢٠','',''];
 const cell=(text,column,y)=>text.split('\n').map((str,n)=>({str,width:17,height:6,transform:[1,0,0,1,edges[11-column]+4,y-7*n]}));
 const headers=behaviorPdfColumns.map(([,v])=>v).map(v=>v==='التاريخ'?'التاریخ':v);
 return {content:[...headers.flatMap((v,i)=>cell(v,i,139)),...rows.flatMap((v,i)=>cell(v,i,112))],ops:{fnArray:paths.map(()=>OPS.constructPath),argsArray:paths}};
}

test('behavior report ignores non-painted page clipping and accepts the export header glyph variant',()=>{
 const {content,ops}=report();
 const rows=behaviorPdfPage(content,ops,OPS);
 assert.equal(rows.length,1);
 assert.equal(rows[0].description,'وصف اختباري');
 assert.equal(behaviorPdfDate(rows[0].date,s=>s),'1448/06/20');
 const repl=content.map(i=>i.str==='التاریخ'?{...i,str:'حقل مختلف'}:i);
 assert.throws(()=>behaviorPdfPage(repl,ops,OPS),/أعمدة كشف السلوك/);
});

test('behavior date permits wrapping adjacent to separators only, and matching still requires exact class',()=>{
 assert.equal(behaviorPdfDate('١٤٤٨-٠٦-\n٢٠',s=>s),'1448/06/20');
 assert.equal(behaviorPdfDate('١٤\n٤٨-٠٦-٢٠',s=>s),'');
 assert.equal(behaviorPdfDate('١٤٤٨-٠٦-٢٠ تاريخ إضافي',s=>s),'');
 const row={name:'طالب افتراضي',grade:'الأول المتوسط',classroom:'١'};
 assert.deepEqual(behaviorPdfMatches(row,[{...row,key:'a',name:'طالب افتراضی'},{...row,key:'b',classroom:'٢'}]).map(s=>s.key),['a']);
});

test('behavior PDF falls back to known header positions without drawn borders',()=>{
 const {content}=report();const view=[0,0,400,210];
 const rows=behaviorPdfPage(content,null,OPS,view);
 assert.equal(rows.length,1);
 assert.equal(rows[0].name,'طالب اختباري');
 assert.equal(rows[0].classroom,'١');
 assert.equal(rows[0].description,'وصف اختباري');
 assert.equal(behaviorPdfDate(rows[0].date,s=>s),'1448/06/20');
 // A crossing fragment or unanchored row cannot slip into the wrong draft.
 const wrong=content.map(c=>c.str==='وصف اختباري'?{...c,width:66}:c);
 assert.throws(()=>behaviorPdfPage(wrong,null,OPS,view),/أعمدة كشف السلوك/);
 const noSerial=content.filter(c=>c.str!=='١'||c.transform[4]<340);
 assert.throws(()=>behaviorPdfPage(noSerial,null,OPS,view),/أعمدة كشف السلوك/);
});

test('borderless behavior report detects wrapped headers and keeps two rows distinct',()=>{
 const {content}=report();const view=[0,0,400,210];
 const first=content.filter(c=>c.transform[5]<120);
 const header=content.filter(c=>c.transform[5]>=120).flatMap(c=>{
  if(c.str!=='نوع السلوك')return [c];
  const [a,b]=c.str.split(' '),next=c.transform.slice();next[5]-=7;
  return [{...c,str:a},{...c,str:b,transform:next}];
 });
 const second=first.map(c=>{
  const transform=c.transform.slice();transform[5]-=26;
  return {...c,transform,str:c.str==='١'&&transform[4]>340?'٢':c.str==='طالب اختباري'?'طالب تجريبي':c.str};
 });
 const rows=behaviorPdfPage([...header,...first,...second],null,OPS,view);
 assert.deepEqual(rows.map(r=>[r.serial,r.name]),[['١','طالب اختباري'],['٢','طالب تجريبي']]);
});

test('the actual synthetic PDF extracts identical fields with and without a grid',async()=>{
 const {mkdtemp,readFile,rm,writeFile}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os'),{join}=await import('node:path'),{pathToFileURL}=await import('node:url'),{gunzipSync}=await import('node:zlib');
 const dir=await mkdtemp(join(tmpdir(),'docs-pdf-layout-'));
 const hadMatrix=Object.hasOwn(globalThis,'DOMMatrix');
 if(!hadMatrix)globalThis.DOMMatrix=class DOMMatrix {};
 let task;
 try{
  for(const name of ['pdf.min.mjs','pdf.worker.min.mjs']){
   await writeFile(join(dir,name),gunzipSync(await readFile(new URL('../vendor/pdfjs/'+name+'.gz',import.meta.url))));
  }
  const pdf=await import(pathToFileURL(join(dir,'pdf.min.mjs')).href);
  pdf.GlobalWorkerOptions.workerSrc=pathToFileURL(join(dir,'pdf.worker.min.mjs')).href;
  task=pdf.getDocument({data:new Uint8Array(await readFile(new URL('./fixtures/behavior/synthetic-report.pdf',import.meta.url))),useWasm:false,disableFontFace:true});
  const doc=await task.promise,page=await doc.getPage(1),content=await page.getTextContent({disableNormalization:true});
  const operations=await page.getOperatorList();
  const boxed=behaviorPdfPage(content.items,operations,pdf.OPS,page.view);
  assert.equal(boxed.length,3);
  assert.deepEqual(behaviorPdfPage(content.items,null,pdf.OPS,page.view),boxed);
  await task.destroy();
  task=pdf.getDocument({data:new Uint8Array(await readFile(new URL('./fixtures/behavior/synthetic-borderless.pdf',import.meta.url))),useWasm:false,disableFontFace:true});
  const plainPage=await (await task.promise).getPage(1);
  const [plainContent,plainOps]=await Promise.all([plainPage.getTextContent({disableNormalization:true}),plainPage.getOperatorList()]);
  assert.ok(!plainOps.fnArray.includes(pdf.OPS.constructPath),'fixture must not contain drawn geometry');
  assert.deepEqual(behaviorPdfPage(plainContent.items,plainOps,pdf.OPS,plainPage.view),boxed);
 }finally{
  await task?.destroy();
  if(!hadMatrix)delete globalThis.DOMMatrix;
  await rm(dir,{recursive:true,force:true});
 }
});
test('behavior report rejects an incomplete second row rather than returning only the first',()=>{
 const {content,ops}=report();
 const edges=Array.from({length:13},(_,i)=>20+30*i);
 const rect=(x,y,w,h)=>[OPS.fill,[[0,x,y,1,x+w,y,1,x+w,y+h,1,x,y+h,4]]];
 const extra=[rect(20,75,360,.2),...edges.filter((_,i)=>i!==5).map(x=>rect(x,75,.2,25))];
 ops.fnArray.push(...extra.map(()=>OPS.constructPath));ops.argsArray.push(...extra);
 const cells=['٢','طالب افتراضي آخر','الأول المتوسط','١','إيجابي','','وصف اختباري','','','١٤٤٨/٠٦/٢٠','',''];
 content.push(...cells.map((str,i)=>({str,width:17,height:6,transform:[1,0,0,1,edges[11-i]+4,87]})));
 assert.throws(()=>behaviorPdfPage(content,ops,OPS),/حدود غير مكتملة/);
});
