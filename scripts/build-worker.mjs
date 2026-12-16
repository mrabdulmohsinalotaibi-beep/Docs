import {readFile, writeFile} from 'node:fs/promises';
import {Script} from 'node:vm';
import {docsDarkScreen} from './docs-dark-screen.mjs';

// Keep the standalone Worker deployable without changing its bindings or entry point.
const root = new URL('../', import.meta.url);
const pageSource = await readFile(new URL('src/page.html', root), 'utf8');
const mobileMarker = '<!-- DOCS_MOBILE_DENSITY -->';
const mobileDensity = await readFile(new URL('src/mobile-density.css', root), 'utf8');
if(pageSource.split(mobileMarker).length!==2||/<\/style/i.test(mobileDensity))throw Error('Invalid mobile density stylesheet');
const workTableCSS=await readFile(new URL('src/work-table.css',root),'utf8');
const workTableSrc=(await readFile(new URL('src/work-table.mjs',root),'utf8')).replace(/^export /gm,'');
const workTableBundle='window.docsWorkTable=(()=>{'+workTableSrc+';return Object.freeze({mountWorkTable,mountWorkHomeSummary,workTableMetadataId,workTableMetadataValid,workColumnConfig,workColumnSettingsValid,workColumnProperties,workColumnValue,WORK_TABLE_METADATA_KIND,WORK_TABLE_EDITABLE_STATUS,WORK_TABLE_BATCH_LIMIT});})();';
const workTableMarker='<!-- DOCS_WORK_TABLE -->';
if(pageSource.split(workTableMarker).length!==2||/<\/style/i.test(workTableCSS)||/<\/script/i.test(workTableBundle))throw Error('Invalid work table bundle');
const pageWithDensity = pageSource.replace(mobileMarker, () => '<style id="docs-mobile-density">'+mobileDensity+'</style>').replace(workTableMarker,()=>'<style>'+workTableCSS+'</style><script>'+workTableBundle+'</script>');

const modules = ['fieldwork-case-engine.mjs','fieldwork-case-crypto.mjs','fieldwork-case-encrypted-repository.mjs','fieldwork-case-view.mjs','fieldwork-attendance-import.mjs','behavior-pdf-import.mjs','professional-portfolio.mjs'];
const parts = await Promise.all(modules.map(async name => {
  const source = await readFile(new URL('src/'+name, root), 'utf8');
  return source.replace(/^import .*;$/gm,'').replace(/^export /gm,'');
}));
const bundle = 'window.docsFieldwork = (() => {\n'+parts.join('\n')+'\nreturn Object.freeze({unlockCaseCipher,encryptedCaseRepository,projectFieldworkCases,previewAttendance,commitAttendanceBatch,attendanceHijri,behaviorPdfColumns,behaviorPdfPage,behaviorPdfDate,behaviorPdfMatches,behaviorPdfFingerprint,behaviorPdfRepository,buildProfessionalPortfolio,buildProfessionalHighlights,buildTermPortfolio,buildTermPortfolioShare,termPortfolioDetails,termPortfolioPublicEvidence});\n})();';
new Script(bundle,{filename:'fieldwork-bundle.js'});
if (bundle.includes('</script')) throw Error('Unsafe inline bundle');
const marker = '<!-- DOCS_FIELDWORK_BUNDLE -->';
if (pageSource.split(marker).length !== 2) throw Error('Missing fieldwork bundle marker');
const recoveryModules = [["account-recovery-export.mjs","collectRecoveryExport,browserRecoveryReaders"],["account-recovery-envelope.mjs","sealRecoveryStaging,openRecoveryStaging"],["guidance-recovery-stage.mjs","stageGuidanceRecovery,stageAccountRecovery"],["account-recovery-commit.mjs","commitRecoveryFromVerifiedFile"],["account-recovery-preview-ui.mjs","mountAccountRecoveryPreview"]];
const recoveryParts = await Promise.all(recoveryModules.map(async ([name,exposed])=>{
  const source=await readFile(new URL('src/'+name,root),'utf8');
  return '(()=>{\n'+(name==='account-recovery-commit.mjs'?'const {openRecoveryStaging,stageAccountRecovery}=api;\n':'')+source.replace(/^import .*;$/gm,'').replace(/^export /gm,'')+'\nreturn {'+exposed+'};})()';
}));
const recoveryBundle='window.docsAccountRecovery=(()=>{const api={};'+recoveryParts.map(part=>'Object.assign(api,'+part+');').join('')+'return Object.freeze(api);})();';
new Script(recoveryBundle,{filename:'account-recovery-bundle.js'});
if(recoveryBundle.includes('</script'))throw Error('Unsafe recovery bundle');
const accountExcelSource=await readFile(new URL('src/account-excel-export.mjs',root),'utf8');
const accountExcelBundle='window.docsAccountExcel=(()=>{'+accountExcelSource.replace(/^export /gm,'')+';return Object.freeze({buildAccountXlsx});})();';
new Script(accountExcelBundle,{filename:'account-excel-bundle.js'});
if(accountExcelBundle.includes('</script'))throw Error('Unsafe account Excel bundle');
const workdayModule=(await readFile(new URL('src/workday-links.mjs',root),'utf8')).replace(/^export /gm,'');
const insertWorkday=source=>{
  if(source.split('/* DOCS_WORKDAY_LINK_HELPERS */').length!==2)throw Error('Missing workday helper marker');
  return source.replace('/* DOCS_WORKDAY_LINK_HELPERS */',()=>workdayModule);
};
const lockSources=await Promise.all(['app-lock-verifier.mjs','app-lock-session.mjs','app-lock-view.mjs'].map(async name=>
  (await readFile(new URL('src/'+name,root),'utf8')).replace(/^import .*;$/gm,'').replace(/^export /gm,'')));
