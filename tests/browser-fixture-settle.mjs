// A synthetic account starts mirror reads 1.2 s after login. Wait for actual
// fixture fetch promises to finish before a test-only reload; no errors are ignored.
export async function watchFixtureNetwork(page,origin){
 await page.addInitScript(fixtureOrigin=>{
  const real=window.fetch,state={pending:0,last:performance.now(),paths:new Map()};
  window.docsTestFixtureNetwork=state;
  window.fetch=function(input,init){
   const address=typeof input==='string'?input:input?.url||input?.href;
   let url;try{url=new URL(address,location.href)}catch{}
   if(!url||url.origin!==fixtureOrigin||!url.pathname.startsWith('/api/'))return real.call(this,input,init);
   state.pending++;state.last=performance.now();const key=url.pathname;
   state.paths.set(key,(state.paths.get(key)||0)+1);
   const settled=()=>{
    state.pending--;state.last=performance.now();
    const count=state.paths.get(key)||0;if(count>1)state.paths.set(key,count-1);else state.paths.delete(key);
   };
   try{return real.call(this,input,init).finally(settled)}catch(error){settled();throw error}
  };
 },origin);
 return async function settleFixtureNetwork(){
  // Allow the actual delayed mirror startup to run before calling this an idle page.
  await new Promise(resolve=>setTimeout(resolve,1900));
  try{await page.waitForFunction(()=>{const s=window.docsTestFixtureNetwork;return s?.pending===0&&performance.now()-s.last>=400},null,{timeout:5500});}
  catch(error){
   const paths=await page.evaluate(()=>Array.from(window.docsTestFixtureNetwork?.paths||[]));
   throw Error('Synthetic account fetches did not settle before navigation: '+JSON.stringify(paths),{cause:error});
  }
 };
}
