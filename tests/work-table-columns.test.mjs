import test from 'node:test';
import assert from 'node:assert/strict';
import {workColumnConfig,workColumnProperties,workColumnValue,workColumnSettingsValid,workTableCsv} from '../src/work-table.mjs';
const id='col-aaaaaaaa-1111-2222-3333-bbbbbbbbbbbb';
test('private work column config limits types, preserves reversible removal, and validates owner',()=>{
 const cfg=workColumnConfig({builtins:{title:{color:'javascript:',font:'italic',hidden:true},date:{hidden:true}},custom:[{id,label:'  عدد المستفيدين ',type:'number',color:'sage',archived:true},{id,label:'duplicate',type:'text'},{id:'x',label:'bad',type:'eval'}]});
 assert.deepEqual(cfg.builtins.title,{label:'العمل',color:'default',font:'italic',hidden:false});
 assert.equal(cfg.builtins.date.hidden,true);
 assert.deepEqual(cfg.custom.map(c=>[c.label,c.archived,c.color]),[['عدد المستفيدين',true,'sage']]);
 const entry={id:'work-table-meta:columns',kind:'local-work-table-columns',owner:'user-one',config:cfg};
 assert.equal(workColumnSettingsValid(entry,'user-one'),true);
 assert.equal(workColumnSettingsValid(entry,'user-two'),false);
 assert.deepEqual(workColumnProperties({[id]:'12',bad:'ignored'}),{[id]:'12'});
});
test('custom fields use typed values, and only private export includes them',()=>{
 assert.equal(workColumnValue('number','١٢٫٥'),'12.5');
 assert.equal(workColumnValue('number','not a number'),'');
 assert.equal(workColumnValue('date','١٤٤٨/٠٢/٤'),'1448-02-04');
 assert.equal(workColumnValue('url','javascript:xyz'),'');
 assert.equal(workColumnValue('url','https://school.test/report'),'https://school.test/report');
 assert.equal(workColumnValue('email','correct@example.test'),'correct@example.test');
 assert.equal(workColumnValue('email','broken'),'');
 assert.equal(workColumnValue('multi',['الطلاب','أولياء الأمور','الطلاب']),'["الطلاب","أولياء الأمور"]');
 const rows=[{title:'تجربة',kind:'أعمال',properties:{[id]:'=1+1'}}],cfg={custom:[{id,type:'text',label:'حقل خاص'}]};
 assert.doesNotMatch(workTableCsv(rows,'summary',cfg),/حقل خاص|=1\+1/);
 assert.match(workTableCsv(rows,'table',cfg),/حقل خاص/);
 assert.match(workTableCsv(rows,'table',cfg),/'=1\+1/);
});