const screenLockBundle='window.docsScreenLock=(()=>{'+lockSources.join('\n')+';return Object.freeze({mountDocsScreenLock});})();';
new Script(screenLockBundle,{filename:'screen-lock-bundle.js'});
if(screenLockBundle.includes('</script'))throw Error('Unsafe screen lock bundle');
const posterMarker='/* DOCS_GUIDANCE_POSTER */';
if(pageSource.split(posterMarker).length!==2)throw Error('Missing guidance poster marker');
const poster=await readFile(new URL('src/guidance-poster.mjs',root),'utf8');
if(/<\/script/i.test(poster))throw Error('Unsafe guidance poster module');
const behaviorView=await readFile(new URL('src/behavior-pdf-view.js',root),'utf8');
const behaviorMarker='/* DOCS_BEHAVIOR_PDF_VIEW */';
if(pageSource.split(behaviorMarker).length!==2||/<\/script/i.test(behaviorView))throw Error('Invalid behavior PDF view');
const dropboxClientSource=await readFile(new URL('src/dropbox-backup.js',root),'utf8');
const dropboxMountSource=await readFile(new URL('src/dropbox-mount.js',root),'utf8');
const dropboxAnchor='function dsOpenTab(key){';
const storageAnchor="dsPanel(suffix).hidden=name!==key});";
if(pageSource.split(dropboxAnchor).length!==2||pageSource.split(storageAnchor).length!==2||/<\/script/i.test(dropboxClientSource+dropboxMountSource))throw Error('Invalid Dropbox client bundle');
const page = insertWorkday(docsDarkScreen(pageWithDensity)).replace(posterMarker,()=>poster).replace(behaviorMarker,()=>behaviorView).replace(marker,()=>'<script>'+bundle+'</script><script>'+recoveryBundle+'</script><script>'+accountExcelBundle+'</script><script>'+screenLockBundle+'</script>').replace(dropboxAnchor,()=>dropboxClientSource+'\n'+dropboxMountSource+'\n'+dropboxAnchor).replace(storageAnchor,()=>storageAnchor+"\n if(key==='storage')queueMicrotask(()=>document.dispatchEvent(new Event('athat-docs-dropbox-settings')));");
const brandFiles = ['brand','icon-192','icon-512','mask-192','mask-512'];
const brandAssets = Object.fromEntries(await Promise.all(brandFiles.map(async name =>
  [name,(await readFile(new URL('assets/copper/'+name+'.png',root))).toString('base64')])));
const brandMarker = '/* DOCS_HULUL_BRAND_ASSETS */{}';
const runtimeSource = await readFile(new URL('src/worker-runtime.js', root), 'utf8');
if(runtimeSource.split(brandMarker).length!==2)throw Error('Missing amber brand assets marker');
const autoSyncMarker = '/* DOCS_AUTO_SYNC_CLIENT */""';
const autoSyncSource = await readFile(new URL('src/auto-sync.js',root),'utf8');
new Script(autoSyncSource,{filename:'auto-sync.js'});
if(runtimeSource.split(autoSyncMarker).length!==2)throw Error('Invalid auto sync build marker');
const pdfModuleMarker='/* DOCS_BEHAVIOR_PDF_MODULES */{}';
if(runtimeSource.split(pdfModuleMarker).length!==2)throw Error('Invalid behavior PDF route marker');
const pdfModules=Object.fromEntries(await Promise.all(['pdf.min.mjs','pdf.worker.min.mjs'].map(async n=>[n,(await readFile(new URL('vendor/pdfjs/'+n+'.gz',root))).toString('base64')])));
const dropboxServerSource=await readFile(new URL('src/dropbox-oauth.js',root),'utf8');
const dropboxServerMarker='/* DOCS_DROPBOX_SERVER */';
if(runtimeSource.split(dropboxServerMarker).length!==2)throw Error('Missing Dropbox OAuth marker');
const runtime = insertWorkday(runtimeSource).replace(dropboxServerMarker,()=>dropboxServerSource).replace(brandMarker,()=>JSON.stringify(brandAssets)).replace(autoSyncMarker,()=>JSON.stringify(autoSyncSource)).replace(pdfModuleMarker,()=>JSON.stringify(pdfModules));
for (const [index, match] of [...page.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].entries()) {
  new Script(match[1], {filename: `page-inline-${index + 1}.js`});
}
const generated = `const PAGE=${JSON.stringify(page)};\n${runtime}`;
const target = new URL('worker.js', root);
if (process.argv.includes('--check')) {
  if (await readFile(target, 'utf8') !== generated) {
    throw new Error('worker.js is out of date. Run node scripts/build-worker.mjs');
  }
  console.log('worker.js matches its sources; inline scripts parse.');
} else {
  await writeFile(target, generated);
  console.log('Built worker.js from src/page.html and src/worker-runtime.js');
}
