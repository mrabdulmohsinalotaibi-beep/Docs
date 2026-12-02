import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const page=readFileSync(new URL('../src/page.html',import.meta.url),'utf8');
test('content scan prefers local copies and does not publish stale account progress',()=>{
 const scan=page.slice(page.indexOf("$('auditScanContent').onclick"),page.indexOf("$('auditContentExport').onclick"));
 assert.ok(scan.indexOf('if(item.localRecord)')>=0);
 assert.ok(scan.indexOf('if(item.localRecord)')<scan.indexOf('docsOfflineFetch'));
 assert.match(scan,/if\(owner!==activeUser\|\|token!==docsContentScanToken\)return;\s*finished\+\+/);
 assert.match(scan,/finally\{if\(owner===activeUser&&token===docsContentScanToken\)button.disabled=false\}/);
 assert.ok(page.includes('محتوى موجود (لا يعني اكتماله أو اعتماده)'));
});
