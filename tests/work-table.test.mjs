import test from 'node:test';
import assert from 'node:assert/strict';
import {workTableDate,workTableDefaults,workTableFilter,workTableNormalize,workTableSaved,workTableAvailableValues,workTableMetadataId,workTableMetadataValid,workTableAnalysis,workTableCsv} from '../src/work-table.mjs';
const rows=Object.freeze([
 Object.freeze({title:'برنامج الانضباط',kind:'برنامج',status:'active',date:'1448-05-18',term:'1448-1',source:'account'}),
 Object.freeze({title:'جلسة متابعة',kind:'جلسة',status:'done',date:'1448-05-28',term:'1448-1',source:'local'}),
 Object.freeze({title:'برنامج سابق',kind:'برنامج',status:'done',date:'',term:'',source:'local'})
]);
test('defaults have editable inactive conditions and never mutate original works',()=>{
 assert.equal(workTableDefaults().rules.length,3);
 assert.deepEqual(workTableFilter(rows,workTableDefaults()),rows);
 assert.deepEqual(workTableFilter(rows,{rules:[]},'الإنضباط'),[rows[0]]);
 assert.deepEqual(workTableFilter(rows,{rules:[{field:'term',op:'empty'}]}),[rows[2]]);
});
test('supports AND or OR, date comparisons, inactive rules and safe validation',()=>{
 const rules=[{field:'date',op:'before',value:'١٤٤٨/٥/٢٨'},{field:'status',op:'is',value:'done'},{field:'source',op:'is',value:''}];
 assert.deepEqual(workTableFilter(rows,{match:'all',rules}),[]);
 assert.deepEqual(workTableFilter(rows,{match:'any',rules}),rows);
 assert.equal(workTableDate('١٤٤٨/٥/٢٨ هـ'),'1448-05-28');
 assert.equal(workTableDate('1448/13/2'),'');
 assert.deepEqual(workTableNormalize({rules:[{field:'constructor',op:'is',value:'1'},{field:'term',op:'rm -rf',value:'1448-1'}]}).rules,[{field:'term',op:'is',value:'1448-1'}]);
 assert.equal(workTableSaved([{id:'bad',name:'other'}, {id:'184fa87b',name:' الشهر ',match:'any',rules}])[0].name,'الشهر');
});

test('metadata keys distinguish originals without rewriting the record type',()=>{
 const original={accountRecordKind:'a4',accountSourceTable:'a4',source_record_id:'fixture-1'};
 const recovered={accountSourceTable:'local',sourceA4:'fixture-1',source_record_id:'fixture-1'};
 assert.equal(workTableMetadataId(original),workTableMetadataId(recovered));
 assert.notEqual(workTableMetadataId({accountRecordKind:'guidance',accountSourceTable:'attendance',source_record_id:'fixture-1'}),workTableMetadataId(original));
 const item={owner:'test-owner',kind:'local-work-table-metadata',id:workTableMetadataId(original),workKind:'المواظبة',workStatus:'done'};
 assert.equal(workTableMetadataValid(item,'test-owner'),true);
 assert.equal(workTableMetadataValid(item,'other-owner'),false);
 assert.equal(workTableMetadataValid({...item,workStatus:'approved'},'test-owner'),false);
});

