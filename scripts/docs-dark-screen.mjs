// Add screen theme hooks without changing the original declaration's fallback.
// The hooks are unset in monochrome, print, and the official paper canvas.
const neutrals={
 background:{
  surface:'fff ffffff white fffefa fffdfa fffdf8 fffaf4 f7f6f2 f9f5eb f8f6f1 f8f5ee f2f6f8ee ffffff13',
  raised:'ece9e0 edf5f9 d8e5eb f0f7f1 e5f1fa eee eeeeee f1f1f1 f4f4f4 f5f5f5 ededed ececec efefef faf6f0 ddd dddee0',
  action:'155b88 143e58 203b49 2479a4 526773 484443 262626 222 333 171717 181818 111 161616 39332d 363636 4a4a4a'
 },
 color:{
  text:'155b88 484443 262626 181818 222 203b49 27241c 111 171717 1c1c1c 191919 2b2928 24567a',
  muted:'526773 555 625d59 444 625e5b 6b6764 176895 41474b 605b57 534d46 5f564c 605b57',
  contrast:'fff ffffff white edf5f9 d8e5eb eee f1e9dc'
 },
 border:{
  border:'d8e5eb edf5f9 dedbd4 ded7ca d9d6cf d5d1c8 d4d0c8 e6e2dc d9d4c9 a49174 bfae94 b5b1aa e9e5dd eee ccc aaa ddd 999 c8c8c8 d1d1d1 c9c9c9 c5c5c5 d0d0d0 cacaca bababa bdbdbd bbb 575757 525252 777 fff white',
  accent:'155b88 197ab9 a58b50 d99120 f4a11e d1974d d6aa69 526773 484443 262626 181818 171717 222 555'
 }
};
const property=/(^|[;{])([\s\n]*(background(?:-color)?|color|border(?:-(?:block|inline|top|bottom|left|right)(?:-(?:start|end))?)?(?:-color)?|outline(?:-color)?|accent-color)\s*:\s*)([^;{}]+)(?=\s*[;}])/gi;
function withColor(prop,value){
 const kind=prop.startsWith('background')?'background':prop==='color'?'color':'border';
 const formula=(key,raw)=>'var(--hulul-'+key+','+raw+')';
 const dict=neutrals[kind];
 // Mark whole existing theme references, including their fallback, before matching plain hex colors.
 const vars=/(var\(--(?:docs-screen|amber|docs-kicker|docs-accent)-[\w-]+(?:,\s*#[\da-f]{3,8})?\))/gi;
 const groups=[];
 let out=value.replace(vars,raw=>{
  const m=raw.match(/^var\(--([\w-]+)/),name=m?.[1]||'';
  const accent=/accent/.test(name) && !/docs-screen/.test(name);
  const soft=/wash|soft|raised|kicker/.test(name);
  const shade=/line|border/.test(name);
  const key=kind==='color'?(accent?'accent':/muted/.test(name)?'muted':'text'):
    kind==='border'?(accent?'accent':'border'):
    accent?'accent':soft?'raised':shade?'raised':/paper|bg/.test(name)?'surface':'action';
  return '\u0001'+(groups.push(formula(key,raw))-1)+'\u0002';
 });
 out=out.replace(/#[\da-f]{3,8}\b|\bwhite\b/gi,raw=>{
  const key=raw.toLowerCase().replace(/^#/,'');
  const hit=Object.keys(dict).find(group=>dict[group].split(' ').includes(key));
  return hit?formula(prop.startsWith('outline')?'focus':hit,raw):raw;
 });
 return out.replace(/\u0001(\d+)\u0002/g,(_,i)=>groups[Number(i)]);
}
const themeCss=css=>css.replace(property,(_,lead,name,prop,value)=>lead+name+withColor(prop.toLowerCase(),value));
export function docsDarkScreen(html){
 return html.replace(/(<style(?:\s[^>]*)?>)([\s\S]*?)(<\/style>)/g,(whole,open,css,close)=>{
  if(/athatOriginalA4|docs-hulul-dark/.test(open)||/@page\b/.test(css))return whole;
  return open+themeCss(css)+close;
 }).replace(/((?:dsDesignStyle|adminUIStyle)\.textContent=`)([\s\S]*?)(`;)/g,(_,open,css,close)=>open+themeCss(css)+close);
}
