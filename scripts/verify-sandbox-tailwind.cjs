'use strict';
// Local compilation only. No app startup, environment files, credentials or requests.
const fs=require('node:fs');const path=require('node:path');const {createRequire}=require('node:module');
const {withoutSandboxSources,withSandboxSources}=require('./sandbox-support/sandbox-tailwind.cjs');
const {classes}=require('./inspect-sandbox-css.cjs');
function coverage(postcss,css){const found=new Set();postcss.parse(css).walkRules(rule=>{const selectors=rule.selector.split(',').map(s=>s.trim());for(const name of classes)if(selectors.includes('.'+name))found.add(name);});return Object.fromEntries(classes.map(c=>[c,found.has(c)]));}
async function verify(){
 const root=path.resolve(__dirname,'..'),project=path.join(root,'.local-stripe-sandbox/project');
 const isolatedRequire=createRequire(path.join(project,'package.json'));
 const postcss=isolatedRequire('postcss'),tailwind=isolatedRequire('@tailwindcss/postcss');
 const {compile}=isolatedRequire('@tailwindcss/node'),{Scanner}=isolatedRequire('@tailwindcss/oxide');
 for(const name of ['app/layout.tsx','postcss.config.mjs','package-lock.json']){
  console.log(JSON.stringify({stage:'source-comparison',file:name,match:fs.readFileSync(path.join(root,name)).equals(fs.readFileSync(path.join(project,name)))}));
 }
 for(const name of ['next','tailwindcss','@tailwindcss/postcss','@tailwindcss/oxide','postcss']){
  const source=require(path.join(root,'node_modules',name,'package.json')).version;
  const copy=isolatedRequire(path.join(project,'node_modules',name,'package.json')).version;
  console.log(JSON.stringify({stage:'dependency-version',package:name,version:copy,match:source===copy}));
 }
 const fixed=fs.readFileSync(path.join(project,'app/globals.css'),'utf8'),original=withoutSandboxSources(fixed);
 if(withSandboxSources(original)!==fixed)throw new Error();
 console.log(JSON.stringify({stage:'original-css-preserved',match:original===fs.readFileSync(path.join(root,'app/globals.css'),'utf8')}));
 if(fs.readFileSync(path.join(project,'.gitignore'),'utf8').trim()!=='*')throw new Error();
 const before=await postcss([tailwind({base:project,optimize:false})]).process(original,{from:path.join(project,'app/sandbox-diagnostic-before.css')});
 console.log(JSON.stringify({stage:'original-offline-compilation',classes:coverage(postcss,before.css)}));
 const from=path.join(project,'app/globals.css');
 const compiler=await compile(fixed,{base:path.dirname(from),from,onDependency:()=>{}});
 if(compiler.root!=='none')throw new Error();
 const scanner=new Scanner({sources:compiler.sources});scanner.scan();
 const confined=scanner.files.every(file=>{
  const relative=path.relative(project,file).replaceAll('\\','/');
  return /^(app|lib)\//.test(relative)&&/\.(js|jsx|ts|tsx)$/.test(relative)&&!relative.split('/').includes('node_modules');
 });
 console.log(JSON.stringify({stage:'class-scan-scope',automaticDetection:false,files:scanner.files.length,confinedToIsolatedAppAndLib:confined}));
 const after=await postcss([tailwind({base:project,optimize:false})]).process(fixed,{from});
 const checks=coverage(postcss,after.css);console.log(JSON.stringify({stage:'fixed-offline-compilation',classes:checks}));
 if(!confined||!Object.values(checks).every(Boolean))throw new Error();
}
if(require.main===module)verify().catch(()=>{console.error('FAIL: offline CSS verification; details suppressed');process.exitCode=1;});
