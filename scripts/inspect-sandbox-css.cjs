'use strict';
// GET only, fixed local origin and Next CSS paths. Never prints HTML, CSS or settings.
const postcss=require('postcss');
const origin='http://localhost:3200';
const classes=['bg-black','text-white','flex','shrink-0','grid','border-gray-800','border','border-gray-700','min-h-screen'];
async function inspect(){
 const response=await fetch(origin+'/',{redirect:'error',signal:AbortSignal.timeout(30000)});
 const html=await response.text();
 const links=[...html.matchAll(/<link\b[^>]*>/gi)].filter(([tag])=>/\brel=["']stylesheet["']/i.test(tag))
  .map(([tag])=>tag.match(/\bhref=["']([^"']+)["']/i)?.[1]).filter(Boolean);
 console.log(JSON.stringify({stage:'html',status:response.status,stylesheetLinks:links.length}));
 const combined=new Set();let ok=response.ok&&links.length>0;
 for(const href of [...new Set(links)]){
  const url=new URL(href.replaceAll('&amp;','&'),origin);
  if(url.origin!==origin||!url.pathname.startsWith('/_next/')||!url.pathname.endsWith('.css')){ok=false;continue;}
  const cssResponse=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(30000)});
  const css=await cssResponse.text();const found=new Set();
  if(cssResponse.ok&&/text\/css/i.test(cssResponse.headers.get('content-type')||'')){
   postcss.parse(css).walkRules(rule=>{const selectors=rule.selector.split(',').map(s=>s.trim());for(const name of classes){if(selectors.includes('.'+name)){found.add(name);combined.add(name);}}});
  }else ok=false;
  console.log(JSON.stringify({stage:'css',status:cssResponse.status,type:cssResponse.headers.get('content-type'),bytes:Buffer.byteLength(css),customPremium:css.includes('.premium-cell'),classes:Object.fromEntries(classes.map(c=>[c,found.has(c)]))}));
 }
 console.log(JSON.stringify({stage:'required-classes',classes:Object.fromEntries(classes.map(c=>[c,combined.has(c)]))}));
 return ok&&classes.every(c=>combined.has(c));
}
if(require.main===module)inspect().then(ok=>{process.exitCode=ok?0:1;}).catch(()=>{console.error('FAIL: local CSS inspection; details suppressed');process.exitCode=1;});
module.exports={inspect,classes};
