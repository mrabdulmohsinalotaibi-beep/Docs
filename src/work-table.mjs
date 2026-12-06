export const WORK_TABLE_FIELDS=Object.freeze({
 term:{label:'الفصل الدراسي',ops:['is','is-not','empty']},
 kind:{label:'نوع العمل',ops:['is','is-not','empty']},
 status:{label:'الحالة',ops:['is','is-not','empty']},
 date:{label:'التاريخ الهجري',ops:['is','before','after','empty']},
 source:{label:'مصدر السجل',ops:['is','is-not']},
 linked:{label:'الارتباط بملف طالب',ops:['is','is-not']}
});
export const WORK_TABLE_OPS=Object.freeze({is:'يساوي','is-not':'لا يساوي',before:'قبل',after:'بعد',empty:'فارغ'});
export function workTableDefaults(){
 return {match:'all',rules:['term','kind','status'].map(field=>({field,op:'is',value:''}))};
}
export function workTableDate(value){
 const s=String(value??'').trim().replace(/[٠-٩]/g,ch=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch)));
 const m=s.match(/^(14\d\d)[/-](\d{1,2})[/-](\d{1,2})(?:\s*هـ)?$/);
 if(!m||+m[2]<1||+m[2]>12||+m[3]<1||+m[3]>30)return '';
 return m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');
}
export function workTableNormalize(input){
 const rules=[];
 for(const r of Array.isArray(input?.rules)?input.rules.slice(0,16):[]){
  if(!r||!Object.hasOwn(WORK_TABLE_FIELDS,r.field))continue;
  const f=WORK_TABLE_FIELDS[r.field],op=f.ops.includes(r.op)?r.op:f.ops[0];
  const value=op==='empty'?'':r.field==='date'?workTableDate(r.value):String(r.value??'').trim().slice(0,180);
  rules.push({field:r.field,op,value});
 }
 return {match:input?.match==='any'?'any':'all',rules};
}
const workTableText=s=>String(s??'').normalize('NFKC').replace(/[\u064b-\u065f\u0670\u0640]/g,'').replace(/[أإآ]/g,'ا').toLocaleLowerCase('ar').trim();
export function workTableFilter(rows,config,search=''){
 const c=workTableNormalize(config),rules=c.rules.filter(r=>r.op==='empty'||r.value),needle=workTableText(search);
 const meets=(row,rule)=>{
  const v=String(row[rule.field]??'');
  if(rule.op==='empty')return !v;
  if(rule.op==='is')return v===rule.value;
  if(rule.op==='is-not')return v!==rule.value;
  if(!v)return false;
  return rule.op==='before'?v<rule.value:v>rule.value;
 };
 return rows.filter(row=>(!needle||workTableText(row.title).includes(needle))&&(!rules.length||(c.match==='any'?rules.some(r=>meets(row,r)):rules.every(r=>meets(row,r)))));
}
export function workTableSaved(input){
 return (Array.isArray(input)?input:[]).slice(0,20).filter(v=>v&&typeof v.id==='string'&&/^[a-f0-9-]{8,50}$/.test(v.id)&&typeof v.name==='string'&&v.name.trim()).map(v=>({id:v.id,name:v.name.trim().slice(0,55),...workTableNormalize(v)}));
}
export function mountWorkTable({root,storage,key,readRows,openRow,newWork,openList,visit,coverage}){
 const h=(tag,text)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;return x};
 const button=(label,action,style='btn')=>{const b=h('button',label);b.type='button';b.className=style;b.onclick=action;return b};
 const select=(label,options,value)=>{const el=h('select');el.setAttribute('aria-label',label);
  for(const [v,l] of options)el.add(new Option(l,v));el.value=value;return el};
 const read=(base,fallback)=>{try{return JSON.parse(storage.getItem(key()+base)??'null')??fallback}catch{return fallback}};
 let state=workTableDefaults(),saved=[],chosen='',ownerKey='',limit=50,search='',opened=false;
 const top=h('div'),topActions=h('div'),heading=h('h2','جدول أعمالي');
 top.className='work-table-top';topActions.className='work-table-actions';
 topActions.append(button('＋ عمل جديد',newWork,'primary'),button('عرض القائمة',openList),button('عرض للزيارة',()=>visit(visible)));
 top.append(heading,topActions);
 const stats=h('div'),result=h('p'),grid=h('div'),foot=h('div'),criteria=h('details'),intro=h('summary','تخصيص الفلاتر');
 stats.className='work-table-stats';result.setAttribute('role','status');result.className='muted';grid.className='work-table-grid';foot.className='work-table-actions';
 criteria.className='work-table-criteria';criteria.open=true;const controls=h('div'),rules=h('div'),views=h('div'),ruleStatus=h('p');
 controls.className='work-table-actions';rules.className='work-table-rules';views.className='work-table-actions';ruleStatus.setAttribute('role','status');
 criteria.append(intro,controls,rules,views,ruleStatus);
 const query=h('input');query.type='search';query.placeholder='ابحث عن عمل بالعنوان';query.setAttribute('aria-label','ابحث عن عمل بالعنوان');query.maxLength=150;
 query.oninput=()=>{search=query.value;limit=50;renderRows()};
 root.append(top,query,criteria,stats,result,grid,foot);
 let rows=[],visible=[];
 function saveStorage(){
  try{storage.setItem(key()+'active',JSON.stringify({state,chosen}));storage.setItem(key()+'views',JSON.stringify(saved));}
  catch{ruleStatus.textContent='لم يُحفظ العرض بعد إغلاق الصفحة على هذا الجهاز.';}
 }
 function changed(rebuild=false){limit=50;saveStorage();if(rebuild)renderCriteria();renderRows()}
 function ruleValues(rule){
  const map=new Map();
  for(const row of rows){
   const value=row[rule.field],label=row.labels?.[rule.field]||value;
   if(value)map.set(value,label);
  }
  if(rule.value&&!map.has(rule.value))map.set(rule.value,rule.value+' (غير ظاهر حاليًا)');
  return [['','الكل'],...[...map].sort((a,b)=>String(a[1]).localeCompare(String(b[1]),'ar'))];
 }
 function renderCriteria(){
  intro.textContent='تخصيص الفلاتر · '+state.rules.length;
  controls.replaceChildren();rules.replaceChildren();views.replaceChildren();
  const match=select('طريقة مطابقة الفلاتر',[['all','يطابق كل الشروط (و)'],['any','يطابق أي شرط (أو)']],state.match);
  match.onchange=()=>{state.match=match.value;changed()};
  const add=button('＋ إضافة فلتر',()=>{
   if(state.rules.length>=16)return;
   const field=Object.keys(WORK_TABLE_FIELDS).find(k=>!state.rules.some(r=>r.field===k))||'kind';
   state.rules.push({field,op:'is',value:''});changed(true);rules.lastElementChild?.querySelector('select')?.focus();
  });
  add.disabled=state.rules.length>=16;
  controls.append(match,add,button('إرجاع الفلاتر الأساسية',()=>{state=workTableDefaults();chosen='';changed(true)}));
  state.rules.forEach((rule,i)=>{
   const line=h('div');line.className='work-table-rule';
   const field=select('حقل الفلتر '+(i+1),Object.entries(WORK_TABLE_FIELDS).map(([k,v])=>[k,v.label]),rule.field);
   const op=select('شرط الفلتر '+(i+1),WORK_TABLE_FIELDS[rule.field].ops.map(k=>[k,WORK_TABLE_OPS[k]]),rule.op);
   field.onchange=()=>{state.rules[i]={field:field.value,op:'is',value:''};changed(true);rules.children[i]?.firstElementChild?.focus()};
   op.onchange=()=>{rule.op=op.value;rule.value='';changed(true);rules.children[i]?.children[1]?.focus()};
   line.append(field,op);
   if(rule.op!=='empty'){
    const val=rule.field==='date'?h('input'):select('قيمة الفلتر '+(i+1),ruleValues(rule),rule.value);
    if(rule.field==='date'){val.setAttribute('aria-label','تاريخ الفلتر '+(i+1));val.placeholder='١٤٤٨/٠٥/٢٨';val.value=rule.value.replaceAll('-','/');val.maxLength=15}
    val.onchange=()=>{
     if(rule.field==='date'){
      const next=workTableDate(val.value);
      if(val.value.trim()&&!next){val.setCustomValidity('أدخل تاريخًا هجريًا مثل ١٤٤٨/٠٥/٢٨.');val.reportValidity();return;}
      val.setCustomValidity('');rule.value=next;
     }else rule.value=val.value;
     changed();
    };
    if(rule.field==='date')val.oninput=()=>val.setCustomValidity('');
    line.append(val);
   }
   const remove=button('إزالة',()=>{state.rules.splice(i,1);changed(true);controls.querySelector('button')?.focus()});
   remove.setAttribute('aria-label','إزالة الفلتر '+(i+1));line.append(remove);rules.append(line);
  });
  const v=select('العروض المحفوظة',[['','اختر عرضًا محفوظًا'],...saved.map(x=>[x.id,x.name])],chosen);
  v.onchange=()=>{const picked=saved.find(x=>x.id===v.value);chosen=picked?.id||'';if(picked)state=workTableNormalize(picked);changed(true)};
  const save=button('حفظ كعرض جديد',()=>{
   if(saved.length>=20)return;
   const name=prompt('اسم العرض، مثل: برامج الفصل الأول');if(!name?.trim())return;
   chosen=crypto.randomUUID();saved.push({id:chosen,name:name.trim().slice(0,55),...workTableNormalize(state)});
   saveStorage();renderCriteria();views.querySelector('select')?.focus();
  });
  save.disabled=saved.length>=20;
  const reload=button('إعادة تطبيق العرض',()=>{const view=saved.find(x=>x.id===chosen);if(view){state=workTableNormalize(view);changed(true)}});
  const update=button('تحديث العرض',()=>{saved=saved.map(x=>x.id===chosen?{id:x.id,name:x.name,...workTableNormalize(state)}:x);saveStorage();ruleStatus.textContent='حُفظت تعديلات العرض.'});
  const remove=button('إزالة العرض',()=>{if(!chosen)return;saved=saved.filter(x=>x.id!==chosen);chosen='';saveStorage();renderCriteria();ruleStatus.textContent='أُزيل العرض، ولم يُحذف أي سجل.'});
  reload.disabled=update.disabled=remove.disabled=!chosen;
  views.append(v,save,reload,update,remove);
 }
 function addStat(label,count){const card=h('div');card.append(h('strong',count.toLocaleString('ar-SA')),h('span',label));return card}
 function renderRows(){
  intro.textContent='تخصيص الفلاتر · '+state.rules.length;
  visible=workTableFilter(rows,state,search);
  const done=visible.filter(r=>r.status==='done'||r.status==='approved').length;
  const started=visible.filter(r=>r.status==='active').length;
  stats.replaceChildren(addStat('نتائج الفلترة',visible.length),addStat('مكتمل أو معتمد',done),addStat('قيد التنفيذ',started));
  result.textContent=visible.length+' من '+rows.length+' عملًا متاحًا · '+coverage();
  grid.replaceChildren();foot.replaceChildren();
  if(!visible.length){grid.append(h('p','لا توجد أعمال تطابق هذا العرض. غيّر الفلاتر أو أزلها.'));return;}
  const table=h('table'),head=h('thead'),hr=h('tr'),body=h('tbody');
  table.setAttribute('aria-label','جدول الأعمال');
  const columns=['العمل','النوع','التاريخ الهجري','الحالة'];
  for(const col of columns){const th=h('th',col);th.scope='col';hr.append(th)}
  head.append(hr);
  for(const row of visible.slice(0,limit)){
   const tr=h('tr'),title=h('td');title.append(button(row.title,()=>openRow(row.original),'work-table-link'));tr.append(title);
   [row.labels.kind||'—',row.date?row.date.replaceAll('-','/')+' هـ':'—',row.labels.status||'غير محدد'].forEach((value,i)=>{
    const cell=h('td',value);cell.dataset.label=columns[i+1];tr.append(cell);
   });
   body.append(tr);
  }
  table.append(head,body);grid.append(table);
  if(visible.length>limit)foot.append(button('عرض المزيد',()=>{limit+=50;renderRows()}));
 }
 return {
  refresh(){
   if(!key())return;
   const k=key(); const reset=k!==ownerKey;
   if(reset){ownerKey=k;opened=false;criteria.open=true;search='';query.value='';limit=50;
    const persisted=read('active',null);state=persisted?.state?workTableNormalize(persisted.state):workTableDefaults();
    saved=workTableSaved(read('views',[]));chosen=saved.some(x=>x.id===persisted?.chosen)?persisted.chosen:'';
   }
   rows=readRows();
   if(!opened){renderCriteria();opened=true;}
   else if(!criteria.contains(document.activeElement))renderCriteria();
   renderRows();
  },
  clear(){ownerKey='';state=workTableDefaults();saved=[];chosen='';rows=[];visible=[];opened=false;search='';query.value='';criteria.open=false;rules.replaceChildren();views.replaceChildren();controls.replaceChildren();stats.replaceChildren();grid.replaceChildren();foot.replaceChildren();result.textContent='';ruleStatus.textContent='';}
 };
}
