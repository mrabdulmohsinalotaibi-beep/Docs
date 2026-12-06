import test from 'node:test';
import assert from 'node:assert/strict';
import {workTableDate,workTableDefaults,workTableFilter,workTableNormalize,workTableSaved} from '../src/work-table.mjs';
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
