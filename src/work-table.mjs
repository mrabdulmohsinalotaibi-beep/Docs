export const WORK_TABLE_FIELDS=Object.freeze({
 term:{label:'الفصل الدراسي',ops:['is','is-not','empty']},
 section:{label:'تقسيم المستندات',ops:['is','is-not','empty']},
 kind:{label:'نوع العمل',ops:['is','is-not','empty']},
 status:{label:'الحالة',ops:['is','is-not','empty']},
 date:{label:'التاريخ الهجري',ops:['is','before','after','empty']},
 source:{label:'مصدر السجل',ops:['is','is-not']},
 linked:{label:'الارتباط بملف طالب',ops:['is','is-not']}
});
export const WORK_TABLE_OPS=Object.freeze({is:'يعرض','is-not':'يستبعد',before:'قبل',after:'بعد',empty:'بدون قيمة','one-of':'اختيارات العمود'});
const WORK_TABLE_MAX_PICKED=500;
function workTableRuleActive(rule){return rule.op==='empty'||(rule.op==='one-of'?Boolean(rule.values?.length):Boolean(rule.value));}
export function workTableAvailableValues(rows,field){
 if(!Object.hasOwn(WORK_TABLE_FIELDS,field))return [];
 const missing=field==='date'?'بدون تاريخ':field==='term'?'فصل دراسي غير محدد':'غير محدد';
 const result=new Map();
 for(const row of rows){
  const value=String(row[field]??'').trim();
  const label=field==='date'&&value?value.replaceAll('-','/')+' هـ':String(row.labels?.[field]||value||missing);
  const old=result.get(value);
  if(old)old.count++;else result.set(value,{value,label,count:1});
 }
 return [...result.values()].sort((a,b)=>{
  if(!a.value)return b.value?1:0;if(!b.value)return -1;
  return field==='date'?b.value.localeCompare(a.value):a.label.localeCompare(b.label,'ar');
 });
}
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
  const f=WORK_TABLE_FIELDS[r.field],op=r.op==='one-of'||f.ops.includes(r.op)?r.op:f.ops[0];
  if(op==='one-of'){
   const clean=(Array.isArray(r.values)?r.values:[]).slice(0,WORK_TABLE_MAX_PICKED).filter(x=>typeof x==='string');
   const values=[...new Set(clean.flatMap(value=>{
    const cleanValue=value.trim().slice(0,180);
    if(r.field!=='date'||!cleanValue)return [cleanValue];
    const date=workTableDate(cleanValue);return date?[date]:[];
   }))];
   rules.push({field:r.field,op,value:'',values});continue;
  }
  const value=op==='empty'?'':r.field==='date'?workTableDate(r.value):String(r.value??'').trim().slice(0,180);
  rules.push({field:r.field,op,value});
 }
 return {match:input?.match==='any'?'any':'all',rules};
}
const workTableText=s=>String(s??'').normalize('NFKC').replace(/[\u064b-\u065f\u0670\u0640]/g,'').replace(/[أإآ]/g,'ا').toLocaleLowerCase('ar').trim();
export function workTableFilter(rows,config,search=''){
 const c=workTableNormalize(config),rules=c.rules.filter(workTableRuleActive),needle=workTableText(search);
 const meets=(row,rule)=>{
  const v=String(row[rule.field]??'').trim();
  if(rule.op==='empty')return !v;
  if(rule.op==='one-of')return rule.values.includes(v);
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
export const WORK_TABLE_METADATA_KIND='local-work-table-metadata';
export const WORK_TABLE_EDITABLE_STATUS=Object.freeze({unknown:'غير محدد',required:'مسودة أو مطلوب',active:'قيد التنفيذ',done:'مكتمل',overdue:'متأخر'});
export const WORK_TABLE_TRACKING_KINDS=Object.freeze(['البرامج والأعمال','المواظبة','متابعة','لقاء','المقابلات والجلسات','الحالات الفردية','الحالات الاجتماعية','الإحالات','لجنة التوجيه','مهام الخطة','التقارير','تواصل']);
export function workTableMetadataId(original){
 const source=String(original?.accountSourceTable??''),id=String(original?.source_record_id??'');
 const group=original?.accountRecordKind==='a4'||original?.sourceA4?'a4':original?.accountRecordKind==='guidance'?'guidance':'local';
 if(!/^[A-Za-z0-9_-]{1,48}$/.test(source)||!id||id.length>160||/[\u0000-\u001f\u007f]/.test(id))return '';
 // An A4 index can later gain a local editor copy; its canonical identifier stays stable.
 return 'work-table-meta:'+group+':'+(group==='guidance'?source+':':'')+id;
}
export function workTableMetadataValid(item,owner){
 return item?.kind===WORK_TABLE_METADATA_KIND&&item.owner===owner&&typeof item.id==='string'&&
  /^work-table-meta:(?:local|a4|guidance):.*/.test(item.id)&&item.id.length<=240&&
  typeof item.workKind==='string'&&item.workKind.length<=180&&
  typeof item.workStatus==='string'&&(!item.workStatus||Object.hasOwn(WORK_TABLE_EDITABLE_STATUS,item.workStatus));
}
export function mountWorkTable({root,storage,key,readRows,openRow,newWork,openList,visit,coverage,saveRowMetadata,canEditMetadata}){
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
 const stats=h('div'),result=h('p'),grid=h('div'),foot=h('div'),menuBar=h('div'),criteria=h('details'),intro=h('summary','تخصيص الفلاتر');
 menuBar.className='work-table-actions work-table-column-tools';
 stats.className='work-table-stats';result.setAttribute('role','status');result.className='muted';grid.className='work-table-grid';foot.className='work-table-actions';
 criteria.className='work-table-criteria';criteria.open=true;const controls=h('div'),rules=h('div'),views=h('div'),ruleStatus=h('p');
 controls.className='work-table-actions';rules.className='work-table-rules';views.className='work-table-actions';ruleStatus.setAttribute('role','status');
 criteria.append(intro,controls,rules,views,ruleStatus);
 const query=h('input');query.type='search';query.placeholder='ابحث عن عمل بالعنوان';query.setAttribute('aria-label','ابحث عن عمل بالعنوان');query.maxLength=150;
 query.oninput=()=>{search=query.value;limit=50;renderRows()};
 const editNote=h('p','غيّر النوع أو الحالة من القائمة في نفس الصف. تُحفظ هذه التصنيفات في الجدول على هذا الجهاز، ولا تغيّر نموذج المستند الأصلي أو اعتماده.');
 editNote.className='muted';
 const editStatus=h('p');editStatus.setAttribute('role','status');editStatus.className='muted';
 const quickDialog=h('dialog'),viewsDialog=h('dialog');
 quickDialog.id='docsWorkColumnFilter';quickDialog.className='panel work-table-filter-dialog';quickDialog.setAttribute('aria-label','فلتر العمود');
 viewsDialog.id='docsWorkSavedViews';viewsDialog.className='panel work-table-filter-dialog';viewsDialog.setAttribute('aria-label','العروض والشروط');
 viewsDialog.append(h('h3','العروض والشروط'),criteria,button('إغلاق',()=>viewsDialog.close()));
 root.append(top,query,stats,result,editNote,editStatus,menuBar,grid,foot,quickDialog,viewsDialog);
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
 function fieldRules(field){return state.rules.filter(r=>r.field===field&&workTableRuleActive(r))}
 function openColumnFilter(field){
  if(quickDialog.open)return;
  const def=WORK_TABLE_FIELDS[field],active=fieldRules(field),available=workTableAvailableValues(rows,field);
  const actual=new Set(available.map(x=>x.value));
  const picked=new Set(active.flatMap(r=>r.op==='one-of'?r.values:r.op==='empty'?['']:r.op==='is'?[r.value]:[]).filter(v=>actual.has(v)));
  const heading=h('h3','فلترة '+def.label),form=h('form'),list=h('fieldset'),actions=h('div'),note=h('p'),status=h('p');
  actions.className='work-table-actions';list.className='work-table-pick-values';note.className='muted';status.setAttribute('role','status');
  const find=h('input');find.type='search';find.placeholder='ابحث في القيم المتاحة';find.setAttribute('aria-label','ابحث في القيم المتاحة');find.maxLength=100;
  const more=button('عرض قيم أكثر',()=>{limitValues+=100;showOptions()});let limitValues=100;
  const fold=s=>workTableText(s).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
  const count=()=>{status.textContent=picked.size?'محدد: '+picked.size+' من '+available.length:'بدون تحديد: تُعرض كل القيم.';};
  function showOptions(){
   const q=fold(find.value),matches=available.filter(item=>!q||fold(item.label).includes(q));
   list.replaceChildren();
   const legend=h('legend','القيم الموجودة في سجلاتك');list.append(legend);
   if(!matches.length)list.append(h('p',available.length?'ما فيه قيمة تطابق البحث.':'ما فيه قيم متاحة في هذا العمود.'));
   for(const item of matches.slice(0,limitValues)){
    const label=h('label'),check=h('input'),name=h('span',item.label),total=h('small',item.count.toLocaleString('ar-SA'));
    check.type='checkbox';check.checked=picked.has(item.value);check.setAttribute('aria-label',item.label);
    check.onchange=()=>{
     if(check.checked&&picked.size>=WORK_TABLE_MAX_PICKED){check.checked=false;status.textContent='حدد حتى '+WORK_TABLE_MAX_PICKED+' قيمة في الفلتر الواحد.';return;}
     if(check.checked)picked.add(item.value);else picked.delete(item.value);
     count();
    };
    total.setAttribute('aria-label',item.count+' سجل متاح');label.append(check,name,total);list.append(label);
   }
   more.hidden=matches.length<=limitValues;
  }
  find.oninput=()=>{limitValues=100;showOptions()};
  const apply=h('button','تطبيق');apply.type='submit';apply.className='primary';
  const clear=button('إزالة فلتر العمود',()=>{state.rules=state.rules.filter(r=>r.field!==field);quickDialog.close();changed(true);focusFilter(field)});
  clear.disabled=!active.length;
  actions.append(apply,clear,button('إلغاء',()=>quickDialog.close()));
  note.textContent='اختَر قيمة أو أكثر. الأعداد تحسب السجلات المتاحة لكل قيمة.';
  if(active.some(r=>!['is','empty','one-of'].includes(r.op)))note.textContent+=' تطبيق اختياراتك يستبدل الشرط الخاص بهذا العمود فقط.';
  showOptions();count();form.append(heading,note,find,list,more,status,actions);quickDialog.replaceChildren(form);quickDialog.showModal();
  form.onsubmit=e=>{
   e.preventDefault();
   const remaining=state.rules.filter(r=>r.field!==field);
   if(picked.size&&remaining.length>=16){status.textContent='احذف شرطًا قبل إضافة شرط جديد.';return;}
   if(picked.size)remaining.push({field,op:'one-of',value:'',values:[...picked]});
   state.rules=remaining;quickDialog.close();changed(true);focusFilter(field);
  };
 }
 function columnButton(field,label){
  const applied=fieldRules(field).length;
  const b=button(label+' ▾'+(applied?' · '+applied:''),()=>openColumnFilter(field),'btn work-table-column-filter');
  b.dataset.columnFilter=field;b.setAttribute('aria-label','فلترة '+label);b.setAttribute('aria-haspopup','dialog');b.setAttribute('aria-pressed',String(Boolean(applied)));return b;
 }
 function focusFilter(field){[...root.querySelectorAll('[data-column-filter]')].find(b=>b.dataset.columnFilter===field)?.focus({preventScroll:true});}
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
   const ops=WORK_TABLE_FIELDS[rule.field].ops;
   const op=select('شرط الفلتر '+(i+1),[...ops,...(rule.op==='one-of'?['one-of']:[])].map(k=>[k,WORK_TABLE_OPS[k]]),rule.op);
   field.onchange=()=>{state.rules[i]={field:field.value,op:'is',value:''};changed(true);rules.children[i]?.firstElementChild?.focus()};
   op.onchange=()=>{rule.op=op.value;rule.value='';delete rule.values;changed(true);rules.children[i]?.children[1]?.focus()};
   line.append(field,op);
   if(rule.op==='one-of'){line.append(button('تعديل القيم ('+rule.values.length+')',()=>openColumnFilter(rule.field)));}
   else if(rule.op!=='empty'){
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
 function rowEditCell(row,field,td,kindOptions){
  if(!row.metadataId||!saveRowMetadata||!canEditMetadata?.())return;
  const base=field==='kind'?row.originalKind:row.originalStatusLabel,override=field==='kind'?row.editKind:row.editStatus;
  const choices=field==='kind'?kindOptions:Object.entries(WORK_TABLE_EDITABLE_STATUS);
  const label=field==='kind'?'نوع العمل':'حالة العمل';
  const validOptions=choices.some(([v])=>v===override)||!override?choices:[[override,override],...choices];
  const control=select(label+' · '+row.title,[['',base||'غير محدد'],...validOptions.filter(([v])=>v!==base||v===override)],override||'');
  control.dataset.workMetaField=field;control.title='اختيار القيمة الأصلية يلغي تعديل هذا الحقل.';
  // A mutation is tied to the active account and the original row, never a position in a filtered list.
  control.onchange=async()=>{
   const account=ownerKey,requested=control.value;
   control.disabled=true;editStatus.textContent='جارٍ الحفظ على هذا الجهاز…';
   try{
    await saveRowMetadata(row,field,requested);
    if(account!==ownerKey)return;
    const hadFocus=control===document.activeElement;rows=readRows();renderCriteria();renderRows();
    editStatus.textContent='تم حفظ التعديل في الجدول.';
    const next=Array.from(grid.querySelectorAll('select')).find(x=>x.getAttribute('aria-label')===control.getAttribute('aria-label'));
    if(hadFocus)next?.focus({preventScroll:true});
   }catch(error){if(account===ownerKey&&control.isConnected){control.disabled=false;control.value=override||'';editStatus.textContent=error?.message||'تعذّر حفظ التعديل.'}}
  };
  td.replaceChildren(control);
 }
 function renderRows(){
  intro.textContent='تخصيص الفلاتر · '+state.rules.length;
  visible=workTableFilter(rows,state,search);
  const done=visible.filter(r=>r.status==='done'||r.status==='approved').length;
  const started=visible.filter(r=>r.status==='active').length;
  stats.replaceChildren(addStat('نتائج الفلترة',visible.length),addStat('مكتمل أو معتمد',done),addStat('قيد التنفيذ',started));
  result.textContent=visible.length+' من '+rows.length+' عملًا متاحًا · '+coverage();
  grid.replaceChildren();foot.replaceChildren();menuBar.replaceChildren();
  menuBar.append(columnButton('section','التقسيم'),columnButton('term','الفصل الدراسي'),columnButton('source','المصدر'),columnButton('linked','الارتباط'));
  const savedButton=button('العروض والشروط',()=>{renderCriteria();viewsDialog.showModal()});savedButton.setAttribute('aria-haspopup','dialog');menuBar.append(savedButton);
  if(state.rules.some(workTableRuleActive))menuBar.append(button('مسح كل الفلاتر',()=>{state=workTableDefaults();chosen='';changed(true)}));
  const table=h('table'),head=h('thead'),hr=h('tr'),body=h('tbody');
  table.setAttribute('aria-label','جدول الأعمال');
  const columns=['العمل','النوع','التاريخ الهجري','الحالة'];
  columns.forEach((col,i)=>{const th=h('th');th.scope='col';const field=['','kind','date','status'][i];if(field)th.append(columnButton(field,col));else th.textContent=col;hr.append(th)});
  if(!visible.length){const tr=h('tr'),td=h('td','لا توجد أعمال تطابق الفلاتر الحالية.');td.colSpan=4;tr.append(td);body.append(tr);}
  head.append(hr);
  const kindOptions=[...new Set([...WORK_TABLE_TRACKING_KINDS,...rows.map(r=>r.originalKind).filter(Boolean).sort((a,b)=>a.localeCompare(b,'ar'))])].slice(0,35).map(x=>[x,x]);
  for(const row of visible.slice(0,limit)){
   const tr=h('tr'),title=h('td');title.append(button(row.title,()=>openRow(row.original),'work-table-link'));tr.append(title);
   [row.labels.kind||'—',row.date?row.date.replaceAll('-','/')+' هـ':'—',row.labels.status||'غير محدد'].forEach((value,i)=>{
    const cell=h('td',value);cell.dataset.label=columns[i+1];
    if(i!==1)rowEditCell(row,i===0?'kind':'status',cell,kindOptions);
    tr.append(cell);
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
  clear(){if(quickDialog.open)quickDialog.close();if(viewsDialog.open)viewsDialog.close();menuBar.replaceChildren();ownerKey='';state=workTableDefaults();saved=[];chosen='';rows=[];visible=[];opened=false;search='';query.value='';criteria.open=false;rules.replaceChildren();views.replaceChildren();controls.replaceChildren();stats.replaceChildren();grid.replaceChildren();foot.replaceChildren();result.textContent='';ruleStatus.textContent='';editStatus.textContent='';}
 };
}
