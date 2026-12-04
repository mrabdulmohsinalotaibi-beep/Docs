// Export readable account data as a standards-based XLSX without external requests.
const encoder=new TextEncoder(), mediaType='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const XML='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg='http://schemas.openxmlformats.org/package/2006/relationships';
const secrets=/(?:password|passphrase|credential|secret|token|cookie|authorization|private[_-]?key|session|cipher|crypto|verifier|nonce|salt)/i;
const binary=/(?:^|[_-])(?:binary|bytes|blob|base64|filedata|dataurl|signatureurl|thumbnail)(?:$|[_-])/i;
const binaryValue=/^(?:data:|blob:)/i;
const pathLabel=(a,b)=>a?a+' / '+b:String(b);
const markup=value=>(String(value).toWellFormed?.()??String(value).replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g,'�')).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'�').replace(/_x([\da-f]{4})_/gi,'_x005F_x$1_').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const header=['رقم الصف','الحقل','القيمة','جزء القيمة'];
const summaryHeader=['رقم الصف','المعرّف','العنوان','التصنيف','التاريخ','الحالة','مرتبط بطالب'];
const arr=v=>Array.isArray(v)?v:[];
const reviewStatus=v=>['مسودة','مكتمل','معتمد','قيد التنفيذ','مؤرشف'].find(x=>v===x)||'غير محددة';
const reviewRow=(d,i)=>[i+1,reviewStatus(d?.status),Boolean(d?.studentKey||d?.studentName||d?.student_key)?'نعم':'لا',Object.values(d?.fields&&typeof d.fields==='object'?d.fields:{}).filter(v=>typeof v==='string'?v.trim():v!=null).length,arr(d?.photos).length+arr(d?.attachments).length];
const reviewHeader=['رقم الصف','الحالة','مرتبط بطالب','الحقول المعبأة','عدد المرفقات المسجلة'];
const scalar=(...values)=>values.find(v=>typeof v==='number'||(typeof v==='string'&&!binaryValue.test(v)&&v))??'';
const pages=(rows)=>{const tabs=[];for(let i=0;i<rows.length;i+=200000)tabs.push(rows.slice(i,i+200000));return tabs.length?tabs:[[]]};
const pushText=(rows,i,path,value)=>{
 const s=String(value);let part=1;
 if(!s){rows.push([i,path,'','']);return;}
 for(let p=0;p<s.length;){
  let end=Math.min(p+30000,s.length);
  if(end<s.length&&/[\ud800-\udbff]/.test(s[end-1]))end--;
  rows.push([i,path,s.slice(p,end),s.length>30000?part++:'']);p=end;
 }
};
function flatten(rows,i,path,value,trail=[]){
 if(trail.length>64)throw Error('بيانات متداخلة بعمق غير مدعوم؛ لم يُنزّل ملف ناقص.');
 if(value==null){pushText(rows,i,path,value===null?'null':'');return;}
 if(typeof value!=='object'){
  if(typeof value==='string'&&binaryValue.test(value))pushText(rows,i,path,'[مرفق أو توقيع محفوظ خارج الجدول]');
  else pushText(rows,i,path,value);return;
 }
 if(value instanceof Blob||value instanceof ArrayBuffer||ArrayBuffer.isView(value)){
  pushText(rows,i,path,'[ملف ثنائي خارج الجدول]');return;
 }
 const parts=Object.entries(value);
 if(!parts.length){pushText(rows,i,path,Array.isArray(value)?'[]':'{}');return;}
 for(const [k,v] of parts){
  if(secrets.test(k))continue;
  if(binary.test(k)&&typeof v==='string'){pushText(rows,i,pathLabel(path,k),'[ملف ثنائي خارج الجدول]');continue;}
  flatten(rows,i,pathLabel(path,Array.isArray(value)?Number(k)+1:k),v,[...trail,k]);
 }
}
export function buildAccountExcelSheets(snapshot,{mode='private'}={}){
 if(mode!=='private'&&mode!=='review')throw Error('خيار تصدير غير معروف.');
 const safe=mode==='review';
 const intro=[['البند','التوضيح'],['نوع التصدير',safe?'مراجعة دون محتوى شخصي':'نسخة Excel خاصة؛ قد تحتوي معلومات طلاب وأولياء أمور. لا تشارك الملف.'],['وقت التصدير',snapshot.createdAt||''],['النطاق','نسخة قراءة فقط من بيانات الحساب الموجودة في هذا المتصفح. لا تجلب أو ترفع بيانات.'],['اكتمال الجداول المنقولة',`${snapshot.completedTables??0} من ${snapshot.totalTables??0} حسب حالة النقل المحلية؛ ليس ضمانًا بأن البيانات السحابية حديثة.`],['المرفقات','لا يتضمن Excel ملفات المرفقات أو الصور والتوقيعات نفسها. استخدم النسخة المشفرة للاستعادة.'],['البيانات المحمية','لا يشمل كلمات المرور والجلسات والمفاتيح، ولا يفك مخازن الحالات المحمية.'],['السجلات المنقولة','قد يتكرر السجل بين أوراق المصادر. الورقة الفارغة تعني عدم توفر صفوف من ذلك المصدر على هذا الجهاز، لا بالضرورة عدم وجودها في الحساب.']];
 const out=[{name:'دليل التصدير',rows:intro}];
 function add(name,columns,rows){pages(rows).forEach((p,i)=>out.push({name:name+(i?' '+(i+1):''),rows:[columns,...p]}));}
 const docs=arr(snapshot.documents);
 const index=docs.map((d,i)=>safe?reviewRow(d,i):[i+1,scalar(d?.id),scalar(d?.title),scalar(d?.kind),scalar(d?.hijriDate,d?.created),scalar(d?.status),Boolean(d?.studentKey||d?.studentName)?'نعم':'لا']);
 add('فهرس المستندات',safe?reviewHeader:summaryHeader,index);
 if(safe){
  const originals=arr(snapshot.snapshots).map(item=>item?.record||item);
  add('فحص الأصول المحفوظة',reviewHeader,originals.map(reviewRow));
 }
 const groups=[['تفاصيل المستندات','documents'],['الأصول المحفوظة','snapshots'],['بيانات الحساب المنقولة','mirrorResponses'],['الرسائل','messages'],['الخطط المحلية','planFiles'],['أثر الحذف','deletions'],['إعدادات مهنية مختارة','profile']];
 for(const [label,key] of groups){
  const items=arr(snapshot[key]);
  intro.push([label,items.length]);
  if(!safe){const rows=[];items.forEach((item,i)=>flatten(rows,i+1,'',item));add(label,header,rows);}
 }
 if(!safe){
  const tables={
   docs_students:'الطلاب',docs_a4_records:'سجلات A4 المنقولة',docs_a4_prepared:'نماذج A4 الجاهزة',
   docs_guidance_entries:'سجلات التوجيه',docs_guidance_links:'روابط سجلات التوجيه',
   docs_student_care:'متابعة الرعاية',docs_care_categories:'تصنيفات الرعاية',
   docs_student_record_edits:'تعديلات سجلات الطلاب',docs_evidence_files:'بيانات الشواهد'
  };
  const buckets=new Map();
  for(const entry of arr(snapshot.mirrorResponses)){
   const match=/[?&]table=([a-z_]+)(?:&|$)/i.exec(entry?.id||'');
   if(!match||!Object.hasOwn(tables,match[1]))continue;
   for(const record of arr(entry?.payload?.rows)){
    if(!record||typeof record!=='object')continue;
    if(!buckets.has(match[1]))buckets.set(match[1],new Map());
    const bucket=buckets.get(match[1]), id=scalar(record.id,record.source_record_id,record.student_key,record.evidence_source_id);
    bucket.set(id!==''?'id:'+id:Symbol(),record);
   }
  }
  for(const [table,label] of Object.entries(tables)){
   const entries=[...(buckets.get(table)?.values()||[])],rows=[];
   entries.forEach((item,i)=>flatten(rows,i+1,'',item));
   add(label,header,rows);
  }
 }
 const files=arr(snapshot.mirrorFiles);
 intro.push(['ملفات المرفقات المنقولة',files.length]);
 if(!safe)add('فهرس ملفات المرفقات',['رقم الصف','معرّف','الاسم','النوع','الحجم بالبايت'],files.map((f,i)=>[i+1,scalar(f?.id),scalar(f?.name,f?.fileName,f?.file_name),scalar(f?.mime,f?.type,f?.blob?.type),scalar(f?.size,f?.blob?.size)]));
 return out;
}
const checksumTable=Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=i&1?0xedb88320^(i>>>1):i>>>1;return i>>>0;});
const checksum=bytes=>{let crc=0xffffffff;for(const b of bytes)crc=checksumTable[(crc^b)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;};
const headerBytes=(len,words)=>{const bytes=new Uint8Array(len),v=new DataView(bytes.buffer);for(const [at,x,bits] of words)v[bits===16?'setUint16':'setUint32'](at,x,true);return bytes;};
const limit=100*1024*1024;
function zip(entries){
 const parts=[],directory=[];let offset=0,central=0;
 if(entries.length>65535)throw Error('عدد أوراق Excel أكبر من الحد المسموح.');
 for(const [file,data] of entries){
  const n=encoder.encode(file),bytes=encoder.encode(data),crc=checksum(bytes);
  if(offset+bytes.length>limit)throw Error('ملف Excel أكبر من حد الجهاز؛ لم يُحفظ ملف ناقص.');
  const local=headerBytes(30,[[0,0x04034b50],[4,20,16],[14,crc],[18,bytes.length],[22,bytes.length],[26,n.length,16]]);
  const entry=headerBytes(46,[[0,0x02014b50],[4,20,16],[6,20,16],[16,crc],[20,bytes.length],[24,bytes.length],[28,n.length,16],[42,offset]]);
  parts.push(local,n,bytes);directory.push(entry,n);offset+=local.length+n.length+bytes.length;central+=entry.length+n.length;
 }
 return new Blob([...parts,...directory,headerBytes(22,[[0,0x06054b50],[8,entries.length,16],[10,entries.length,16],[12,central],[16,offset]])],{type:mediaType});
}
export function buildAccountXlsx(snapshot,options){
 const sheets=buildAccountExcelSheets(snapshot,options), entries=[];
 const names=sheets.map((s,i)=>'<sheet name="'+markup(s.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('');
 const links=sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('');
 entries.push(['[Content_Types].xml',XML+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>']);
 entries.push(['_rels/.rels',XML+'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>'],['xl/workbook.xml',XML+'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets>'+names+'</sheets></workbook>'],['xl/_rels/workbook.xml.rels',XML+'<Relationships xmlns="'+pkg+'">'+links+'</Relationships>']);
 let size=0;
 sheets.forEach((sheet,i)=>{
  // Explicit text cells keep formula-like user data literal and preserve leading zeroes.
  const rows=sheet.rows.map((row,r)=>'<row r="'+(r+1)+'">'+row.map((cell,c)=>'<c r="'+String.fromCharCode(65+c)+(r+1)+'" t="inlineStr"><is><t xml:space="preserve">'+markup(String(cell??'').slice(0,32766))+'</t></is></c>').join('')+'</row>').join('');
  size+=rows.length;if(size>limit)throw Error('الحجم أكبر من حد ملف Excel المتاح على هذا الجهاز.');
  entries.push(['xl/worksheets/sheet'+(i+1)+'.xml',XML+'<worksheet xmlns="'+ns+'"><sheetViews><sheetView workbookViewId="0" rightToLeft="1"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>'+rows+'</sheetData></worksheet>']);
 });
 return zip(entries);
}
