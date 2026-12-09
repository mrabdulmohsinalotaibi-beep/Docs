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
 assert.throws(()=>behaviorPdfPage(repl,ops,OPS),/حدود كشف السلوك/);
});

test('behavior date permits wrapping adjacent to separators only, and matching still requires exact class',()=>{
 assert.equal(behaviorPdfDate('١٤٤٨-٠٦-\n٢٠',s=>s),'1448/06/20');
 assert.equal(behaviorPdfDate('١٤\n٤٨-٠٦-٢٠',s=>s),'');
 assert.equal(behaviorPdfDate('١٤٤٨-٠٦-٢٠ تاريخ إضافي',s=>s),'');
 const row={name:'طالب افتراضي',grade:'الأول المتوسط',classroom:'١'};
 assert.deepEqual(behaviorPdfMatches(row,[{...row,key:'a',name:'طالب افتراضی'},{...row,key:'b',classroom:'٢'}]).map(s=>s.key),['a']);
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
