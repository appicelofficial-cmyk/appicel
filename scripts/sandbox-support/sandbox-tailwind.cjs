'use strict';
const fs=require('node:fs');const path=require('node:path');
const original='@import "tailwindcss";';
const explicit=[
 '@import "tailwindcss" source(none);',
 '/* Isolated snapshot only: ignore Git exclusions without scanning secrets or the parent app. */',
 '@source "./**/*.{js,jsx,ts,tsx}";',
 '@source "../lib/**/*.{js,jsx,ts,tsx}";',
 '@source not "./**/node_modules/**";',
 '@source not "../lib/**/node_modules/**";',
].join('\n');
function withSandboxSources(css){
 if(css.includes(explicit))return css;
 if(css.split(original).length!==2||/@source\b|source\(/.test(css))throw new Error('unsupported-css-source-config');
 return css.replace(original,explicit);
}
function withoutSandboxSources(css){return css.replace(explicit,original);}
function fixSandboxCss(project){
 const file=path.join(project,'app/globals.css');const css=fs.readFileSync(file,'utf8');const fixed=withSandboxSources(css);
 if(fixed!==css)fs.writeFileSync(file,fixed);
 return fixed!==css;
}
if(require.main===module){try{
 const project=path.resolve(__dirname,'../../.local-stripe-sandbox/project');
 console.log(fixSandboxCss(project)?'PASS: isolated Tailwind source scope fixed':'PASS: isolated Tailwind source scope already fixed');
}catch{console.error('FAIL: isolated CSS fix; details suppressed');process.exitCode=1;}}
module.exports={withSandboxSources,withoutSandboxSources,fixSandboxCss};
