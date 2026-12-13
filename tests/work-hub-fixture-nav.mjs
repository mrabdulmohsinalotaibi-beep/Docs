// Exercise the public authenticated navigation used by a person, not internal workspace state.
export async function openSections(page){
 if(await page.locator('#docsEditorialHome').isVisible())return;
 const menu=page.locator('#docsFixedMenu');
 await menu.waitFor({state:'visible'});
 if(!await menu.evaluate(el=>el.open))await menu.locator('summary').click();
 if(await menu.locator('#docsLayoutSwitch').getByText('العودة إلى الواجهة السابقة',{exact:true}).count()){
  await menu.locator('#docsLayoutSwitch').click();
  await page.waitForURL(/layout=classic/);
  await page.locator('#appMain').waitFor({state:'visible'});
  if(!await menu.evaluate(el=>el.open))await menu.locator('summary').click();
 }
 await menu.locator('#docsSectionsMenu').click();
 await page.locator('#docsEditorialHome').waitFor({state:'visible'});
}
