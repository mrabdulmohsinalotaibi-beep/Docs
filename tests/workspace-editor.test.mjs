import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const worker=readFileSync(new URL('../worker.js',import.meta.url),'utf8');
const match=worker.match(/^const PAGE=("(?:\\.|[^"\\])*");/);
assert.ok(match,'The worker must embed the HTML page');
const page=JSON.parse(match[1]);
const appScript=[...page.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)]
  .map(m=>m[1]).find(script=>script.includes('workspacePages.home.append('));
assert.ok(appScript,'Workspace initialization script is present');

test('the editor and its input controls are unique',()=>{
 const ids=[...page.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
 for(const id of ['editor','editorPrograms','saveDoc','saveDocCopy','docTitle','docStatus','officialFields','docsCompleteness']){
  assert.equal(ids.filter(value=>value===id).length,1,id+' must be present exactly once');
 }
});

test('the editor is mounted before the program button handler is wired',()=>{
 const mount=appScript.indexOf('workspacePages.forms.append(formsHeader,originalTemplates,programBundle,originalEditor)');
 const attachHome=appScript.indexOf('docsMain.prepend(workspacePages.home)',mount);
 const programHandler=appScript.indexOf("$('editorPrograms').onclick=",attachHome);
 assert.ok(mount>=0,'Mount editor once in Forms workspace');
 assert.ok(attachHome>mount,'Attach home workspace to the document');
 assert.ok(programHandler>attachHome,'Find editor controls only after they are in the document');
 assert.doesNotMatch(appScript,/originalEditor\.parentNode\?\.removeChild\(originalEditor\)/,'Do not orphan the editor');
});

test('local and migrated records can open the same editor without replacing originals',()=>{
 assert.match(appScript,/function edit\(d,t\)/);
 assert.match(appScript,/const editor=\$\('editor'\)/);
 assert.match(appScript,/const existing=docs\.find\(x=>x\.sourceA4===sourceId\)/);
 assert.match(appScript,/sourceA4:sourceId/);
 assert.match(appScript,/await task\('readwrite',store=>store\.put\(row\),connection\)/);
 assert.match(appScript,/sourceA4:previous\?\.sourceA4\|\|null/);
 assert.match(appScript,/\$\('saveDoc'\)\.onclick=\(\)=>docsSaveUpdated\(false\)/);
 assert.match(appScript,/\$\('saveDocCopy'\)\.onclick=\(\)=>docsSaveUpdated\(true\)/);
});

test('the original-record inventory excludes linked references and generated copies',()=>{
 assert.match(worker,/review_group/);
 assert.match(worker,/counselor-rewrite:%/);
 assert.match(worker,/comprehensive_records/);
 assert.match(appScript,/if\(row\.review_group!=='أصل عملي'\)continue/);
 assert.match(page,/id="migratedA4Group"/);
});
test('opening an original prepopulates documented source fields without inventing data',()=>{
 assert.match(appScript,/const original=p\.migration_original/);
 assert.match(appScript,/attendance:\[\['student_name','اسم الطالب'\]/);
 assert.match(appScript,/programs:\[\['name','اسم البرنامج'\]/);
 assert.match(appScript,/const val=original\[key\]/);
 assert.match(appScript,/if\(existing&&!options\.forceNew\)\{[\s\S]*?hydrateNativeA4Evidence\(existing,sourceId,connection,sameEditor\)[\s\S]*?if\(sameEditor\(\)\)edit\(updated\)/);
});

test('five primary navigation pages including Forms exist and Settings is separate',()=>{
 assert.match(appScript,/\['home','الرئيسية'\],\['documents','سجلاتي'\],\['forms','إنشاء جديد'\],\['students','الطلاب'\],\['more','المزيد'\]/);
 assert.match(page,/#workspaceNav\{grid-template-columns:repeat\(5,minmax\(0,1fr\)\)!important/);
 assert.match(appScript,/if\(id==='forms'\)\{if\(docsCanReplaceEditor\(\)\)openDocsView\('templates'\);return\}/);
 assert.match(appScript,/workspacePages\.messages/);
 assert.ok(appScript.includes("['المتابعة اليومية','المواعيد والمهام والحالات',()=>workspaceGoto('followup')]"));
 assert.ok(appScript.includes("if(id==='documents'){docsCategoryGroup=null;activateDocsTab('all');openDocsView('works');return}"));
 assert.match(appScript,/settingsButton\.onclick=\(\)=>workspaceGoto\('settings'\)/);
 assert.match(appScript,/workspacePages\.documents\.append\(recordsHeader,selector,originalWorks,docsGuidancePanel,originalArchive,review\)/);
 assert.match(appScript,/workspacePages\.home\.append\(originalHero,categoryPanel,premiumMetrics,dailyBrief,workCenter,latestHeading,cards\)/);
 assert.match(appScript,/workCenter\.before\(commandCenter\)/);
 assert.doesNotMatch(appScript,/workspacePages\.home\.append\([^\n]*homeActions/);
});
test('duplicate records are not repeated across documents, archives, or student panel',()=>{
 assert.match(appScript,/uniqueLocal=new Map\(\)/);
 assert.match(appScript,/function docsCanonicalKey\(document\)/);
 assert.match(appScript,/const key=docsCanonicalKey\(d\)/);
 assert.match(appScript,/filter\(r=>r\.review_group!=='أصل عملي'\)/);
 assert.match(appScript,/const entries=new Map\(\)/);
 assert.match(appScript,/if\(r\.student_key===studentKey&&!editedSources\.has\(r\.source_record_id\)\)/);
 assert.match(appScript,/button\.onclick=\(\)=>openMigratedA4\(rec\.source_record_id\)/);
 assert.match(appScript,/docsView='works'/);
});

test('care records use authenticated student IDs and never guess matches from names',()=>{
 assert.match(worker,/if\(path==="\/api\/students\/source-record"\|\|path==="\/api\/students\/care\/categories"\|\|path==="\/api\/students\/care\/save"\|\|path==="\/api\/students\/care\/import"/);
 const start=worker.indexOf('if(path==="/api/students/care"){');
 const end=worker.indexOf('if(path==="/api/students/insights"){',start);
 assert.ok(start>0&&end>start);
 const route=worker.slice(start,end);
 assert.match(route,/matches\.size!==1/);
 assert.match(route,/byId\.get\(id\)/);
 assert.match(route,/byNumber\.get\(no\)/);
 assert.match(route,/source_table='counseling_cases'/);
 assert.doesNotMatch(route,/\b(?:INSERT|UPDATE|DELETE)\s+(?:INTO|FROM|\w+\s+SET)\b/);
 assert.match(page,/id="student360CareRecords"/);
 assert.match(appScript,/fetch\('\/api\/students\/care\?key='/);
 assert.match(appScript,/new Set\(studentCareIndex\[studentKey\]\?\.a4_ids\|\|\[\]\)/);
});

test('health and special-care filters use only source confirmed care flags',async()=>{
 const start=appScript.indexOf('function s360Flags(s){');
 const end=appScript.indexOf('function drawStudentFilters()',start);
 assert.ok(start>=0&&end>start);
 const vm=await import('node:vm');
 const sandbox={studentInsights:{},studentCareIndex:{}};
 vm.runInNewContext(appScript.slice(start,end)+'\nthis.flags=s360Flags',sandbox);
 const student={key:'athat:test',health_status:'',social_status:'',special_care_tags:[]};
 assert.equal(sandbox.flags(student).health,false);
 sandbox.studentCareIndex[student.key]={health:1,special:0};
 assert.equal(sandbox.flags(student).health,true);
 assert.equal(sandbox.flags(student).special,true);
 sandbox.studentCareIndex[student.key]={health:0,special:1};
 assert.equal(sandbox.flags(student).health,false);
 assert.equal(sandbox.flags(student).social,true);
});

test('student profile has four tabs and exactly one care section',()=>{
 assert.match(page,/id="studentProfileTabs"/);
 for(const section of ['basics','care','followup','documents'])assert.match(page,new RegExp('data-s360page="'+section+'"'));
 assert.equal((page.match(/id="student360CareRecords"/g)||[]).length,1);
 assert.match(appScript,/activateStudentProfileTab\('basics'\)/);
 assert.match(appScript,/const CARE_GROUPS=\[/);
 assert.match(appScript,/let studentInsights=/);
});
test('care import is user-scoped and does not create document copies',()=>{
 const start=worker.indexOf('if(path==="/api/students/care/import"){');
 const end=worker.indexOf('if(path==="/api/students"){',start);
 assert.ok(start>0&&end>start);
 const route=worker.slice(start,end);
 assert.match(route,/format!=="athat-student-care-v1"/);
 assert.match(route,/source_record_id/);
 assert.match(route,/byId\.get\(id\)/);
 assert.match(route,/byNo\.get\(number\)/);
 assert.match(route,/INSERT INTO docs_student_care\(user_id,student_key,tags_json,notes/);
 assert.doesNotMatch(route,/INSERT INTO docs_a4_records|INSERT INTO docs_a4_student_links/);
 assert.match(appScript,/studentCareImportFile/);
 assert.match(appScript,/fetch\('\/api\/students\/care\/import'/);
});

test('care categories are selectable, per-account custom, and saved on the original student',()=>{
 assert.match(appScript,/className='student-care-choice'/);
 assert.match(appScript,/chip\.setAttribute\('aria-pressed',String\(selected\.has\(label\)\)\)/);
 assert.match(appScript,/إضافة تصنيف جديد/);
 assert.match(appScript,/حفظ التصنيفات والرعاية/);
 assert.match(appScript,/fetch\('\/api\/students\/care\/save'/);
 const categories=worker.slice(worker.indexOf('if(path==="/api/students/care/categories"){'),worker.indexOf('if(path==="/api/students/care/save"){'));
 assert.match(categories,/docs_care_categories WHERE user_id=\?1/);
 assert.match(categories,/INSERT OR IGNORE INTO docs_care_categories\(user_id,category_name,group_name\)/);
 const save=worker.slice(worker.indexOf('if(path==="/api/students/care/save"){'),worker.indexOf('if(path==="/api/students/care/import"){'));
 assert.match(save,/students\.some\(s=>s\.key===key\)/);
 assert.match(save,/INSERT INTO docs_student_care\(user_id,student_key,tags_json,notes,source,updated_at\)/);
 assert.doesNotMatch(save,/INSERT INTO docs_a4_records|UPDATE docs_a4_records|DELETE FROM docs_a4_records/);
});

test('student timeline links directly to the actual source record with an in-place editor',()=>{
 assert.match(page,/id="student360RealRecord"/);
 assert.match(page,/id="s360RealBack"/);
 assert.match(page,/id="s360RealPrint"/);
 assert.match(page,/id="s360RealSave"/);
 assert.match(appScript,/link\.onclick=\(\)=>openRealStudentRecord\(item,link\)/);
 assert.match(appScript,/open\.onclick=\(\)=>openRealStudentRecord\(item,open\)/);
 assert.match(appScript,/await openGuidanceRecord\(type,id\)/);
 assert.match(appScript,/window\.print\(\)/);
 assert.match(appScript,/function returnToStudentRecord\(\)/);
 assert.match(appScript,/activateStudentProfileTab\('followup'\)/);
 assert.match(appScript,/window\.scrollTo\(\{top:studentRecordScroll/);
 assert.doesNotMatch(appScript.slice(appScript.indexOf('async function openRealStudentRecord('),appScript.indexOf("$('s360RealSave').onclick=")),/createNativeFromA4|docs\.push|db\.transaction/);
});
test('source record edits are authenticated, scoped to the actual student, and do not rewrite ATHAT originals',()=>{
 assert.match(worker,/if\(path==="\/api\/students\/source-record"\|\|path==="\/api\/students\/care\/categories"/);
 const begin=worker.indexOf('if(path==="/api/students/source-record"){');
 const finish=worker.indexOf('if(path==="/api/students/360"){',begin);
 assert.ok(begin>0&&finish>begin);
 const api=worker.slice(begin,finish);
 assert.match(api,/students\.find\(x=>x\.key===key\)/);
 assert.match(api,/athat_import_records WHERE user_id=\?1 AND source_table=\?2 AND source_record_id=\?3/);
 assert.match(api,/RECORD_NOT_LINKED/);
 assert.match(api,/INSERT INTO docs_student_record_edits\(user_id,student_key,source_table,source_record_id,fields_json/);
 assert.doesNotMatch(api,/UPDATE athat_import_records|INSERT INTO docs_a4_records|DELETE FROM/);
});

test('portfolio opens all account records and does not inherit stale filters',()=>{
 assert.match(appScript,/function activateDocsTab\(nextTab\)/);
 assert.match(appScript,/if\(tab==='portfolio'\)/);
 assert.match(appScript,/\$\('search'\)\.value=''/);
 assert.match(appScript,/\$\('nativeDocsLink'\)\.value='all'/);
 assert.match(appScript,/\['portfolio','ملف الإنجاز'\]/);
 assert.match(appScript,/if\(view==='portfolio'\)activateDocsTab\('portfolio'\)/);
 assert.match(appScript,/loadGuidanceRecords\(\)\.catch/);
 assert.match(appScript,/جارٍ استرجاع أعمال حسابك لملف الإنجاز/);
 assert.match(appScript,/if\(isPortfolio\)\{docsRenderProfessionalPortfolio\(allOriginals\);return;\}/);
});

test('legacy account controls no longer call removed ATHAT APIs',()=>{
 assert.doesNotMatch(appScript,/fetch\('\/api\/students\/a4-sync'/);
 assert.doesNotMatch(appScript,/fetch\('\/api\/students\/source-record/);
 assert.doesNotMatch(appScript,/fetch\('\/api\/sample-from-athat'/);
 assert.match(appScript,/await openGuidanceRecord\(type,id\)/);
 assert.match(appScript,/await docsMirrorCycle\(\)/);
});
test('portfolio exports only aggregate projection into isolated A4 print window',()=>{
 const print=appScript.slice(appScript.indexOf('function docsPrintProfessionalPortfolio(summary,approved=[]){'),appScript.indexOf('function docsPreviewTermPortfolio(summary,isCurrent,evidence=[]){'));
 assert.match(appScript,/const summary=window\.docsFieldwork\.buildTermPortfolioShare\(model\)/);
 assert.match(appScript,/docsPreviewTermPortfolio\(summary,samePreviewScope,\[\.\.\.proofs\.values\(\)\]\.slice\(0,6\)\)/);
 assert.match(appScript,/if\(!isCurrent\(\)\)\{dialog.close\(\);return;\}\s*if\(!busy\)docsPrintProfessionalPortfolio\(summary,\[\.\.\.picked\.values\(\)\]\)/);
 assert.match(print,/win\.opener=null/);
 assert.match(print,/size:A4/);
 assert.match(print,/docsPortfolioMarkup\(summary,approved\)/);
 assert.match(print,/win\.print\(\)/);
 assert.doesNotMatch(print.split('win.print();')[0],/printOriginalA4Docs|originalA4SourceModel|selectedGuidance|selectedA4/);
 assert.match(appScript,/\$\('backupBtn'\)\.onclick=\(\)=>\{workspaceGoto\('settings'\)/);
});

test('pairing shortcut reveals Sync settings instead of scrolling a hidden panel',()=>{
 assert.match(appScript,/dsGet\('dsPairOpen'\)\.onclick=\(\)=>\{dsOpenTab\('sync'\)/);
 assert.match(appScript,/athat-docs-settings-open/);
});

test('read-only save and sync indicators never intercept navigation clicks',()=>{
 assert.match(page,/\.docs-live-indicators\{position:sticky;top:0;z-index:20;pointer-events:none;/);
 assert.match(page,/#workspaceNav\{position:fixed!important/);
});


test('migrated originals inherit a unique student number and retain confirmed source links',()=>{
 const start=appScript.indexOf('function docsMigratedStudentNumbers()');
 const end=appScript.indexOf('\n}',appScript.indexOf('function nativeA4Rows()',start))+2;
 const code=appScript.slice(start,end);
 const original=(source_record_id,migration_student_no,student_key='')=>({source_record_id,migration_student_no,student_key,review_group:'أصل عملي'});
 const result=runInNewContext(code+';nativeA4Rows()',{
  docsLatinDigits:String,
  studentIndex:[{student_no:'101',key:'student-a'},{student_no:'202',key:'student-b'},{student_no:'202',key:'student-c'}],
  migratedA4Records:[original('unique','101'),original('duplicate','202'),original('confirmed','202','student-c'),original('conflict','101','student-a'),original('conflict','101','student-b')]
 });
 assert.deepEqual(Array.from(result,row=>[row.source_record_id,row.student_key]),[
  ['unique','student-a'],['duplicate',''],['confirmed','student-c'],['conflict','']
 ]);
});

test('article workspace is a private read-only projection and editing stays in forms',()=>{
 assert.match(appScript,/workspacePages\.forms\.append\(formsHeader,originalTemplates,programBundle,originalEditor\)/);
 assert.match(appScript,/docsReadArticle\('local',d\.id\)/);
 assert.match(appScript,/docsReadArticle\('a4',d\.source_record_id\)/);
 assert.match(appScript,/docsReadArticle\('guidance',record\.source_record_id,record\.source_table\)/);
 const read=appScript.slice(appScript.indexOf('async function docsReadArticle('),appScript.indexOf('function docsReturnArticle('));
 assert.match(read,/owner===activeUser&&db===connection/);
 assert.match(read,/editRecord=\(\)=>edit\(record\)/);
 assert.match(read,/printOriginalA4Docs\(\[\],\[model\]\)/);
 assert.doesNotMatch(read,/\b(?:task|docsSaveUpdated)\(/);
});

test('private article has a local guarded PDF share action and direct editing',()=>{assert.match(appScript,/docsShareArticlePDF\(model,valid\)/);assert.match(appScript,/await docsBulkRasterRecord\(model,writer,guard,warnings\)/);assert.match(appScript,/if\(!valid\(\)\|\|closed\|\|!file\)return/);assert.match(appScript,/navigator\.share\(\{files:\[file\],title:model\.title\}\)/);assert.match(appScript,/document\.addEventListener\('athat-docs-logout',logout/);assert.match(appScript,/printOriginalA4Docs\(\[\],\[model\]\)/);assert.match(appScript,/await editRecord\(\)/);});

test('professional domain projection is exclusive and leaves unknown kinds in the library',()=>{
 const source=appScript.match(/function docsRecordDomain\(kind\)\{[\s\S]*?\n\}(?=\nfunction docsGroupMatches)/)?.[0];
 assert.ok(source);
 const classify=runInNewContext(source+'\ndocsRecordDomain');
 for(const [kind,expected] of [
  ['خطة تعديل السلوك','behavior'],['تحويل بسبب التأخر أو الغياب','behavior'],
  ['مقابلة ولي أمر الطالب','committees'],['محضر لجنة التوجيه الطلابي','committees'],
  ['خطة مقابلة طلابية','cases'],['الحالات الاجتماعية','cases'],['الإحالات والمتابعة','cases'],
  ['تحليل النتائج','measure'],['الاستبانات','measure'],['قياس الأثر','measure'],
  ['خطة التوجيه الطلابي','plans'],['البرامج والأعمال','plans'],
  ['سجل التقارير الإرشادية في نور — العمل اليومي','plans'],
  ['فهرس المستندات','library'],['نوع غير معروف','library'],['','library']
 ]) assert.equal(classify(kind),expected,kind);
 assert.match(appScript,/docsRecordDomain\(kind\)===docsCategoryGroup/);
 assert.match(appScript,/if\(id==='measure'\)\{workspaceGoto\('measure'\);return\}/);
});
