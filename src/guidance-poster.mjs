const DOCS_POSTER_KIND='منشور توعوي';
const docsPosterAudiences={parents:'أولياء الأمور',students:'الطلاب',staff:'منسوبو المدرسة'};
const docsPosterPalettes={
 copper:{label:'نحاسي وعاجي',paper:'#fbf6ee',mast:'#573719',week:'#9b4e2e',school:'#f2e1c8',logo:'#e3c6ae',ink:'#302218',tints:['#bb8350','#e5b990','#9a6444','#eee1c9']},
 plum:{label:'برقوقي ورملي',paper:'#fbf5ef',mast:'#503345',week:'#8c4c61',school:'#f0decd',logo:'#ead7dc',ink:'#3c2935',tints:['#a26a83','#dbb3ba','#835a6f','#e4cfad']},
 olive:{label:'زيتوني وذهبي',paper:'#f9f6e8',mast:'#3d4b32',week:'#8d622e',school:'#e7e7cd',logo:'#e8d6b9',ink:'#2f3725',tints:['#818d63','#cfb280','#ad9760','#dfdec0']}
};
const docsPosterPalette=key=>Object.hasOwn(docsPosterPalettes,key)?docsPosterPalettes[key]:docsPosterPalettes.copper;
const docsPosterText=(v,n)=>String(v??'').trim().slice(0,n);
function docsPosterSchool(value){
 const school=docsPosterText(value,100).replace(/\s+/g,' ');
 // Normalize only the known short label, not the institution setting or other schools.
 if(/^(?:(?:المدرسة|متوسطة) )?العلاء بن الحضرمي(?: المتوسطة)?$/.test(school))return 'متوسطة العلاء بن الحضرمي';
 return school;
}
function docsPosterModel(raw={}){
 return {title:docsPosterText(raw.title,105),intro:docsPosterText(raw.intro,150),body:docsPosterText(raw.body,850),reminder:docsPosterText(raw.reminder,145),
  date:docsPosterText(raw.date,20),school:docsPosterSchool(raw.school),
  orientation:raw.orientation==='landscape'?'landscape':'portrait',palette:Object.hasOwn(docsPosterPalettes,raw.palette)?raw.palette:'copper',
  audience:Object.hasOwn(docsPosterAudiences,raw.audience)?raw.audience:'parents',
  programId:docsPosterText(raw.programId,200),programTitle:docsPosterText(raw.programTitle,180),week:Number.isInteger(raw.week)&&raw.week>=1&&raw.week<=18?raw.week:null};
}
function docsPosterConfirmed(items){
 const ids=new Set(items.filter(d=>d.kind===DOCS_POSTER_KIND&&d.poster?.audience==='parents'&&d.poster?.confirmedAt).map(d=>d.poster.originalId||d.id));
 return ids.size;
}
const docsPosterLogoBounds=new WeakMap();
function docsPosterVisibleLogo(image){
 const src=image.currentSrc||image.src,cached=docsPosterLogoBounds.get(image);
 if(cached?.src===src)return cached;
 const width=image.naturalWidth,height=image.naturalHeight,thumb=document.createElement('canvas');
 const scale=Math.min(160/width,160/height,1),w=thumb.width=Math.max(1,Math.ceil(width*scale)),h=thumb.height=Math.max(1,Math.ceil(height*scale));
 let box={src,x:0,y:0,w:width,h:height};
 try{
  const ctx=thumb.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0,w,h);
  const alpha=ctx.getImageData(0,0,w,h).data;let l=w,t=h,r=-1,b=-1;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(alpha[(y*w+x)*4+3]){
   l=Math.min(l,x);t=Math.min(t,y);r=Math.max(r,x);b=Math.max(b,y);
  }
  if(r>=l&&b>=t){
   // Conservative outward rounding leaves all artwork intact, including faint edge pixels.
   const x=Math.max(0,Math.floor((l-1)*width/w)),y=Math.max(0,Math.floor((t-1)*height/h));
   box={src,x,y,w:Math.min(width,Math.ceil((r+2)*width/w))-x,h:Math.min(height,Math.ceil((b+2)*height/h))-y};
  }
 }catch{/* A non-readable image can still be drawn without cropping its margins. */}
 docsPosterLogoBounds.set(image,box);return box;
}
function docsPosterCanvas(canvas,raw,logo){
 const p=docsPosterModel(raw),c=docsPosterPalette(p.palette),land=p.orientation==='landscape';
 const w=land?1123:794,h=land?794:1123;canvas.width=w*2;canvas.height=h*2;
 const ctx=canvas.getContext('2d');if(!ctx)throw Error('تعذر رسم المنشور في هذا المتصفح.');
 ctx.scale(2,2);
 const font=(weight,size)=>{ctx.font=weight+' '+size+'px Tahoma, Arial, sans-serif';ctx.direction='rtl';ctx.textAlign='right';ctx.textBaseline='top';};
 function box(x,y,bw,bh,color,r=16){ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(x,y,bw,bh,r);ctx.fill();}
 function split(text,limit){
  const lines=[];
  for(const part of String(text).split('\n')){
   let line='';
   for(const word of part.split(/\s+/)){
    if(!word)continue;
    const next=line?line+' '+word:word;
    if(ctx.measureText(next).width<=limit){line=next;continue}
    if(line){lines.push(line);line='';}
    for(const char of word){
     if(line&&ctx.measureText(line+char).width>limit){lines.push(line);line='';}
     line+=char;
    }
   }
   lines.push(line);
  }
  return lines;
 }
 const put=(lines,right,y,spacing,color,limit)=>{
  ctx.fillStyle=color;lines.forEach((l,i)=>ctx.fillText(l,right,y+i*spacing,limit));
 };
 const fit=(text,x,y,bw,bh,opts={})=>{
  const {size=26,min=16,weight='400',spacing=1.57,color=c.ink,center=false}=opts;
  for(let px=size;px>=min;px--){
   font(weight,px);const lines=split(text,bw),step=px*spacing;
   if(lines.length*step>bh)continue;
   ctx.textAlign=center?'center':'right';put(lines,center?x+bw/2:x+bw,y,step,color,bw);return true;
  }
  return false;
 };
 const M=38,W=w-M*2,G=11,top=111,head=land?131:170,brandW=Math.round(W*.32),weekW=land?102:91,bodyY=M+top+G+head+G+18+G;
 ctx.fillStyle=c.paper;ctx.fillRect(0,0,w,h);
 box(M,M,brandW,top,'#ffffff');box(M+brandW+G,M,W-brandW-G,top,c.school);
 const mark=docsPosterVisibleLogo(logo),ratio=Math.min((brandW-24)/mark.w,(top-18)/mark.h);
 const brandMarkW=mark.w*ratio,brandMarkH=mark.h*ratio;
 ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
 ctx.drawImage(logo,mark.x,mark.y,mark.w,mark.h,M+(brandW-brandMarkW)/2,M+(top-brandMarkH)/2,brandMarkW,brandMarkH);
 fit('المدرسة',M+brandW+25,M+11,W-brandW-45,22,{size:15,min:13,weight:'700',spacing:1.18});
 const schoolOk=fit(p.school||'مستندات الذات',M+brandW+25,M+37,W-brandW-45,49,{size:25,min:13,weight:'800',spacing:1.18});
 const hy=M+top+G,mainX=M+weekW+G,mainW=W-weekW-G;
 box(M,hy,weekW,head,c.week);box(mainX,hy,mainW,head,c.mast);
 fit(p.week?'الأسبوع':'الفئة',M+6,hy+head/2-29,weekW-12,25,{size:16,min:13,color:'#fff',center:true,weight:'700'});
 fit(p.week?String(p.week).replace(/\d/g,n=>'٠١٢٣٤٥٦٧٨٩'[+n]):docsPosterAudiences[p.audience],M+6,hy+head/2,weekW-12,45,{size:p.week?31:15,min:12,color:'#fff',center:true,weight:'700'});
 fit('منشور توعوي · '+docsPosterAudiences[p.audience],mainX+22,hy+16,mainW-44,25,{size:17,min:15,color:'#fff'});
 const titleOk=fit(p.title||'عنوان المنشور',mainX+22,hy+48,mainW-44,head-55-(p.intro?31:0),{size:land?32:37,min:18,weight:'800',color:'#fff',spacing:1.25});
 const introOk=!p.intro||fit(p.intro,mainX+22,hy+head-39,mainW-44,36,{size:16,min:12,color:'#fff',spacing:1.25});
 const stripeY=hy+head+G,stripeW=(W-3*G)/4;c.tints.forEach((v,i)=>box(M+i*(stripeW+G),stripeY,stripeW,15,v,8));
 const footerY=h-99,bodyEnd=footerY-18-(p.reminder?73:0);
 box(M,bodyY,W,bodyEnd-bodyY,'#ffffff',20);
 const bodyOk=fit(p.body||'نص المنشور يظهر هنا',M+25,bodyY+24,W-50,bodyEnd-bodyY-42,{size:land?24:27,min:17,spacing:1.6});
 let reminderOk=true;
 if(p.reminder){box(M,bodyEnd+10,W,63,c.school,15);box(w-M-6,bodyEnd+13,4,57,c.week,2);reminderOk=fit(p.reminder,M+18,bodyEnd+21,W-42,43,{size:20,min:13,spacing:1.4,weight:'700'});}
 box(M,footerY,W,66,c.school,15);
 const sign=p.school?'التوجيه الطلابي ب'+p.school:'التوجيه الطلابي';
 const footerOk=fit(sign,M+W*.125,footerY+(p.date?9:21),W*.75,35,{size:21,min:13,weight:'700',spacing:1.24,center:true});
 if(p.date){
  font('400',13);ctx.fillStyle=c.ink;ctx.fillText('التاريخ الهجري: '+p.date,w-M-13,footerY+47,W*.5);
 }
 return schoolOk&&titleOk&&introOk&&bodyOk&&reminderOk&&footerOk;
}
