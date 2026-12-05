import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTermPortfolio,buildTermPortfolioShare} from '../src/professional-portfolio.mjs';
test('recovery timestamps do not silently become original execution dates',()=>{
 const rows=[{id:'recovered',accountSourceTable:'local',recoveredAt:'1448-04-01',created:'1448-04-01',title:'private student fixture'},{id:'native',accountSourceTable:'local',created:'1448-04-01'},{id:'dated',accountSourceTable:'local',recoveredAt:'1448-04-01',created:'1448-04-01',hijriDate:'1448-03-15'},{id:'linked',accountSourceTable:'local',accountOrigin:{kind:'guidance'},created:'1448-04-01'}];
 const model=buildTermPortfolio(rows,{period:{key:'custom',start:'1448-03-01',end:'1448-05-30'},normalizeDate:x=>String(x||''),classify:()=> 'unknown',followups:new Map(),linkKey:x=>x.id});
 assert.deepEqual(model.entries.map(x=>x.row.id),['native','dated']);
 assert.deepEqual(model.undated.map(x=>x.id),['recovered','linked']);
 const share=buildTermPortfolioShare(model);
 assert.deepEqual(share.period,{key:'custom',start:'',end:''});
 assert.doesNotMatch(JSON.stringify(share),/private student fixture|1448-03-01|1448-05-30/);
});
