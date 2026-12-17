// Dropbox is opt-in, using the existing local export format and review flow.
docsMountDropboxBackup({
 root:dsPanel('Storage'),onCloudAvailable:()=>say('توجد نسخة Dropbox مشفرة لهذا الحساب؛ افتح حماية شغلك لاسترجاعها على هذا الجهاز.'),onLinked:()=>{workspaceGoto('settings');dsOpenTab('storage');},
 getSession:()=>({accountId:activeUser,connection:db,cloudDiscovery:docsDropboxAutoDiscoveryEnabled,ready:Boolean(activeUser&&db&&!docsSessionLeaving&&!docsSaveInFlight&&!docsEditorDirty)}),
 restoreMissing:async(backup,session,guard)=>{
  const result=await dbxRestoreLocal(backup,session,guard,docsFullRestoreItemAllowed);
  if(guard())await refresh();if(guard())await dsShowStorage();return result;
 },
 collect:async(session,guard)=>{
  if(!guard())throw Error('تغير الحساب');
  const owner=session.accountId;
  const [documents,snapshots,deletions,messages,planFiles,mirrorResponses,mirrorFiles]=await Promise.all([all(),dsStoreItems('cloudSnapshots'),dsStoreItems('deletions'),docsBackupExtra('athat-docs-message-center-v1-'+owner,'messages'),docsBackupExtra('athat-docs-planfiles-v1-'+owner,'files'),docsMirrorGetAll('responses'),docsBackupExtra('athat-docs-account-mirror-v1-'+owner,'files')]);
  if(!guard())throw Error('تغير الحساب');
  return {app:'ATHAT-DOCS-LOCAL-FULL',version:3,accountId:owner,createdAt:new Date().toISOString(),documents,snapshots,deletions,messages,planFiles,mirrorResponses,mirrorFiles,localSettings:docsBackupSettings()};
 }
});
