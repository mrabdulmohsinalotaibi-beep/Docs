// Only selectable text in a ruled, recognized table. No OCR or remote upload.
export const behaviorPdfColumns=Object.freeze([
 ['serial','م'],['name','الاسم'],['grade','الصف'],['classroom','الفصل'],['type','نوع السلوك'],
 ['degree','درجة المخالفة'],['description','الوصف'],['action','الإجراء'],['deduction','الحسم'],
 ['date','التاريخ'],['notes','ملاحظات'],['by','بواسطة']
]);
const bpArabic=/\p{Script=Arabic}/u,bpMark=/^\p{M}+$/u;
const bpText=v=>String(v??'').normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\uFEFF]/g,'').trim();
const bpDigits=v=>bpText(v).replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)-(c<'۰'?0x660:0x6f0)));
const bpCanon=v=>bpDigits(v).replace(/[أإآٱ]/g,'ا').replace(/[ىی]/g,'ي').replace(/[ـ\p{M}]/gu,'').replace(/\s+/g,' ').trim();
const bpHeader=v=>bpCanon(v).replace(/\s/g,'');
const bpRowId=v=>/^\d{1,5}$/.test(bpDigits(v));
const bpProblem='تعذّرت قراءة حدود كشف السلوك أو عناوينه. اختر PDF نصيًا أصليًا بتنسيق الجدول نفسه؛ الصور الممسوحة غير مدعومة.';
const bpMultiply=(a,b)=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
function bpGrid(ops,names){
 const E=[1,0,0,1,0,0],horizontal=[],vertical=[],stack=[];
 let c=E;
 const point=(x,y)=>[c[0]*x+c[2]*y+c[4],c[1]*x+c[3]*y+c[5]];
 const segment=(p,q)=>{
  if(!p||!q)return;
  const [x,y]=p,[a,b]=q;
  if(Math.abs(y-b)<=.35&&Math.abs(x-a)>=8)horizontal.push([(y+b)/2,Math.min(x,a),Math.max(x,a)]);
  if(Math.abs(x-a)<=.35&&Math.abs(y-b)>=8)vertical.push([(x+a)/2,Math.min(y,b),Math.max(y,b)]);
 };
 if(ops.fnArray.length>125000)throw Error('الجدول معقد أكثر من الحد المدعوم.');
 for(let i=0;i<ops.fnArray.length;i++){
  const fn=ops.fnArray[i],a=ops.argsArray[i];
  if(fn===names.save){stack.push(c);continue}
  if(fn===names.restore){c=stack.pop()||E;continue}
  if(fn===names.transform&&a?.length===6){c=bpMultiply(c,a);continue}
  if(fn===names.paintFormXObjectBegin){stack.push(c);if(a?.[0]?.length===6)c=bpMultiply(c,a[0]);continue}
  if(fn===names.paintFormXObjectEnd){c=stack.pop()||E;continue}
  if(fn!==names.constructPath||!a?.[1]?.[0]||(names.endPath!==undefined&&a[0]===names.endPath))continue;
  // Ignore paths ended without painting, such as the page clipping rectangle.
  // PDF.js 6 compiled path ops: move, line, cubic, quadratic, close.
  const path=a[1][0];let last=null,start=null;
  for(let j=0;j<path.length;){
   const code=path[j++];
   if(code===0){start=last=point(path[j++],path[j++]);}
   else if(code===1){const next=point(path[j++],path[j++]);segment(last,next);last=next;}
   else if(code===4){segment(last,start);last=start;}
   else if(code===2||code===3){j+=code===2?4:2;last=point(path[j++],path[j++]);}
   else break;
  }
 }
 return {horizontal,vertical};
}
const bpCluster=(items,tolerance=.85)=>{
 const groups=[];
 for(const item of items.slice().sort((a,b)=>a[0]-b[0])){
  const last=groups.at(-1);
  if(last&&item[0]-last.first<=tolerance)last.items.push(item);
  else groups.push({first:item[0],items:[item]});
 }
 return groups.map(g=>({at:g.items.reduce((n,r)=>n+r[0],0)/g.items.length,segments:g.items}));
};
function bpCoverage(segments,lo,hi){
 let last=lo,total=0;
 for(const [,x,y] of segments.slice().sort((a,b)=>a[1]-b[1])){
  const start=Math.max(last,x,lo),end=Math.min(y,hi);
  if(end>start){total+=end-start;last=end;}
 }
 return total/(hi-lo);
}
function bpJoinLine(items){
 const sorted=items.slice().sort((a,b)=>a.x-b.x||a.order-b.order);
 const arabic=sorted.some(i=>bpArabic.test(i.text.replace(/[٠-٩۰-۹]/g,'')));
 const rtl=arabic?[...sorted].reverse():sorted;
 const parts=[];
 for(let i=0;i<rtl.length;){
  const item=rtl[i],digit=x=>/^[\s\d٠-٩۰-۹A-Za-z/.:+\-–]+$/.test(x.text),ltrBegin=digit(item)&&/[\d٠-٩۰-۹A-Za-z]/.test(item.text);
  if(arabic&&ltrBegin){
   const run=[item];i++;
   while(i<rtl.length&&digit(rtl[i])&&rtl[i].text.trim()&&run.at(-1).x-(rtl[i].x+rtl[i].w)<3)run.push(rtl[i++]);
   parts.push(...run.reverse());
  }else{parts.push(item);i++;}
 }
 let out='',old;
 for(const p of parts){
  const gap=old?(arabic?Math.max(old.x-(p.x+p.w),p.x-(old.x+old.w)):p.x-(old.x+old.w)):0;
  if(old&&gap>Math.max(1.15,Math.min(p.h,old.h)*.12)&&!out.endsWith(' ')&&!/^\s/.test(p.text))out+=' ';
  out+=p.text;old=p;
 }
 return bpText(out).replace(/[ \t]+/g,' ');
}
function bpCell(items){
 return bpCluster(items.filter(i=>i.text&&!bpMark.test(i.text)).map(i=>[i.y,i]),1.6)
 .sort((a,b)=>b.at-a.at).map(g=>bpJoinLine(g.segments.map(i=>i[1]))).filter(Boolean).join('\n');
}
function bpBand(items,edges,top,bottom){
 const row=Array.from({length:12},()=>[]);
 for(const item of items){
  if(item.y>=top-.3||item.y<=bottom+.3)continue;
  const x=item.x+item.w/2;if(x<edges[0]||x>edges.at(-1))continue;
  const col=edges.findIndex((edge,j)=>j>0&&x<edge)-1;
  if(col<0||col>11)continue;
  if(item.text.trim()&&item.w>0&&(item.x<edges[col]-1.2||item.x+item.w>edges[col+1]+1.2))throw Error(bpProblem);
  row[11-col].push(item);
 }
 return row.map(bpCell);
}
export function behaviorPdfPage(content,ops,opNames){
 if(!Array.isArray(content)||content.length>50000)throw Error('عدد النصوص داخل الصفحة أكبر من الحد المدعوم.');
 const items=content.flatMap((i,order)=>{
  if(typeof i.str!=='string'||!i.transform||Math.abs(i.transform[1])>.2||Math.abs(i.transform[2])>.2)return [];
  const x=i.transform[4],y=i.transform[5],w=i.width,h=Math.abs(i.height)||Math.abs(i.transform[3]);
  return [x,y,w,h].every(Number.isFinite)&&w>=0?[{x,y,w,h,order,text:i.str.normalize('NFKC')}]:[];
 });
 const {horizontal,vertical}=bpGrid(ops,opNames);
 const H=bpCluster(horizontal).sort((a,b)=>b.at-a.at),V=bpCluster(vertical);
 if(H.length>1400||V.length>1400)throw Error('عدد خطوط الجدول أكبر من الحد المدعوم.');
 for(let k=0;k<H.length-1;k++){
  const top=H[k].at;
  for(let n=k+1;n<=Math.min(k+3,H.length-1);n++){
   const bottom=H[n].at;if(top-bottom<10||top-bottom>72)continue;
   const edges=V.filter(v=>bpCoverage(v.segments,bottom+1,top-1)>.84).map(v=>v.at);
   if(edges.length!==13||edges.at(-1)-edges[0]<230||edges.some((v,j)=>j&&v-edges[j-1]<8))continue;
   if(bpCoverage(H[k].segments,edges[0],edges.at(-1))<.92||bpCoverage(H[n].segments,edges[0],edges.at(-1))<.92)continue;
   let header;
   try{header=bpBand(items,edges,top,bottom);}catch{continue}
   if(!header.every((v,j)=>bpHeader(v)===bpHeader(behaviorPdfColumns[j][1])))continue;
   const lines=H.slice(n).filter(g=>bpCoverage(g.segments,edges[0],edges.at(-1))>.94);
   const result=[];
   for(let j=0;j<lines.length-1;j++){
    const high=lines[j].at,low=lines[j+1].at;
    if(high-low<5)continue;
    const values=bpBand(items,edges,high,low);
    if(!edges.every(x=>V.some(v=>Math.abs(v.at-x)<1&&bpCoverage(v.segments,low+1,high-1)>.82))){
     if(values.some(Boolean))throw Error('وُجد صف بحدود غير مكتملة. لم تُستورد أي بيانات؛ راجع الكشف.');
     continue;
    }
    if(!values.some(Boolean))continue;
    if(!bpRowId(values[0])||!values[1]||!values[4])throw Error('وُجد صف لا يمكن فصله أو التحقق منه. لم تُستورد أي بيانات.');
    result.push(Object.fromEntries(behaviorPdfColumns.map(([key],i)=>[key,values[i]])));
   }
   if(!result.length)throw Error('لم تُعثر على صفوف قابلة للقراءة في جدول الصفحة.');
   return result;
  }
 }
 throw Error(bpProblem);
}
export function behaviorPdfDate(v,hijri){
 const text=bpDigits(v).replace(/[هـ\s]+$/u,'').replace(/[-–−.]/g,'/').replace(/\s*\/\s*/g,'/').trim();
 const m=text.match(/^(\d{1,4})\/(\d{1,2})\/(\d{1,4})$/);
 if(!m)return '';
 const [,a,b,c]=m, normalized=a.length===4?a+'/'+b+'/'+c:c.length===4?c+'/'+b+'/'+a:'';
 return normalized?hijri(normalized):'';
}
function bpGrade(v){return bpCanon(v).replace(/^الصف\s+/,'').replace(/\s+(المتوسطه|متوسطه|المتوسط|الابتدايي|ابتدايي|الثانوي|ثانوي)(?=\s|$)/g,m=>' '+(m.includes('متوسط')?'متوسط':m.includes('ثانوي')?'ثانوي':'ابتدايي')).trim();}
const bpClass=v=>bpCanon(v).replace(/^(الفصل|فصل)\s+/,'').replace(/^0+(?=\d)/,'');
export function behaviorPdfMatches(row,students){
 const name=bpCanon(row.name),grade=bpGrade(row.grade),room=bpClass(row.classroom);
 if(!name||!grade||!room)return [];
 return students.filter(s=>s.key&&bpCanon(s.name)===name&&bpGrade(s.grade)===grade&&bpClass(s.classroom)===room);
}
export function behaviorPdfFingerprint(studentId,row){
 return JSON.stringify([studentId,...behaviorPdfColumns.filter(([k])=>!['serial','name','grade','classroom'].includes(k)).map(([k])=>bpCanon(row[k]))]);
}

