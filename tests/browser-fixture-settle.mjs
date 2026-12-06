// A synthetic account starts mirror reads 1.2 s after login. Wait for it to settle,
// rather than interrupting it with a test-only reload that WebKit reports as CORS.
export function watchFixtureNetwork(page,origin){
 const inFlight=new Set();
 let lastChange=0;
 const owns=request=>{
  const url=new URL(request.url());return url.origin===origin&&url.pathname.startsWith('/api/');
 };
 page.on('request',r=>{if(owns(r)){inFlight.add(r);lastChange=Date.now();}});
 const done=r=>{if(inFlight.delete(r))lastChange=Date.now()};
 page.on('requestfinished',done);page.on('requestfailed',done);
 return async function settleFixtureNetwork(){
  const start=Date.now(),earliest=start+1900,deadline=start+6500;
  for(;;){
   const now=Date.now();
   if(now>=earliest&&inFlight.size===0&&now-lastChange>=450)return;
   if(now>=deadline)throw Error('Synthetic account requests did not settle before navigation ('+inFlight.size+' active).');
   await new Promise(resolve=>setTimeout(resolve,40));
  }
 };
}