test('quick filters list real values and counts; selected values combine within their column',()=>{
 const kinds=workTableAvailableValues(rows,'kind');
 assert.deepEqual(kinds.map(x=>[x.value,x.count]),[['برنامج',2],['جلسة',1]]);
 assert.equal(workTableAvailableValues(rows,'date').at(-1).label,'بدون تاريخ');
 const rules=[{field:'date',op:'one-of',values:['١٤٤٨/٥/٢٨','','invalid']},{field:'status',op:'is',value:'done'}];
 assert.deepEqual(workTableNormalize({rules}).rules[0].values,['1448-05-28','']);
 assert.deepEqual(workTableFilter(rows,{rules}),[rows[1],rows[2]]);
 assert.deepEqual(workTableFilter(rows,{rules:[{field:'kind',op:'one-of',values:[]}]}),rows);
});
test('analysis uses just filtered records, groups observed metadata and reports undated rows separately',()=>{
 const filtered=workTableFilter(rows,{rules:[{field:'status',op:'is',value:'done'}]});
 const report=workTableAnalysis(filtered,'kind');
 assert.equal(report.total,2);assert.equal(report.done,2);assert.equal(report.undated,1);
 assert.deepEqual(report.months,[['1448/05',1]]);
 assert.deepEqual(report.statuses,[['مكتمل',2]]);
 assert.equal(report.groups.length,2);
 assert.equal(workTableAnalysis([]).total,0);
});
test('shareable CSV never copies free text; private table excludes content and neutralizes spreadsheet formulas',()=>{
 const example=[{title:'  =1+1',kind:'خاص',status:'غير معروف خاص',date:'1448-05-18',body:'ملاحظات خاصة',labels:{kind:'نص خاص',status:'"سلام",\n=42'}}];
 const summary=workTableCsv(example);
 assert.equal(summary.charCodeAt(0),0xfeff);
 assert.match(summary,/"الحالة","غير محدد","1"/);
 assert.doesNotMatch(summary,/خاص|سلام|=1/);
 const detail=workTableCsv(example,'table');
 assert.match(detail,/"'  =1\+1"/);
 assert.match(detail,/""سلام"",\n=42/);
 assert.doesNotMatch(detail,/ملاحظات خاصة/);
});

test('custom fields filter by observed values, numeric bounds, and individual multiselect items',async()=>{
 const {workTableFilter,workTableAvailableValues,workTableSortRows,workTableGroupRows,workTableShownColumns,workColumnConfig,workTableSaved}=await import('../src/work-table.mjs');
 const number='col-00000000-0000-4000-8000-000000000101',multi='col-00000000-0000-4000-8000-000000000102';
 const columns=workColumnConfig({custom:[{id:number,label:'عدد المستفيدين',type:'number'},{id:multi,label:'الجمهور',type:'multi'}]});
 const rows=[{title:'الأول',status:'active',properties:{[number]:'12',[multi]:'["طلاب","أولياء الأمور"]'}},{title:'الثاني',status:'done',properties:{[number]:'2',[multi]:'["طلاب"]'}},{title:'الثالث',status:'active',properties:{}}];
 assert.deepEqual(workTableAvailableValues(rows,multi,columns).find(x=>x.value==='طلاب')?.count,2);
 assert.deepEqual(workTableFilter(rows,{rules:[{field:multi,op:'one-of',values:['أولياء الأمور']}]},'',columns).map(r=>r.title),['الأول']);
 assert.deepEqual(workTableFilter(rows,{rules:[{field:multi,op:'is-not',value:'طلاب'}]},'',columns).map(r=>r.title),['الثالث']);
 assert.deepEqual(workTableFilter(rows,{rules:[{field:number,op:'after',value:'٢'}]},'',columns).map(r=>r.title),['الأول']);
 assert.deepEqual(workTableSortRows(rows,{sorts:[{field:number,dir:'asc'}]},columns).map(r=>r.title),['الثاني','الأول','الثالث']);
 assert.deepEqual(workTableSortRows(rows,{sorts:[{field:number,dir:'desc'}]},columns).map(r=>r.title),['الأول','الثاني','الثالث']);
 assert.deepEqual(workTableSortRows(rows,{sorts:[{field:'status',dir:'asc'},{field:'title',dir:'desc'}]},columns).map(r=>r.title),['الثالث','الأول','الثاني']);
 assert.deepEqual(workTableGroupRows(rows,'status',columns).map(x=>x.rows.length),[2,1]);
 const views=workTableSaved([{id:'aabbccdd',name:'عرض',rules:[{field:multi,op:'one-of',values:['أولياء الأمور']}],sorts:[{field:number,dir:'desc'}],groupBy:'status',shown:[multi]}]);
 assert.equal(views[0].rules[0].field,multi);assert.equal(views[0].sorts[0].field,number);assert.equal(views[0].groupBy,'status');
 const shown=workTableShownColumns(columns,views[0].shown);
 assert.equal(shown.builtins.title.hidden,false);assert.equal(shown.builtins.date.hidden,true);
 assert.equal(shown.custom[0].hidden,true);assert.equal(shown.custom[1].hidden,false);
 const archived={...columns,custom:[columns.custom[0],{...columns.custom[1],archived:true}]};
 assert.equal(workTableFilter(rows,views[0],'',archived).length,3);
});