const bpDraftPrefix='behavior-pdf-';
export function behaviorPdfRepository({database,session,currentSession,studentIds,validDate}){
 const active=()=>{if(!session?.accountId||session!==currentSession()||session.database!==database||!session.caseCipher)throw Error('أعيد قفل التشفير أو تغير الحساب.');return session;};
 const isRow=x=>x?.kind==='local-fieldwork-encrypted'&&x.owner===session.accountId&&x.caseId?.startsWith(bpDraftPrefix);
 const forRead=()=>new Promise((ok,no)=>{const q=database.transaction('cloudSnapshots').objectStore('cloudSnapshots').getAll();q.onsuccess=()=>ok((q.result||[]).filter(isRow));q.onerror=()=>no(q.error);});
 const fresh=(a,b)=>a.length===b.length&&a.every((r,i)=>JSON.stringify(r)===JSON.stringify(b[i]));
 async function state(){
  const now=active(),raw=await forRead();active();
  if(raw.length>3000)throw Error('عدد مسودات السلوك تجاوز الحد المدعوم.');
  const drafts=[];
  for(const envelope of raw){
   const item=await now.caseCipher.open(now.accountId,envelope);active();
   if(!item.row||typeof item.origin!=='string'||item.kind!=='behavior-pdf-draft'||typeof item.studentId!=='string')throw Error('تعذر التحقق من مسودة سلوك محلية.');
   drafts.push(item);
  }
  return {raw,drafts};
 }
 const write=(prior,replacements,verify)=>new Promise((ok,no)=>{
  const tx=database.transaction('cloudSnapshots','readwrite'),store=tx.objectStore('cloudSnapshots'),q=store.getAll();let error;
  q.onsuccess=()=>{try{
   active();if(!fresh((q.result||[]).filter(isRow),prior))throw Error('تغيرت قائمة المسودات على الجهاز. أعد المحاولة.');
   verify();for(const [item,update] of replacements){if(update)store.put(item);else store.add(item);}
  }catch(e){error=e;tx.abort();}};
  tx.oncomplete=ok;tx.onabort=()=>no(error||tx.error||Error('تعذر حفظ المسودات محليًا.'));
 });
 const cleanRow=input=>Object.fromEntries(behaviorPdfColumns.map(([key])=>{
  const v=bpText(input[key]);if(v.length>1700)throw Error('إحدى خانات الكشف أطول من الحد المدعوم ولا يمكن حفظها دون قطعها.');return [key,v];
 }));
 return {
  async list(){return (await state()).drafts.sort((a,b)=>b.createdAt-a.createdAt||a.index-b.index);},
  async create(records,{confirmed}={}){
   if(!confirmed||!Array.isArray(records)||!records.length||records.length>500)throw Error('راجع المعاينة وأكد إنشاء المسودات.');
   const now=active(),{raw,drafts}=await state(),seen=new Set(drafts.map(x=>x.origin)),next=[],createdAt=Date.now();
   const check=()=>{const ids=studentIds();if(records.some(x=>!ids.has(x.studentId)))throw Error('تغير دليل الطلاب. راجع المطابقة مرة ثانية.');};check();
   for(const [index,entry] of records.entries()){
    const row=cleanRow(entry.row);if(!row.name||!row.type||!validDate(row.date))throw Error('يوجد صف بلا اسم أو نوع سلوك أو تاريخ هجري صالح.');
    const origin=behaviorPdfFingerprint(entry.studentId,{...row,date:validDate(row.date)});if(seen.has(origin))continue;seen.add(origin);
    next.push({id:bpDraftPrefix+crypto.randomUUID(),revision:1,kind:'behavior-pdf-draft',status:'draft',reviewed:false,studentId:entry.studentId,origin,createdAt,index,row});
   }
   if(drafts.length+next.length>3000)throw Error('عدد مسودات السلوك تجاوز الحد المدعوم.');
   if(!next.length)return {added:[],skipped:records.length};
   const envelopes=await Promise.all(next.map(r=>now.caseCipher.seal(now.accountId,r)));active();
   await write(raw,envelopes.map(r=>[r,false]),check);
   return {added:next,skipped:records.length-next.length};
  },
  async save(id,revision,values,{reviewed=false}={}){
   const now=active(),{raw,drafts}=await state();const old=drafts.find(x=>x.id===id);
   if(!old||old.revision!==revision)throw Error('تغيرت هذه المسودة؛ أعد فتحها قبل تعديلها.');
   const verify=()=>{if(!studentIds().has(old.studentId))throw Error('الطالب المرتبط غير متاح في الدليل.');};
   const row=cleanRow({...old.row,...Object.fromEntries(['type','degree','description','action','deduction','date','notes','by'].filter(k=>Object.hasOwn(values,k)).map(k=>[k,values[k]]))});
   if(!row.type||!validDate(row.date))throw Error('اكتب نوع السلوك وتاريخًا هجريًا صالحًا.');
   const next={...old,revision:old.revision+1,reviewed:reviewed||old.reviewed===true,row,updatedAt:Date.now()};
   const envelope=await now.caseCipher.seal(now.accountId,next);active();
   await write(raw,[[envelope,true]],verify);return next;
  }
 };
}
