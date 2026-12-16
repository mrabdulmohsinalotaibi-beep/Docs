// Dropbox is opt-in, using the existing local export format and review flow.
docsMountDropboxBackup({
 root:dsPanel('Storage'),onLinked:()=>{workspaceGoto('settings');dsOpenTab('storage');},
 getSession:()=>({accountId:activeUser,connection:db,ready:Boolean(activeUser&&db&&!docsSessionLeaving&&!docsSaveInFlight&&!docsEditorDirty)}),
 collect:async(session,guard)=>{
  if(!guard())throw Error('تغير الحساب');
  const owner=session.accountId;
  const [documents,snapshots,deletions,messages,planFiles,mirrorResponses,mirrorFiles]=await Promise.all([all(),dsStoreItems('cloudSnapshots'),dsStoreItems('deletions'),docsBackupExtra('athat-docs-message-center-v1-'+owner,'messages'),docsBackupExtra('athat-docs-planfiles-v1-'+owner,'files'),docsMirrorGetAll('responses'),docsBackupExtra('athat-docs-account-mirror-v1-'+owner,'files')]);
  if(!guard())throw Error('تغير الحساب');
  return {app:'ATHAT-DOCS-LOCAL-FULL',version:3,accountId:owner,createdAt:new Date().toISOString(),documents,snapshots,deletions,messages,planFiles,mirrorResponses,mirrorFiles,localSettings:docsBackupSettings()};
 }
});
