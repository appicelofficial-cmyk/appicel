'use strict';
const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');
function prepare(options={}){
 const root=path.resolve(options.sourceRoot??path.resolve(__dirname,'..'));
 const target=path.resolve(options.target??path.join(root,'.local-stripe-sandbox')),project=path.join(target,'project');
 if(fs.existsSync(target))throw new Error('Existing sandbox preserved; choose review before rebuilding');
 fs.mkdirSync(project,{recursive:true});
 const entries=[];
 function copy(rel){
  const src=path.join(root,rel),dst=path.join(project,rel),st=fs.lstatSync(src);
  if(st.isSymbolicLink())throw new Error('Source symlink refused');
  const name=path.basename(rel);if(name==='.env'||name.startsWith('.env.')||name==='.git'||name==='node_modules')return;
  if(st.isDirectory()){fs.mkdirSync(dst,{recursive:true});for(const n of fs.readdirSync(src))copy(path.join(rel,n));return;}
  const data=fs.readFileSync(src);fs.mkdirSync(path.dirname(dst),{recursive:true});fs.writeFileSync(dst,data);
  entries.push({file:rel.replaceAll('\\','/'),sha256:crypto.createHash('sha256').update(data).digest('hex')});
 }
 // Includes untracked/uncommitted features. Never enumerate or open the root's env files.
 for(const name of ['app','lib','public','package.json','package-lock.json','tsconfig.json','next.config.ts','postcss.config.mjs','eslint.config.mjs'])copy(name);
 // Tailwind skips this Git-ignored snapshot unless class sources are explicit.
 require('./sandbox-support/sandbox-tailwind.cjs').fixSandboxCss(project);
 for(const name of ['sandbox.cjs','listener-audit.cjs','sandbox-guard.cjs','sandbox-diagnose.cjs','update-settings-validate.cjs'])fs.copyFileSync(path.join(__dirname,'sandbox-support',name),path.join(project,name));
 fs.copyFileSync(path.join(__dirname,'sandbox-support/update-keys.ps1'),path.join(target,'update-keys.ps1'));
 fs.copyFileSync(path.join(__dirname,'sandbox-support/sandbox-metadata.ps1'),path.join(target,'sandbox-metadata.ps1'));
 fs.copyFileSync(path.join(__dirname,'sandbox-support/sandbox-clipboard.ps1'),path.join(target,'sandbox-clipboard.ps1'));
 fs.copyFileSync(path.join(__dirname,'sandbox-support/diagnose-metadata.ps1'),path.join(target,'diagnose-metadata.ps1'));
 fs.copyFileSync(path.join(__dirname,'sandbox-support/configure.ps1'),path.join(target,'configure.ps1'));
 const template=Object.fromEntries(require('./sandbox-support/sandbox-guard.cjs').FIELDS.map(k=>[k,'']));
 fs.writeFileSync(path.join(target,'settings.template.json'),JSON.stringify(template,null,2)+'\n');
 fs.writeFileSync(path.join(target,'source-manifest.json'),JSON.stringify({created:new Date().toISOString(),files:entries},null,2)+'\n');
 const pkg=JSON.parse(fs.readFileSync(path.join(project,'package.json'),'utf8'));
 pkg.scripts={dev:'node sandbox.cjs start',check:'node sandbox.cjs check',listen:'node sandbox.cjs listen'};
 fs.writeFileSync(path.join(project,'package.json'),JSON.stringify(pkg,null,2)+'\n');
 // The lockfile root scripts are not relevant to npm ci dependency integrity.
 const config=path.join(project,'next.config.ts');
 fs.appendFileSync(config,'\n// Local sandbox only: refuse direct Next startup with unsafe or missing settings.\nimport sandboxGuard from "./sandbox-guard.cjs";\nsandboxGuard.validateEnvironment(process.env);\n');
 fs.writeFileSync(path.join(project,'.gitignore'),'*\n');
 console.log('Prepared isolated snapshot and empty template. No env files read, no app started.');
}
if(require.main===module){try{prepare();}catch{console.error('FAIL: snapshot preparation; existing files preserved, details suppressed');process.exitCode=1;}}
module.exports={prepare};
