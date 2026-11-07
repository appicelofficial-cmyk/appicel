'use strict';
const fs=require('node:fs');const path=require('node:path');const {spawn}=require('node:child_process');
const guard=require('./sandbox-guard.cjs');
const root=__dirname, settingsFile=path.resolve(root,'../settings.json');
function settings(){return JSON.parse(fs.readFileSync(settingsFile,'utf8').replace(/^\uFEFF/,''));}
function noEnvFiles(){
 // Reject by filename only; never read any .env file.
 for(const name of fs.readdirSync(root))if(name==='.env'||name.startsWith('.env.'))throw new Error('env-file-not-allowed');
}
function launch(){
 if(process.argv[2]==='diagnose'){
  process.exitCode=require('./sandbox-diagnose.cjs').diagnose(root)?0:1;return;
 }
 noEnvFiles();const mode=process.argv[2];const s=settings();
 if(mode==='check'){guard.validateSettings(s);console.log('PASS: test-only configuration (no network)');return;}
 if(mode==='start'){
  const env=guard.appEnvironment(s,process.env);
  const next=path.join(root,'node_modules/next/dist/bin/next');
  if(!fs.existsSync(next))throw new Error('Install isolated dependencies first');
  const child=spawn(process.execPath,[next,'dev','--webpack','--hostname','127.0.0.1','--port','3200'],{cwd:root,env,stdio:'inherit'});
  console.log('ISOLATED appicel-test / Stripe sandbox: http://localhost:3200');
  child.on('error',()=>{console.error('FAIL: app launch');process.exitCode=1;});
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>child.kill(signal));
  child.on('exit',code=>{process.exitCode=code??1;});return;
 }
 if(mode==='listen'){
  guard.validateSettings(s,false);
  const env={...guard.osEnvironment(process.env),STRIPE_API_KEY:s.STRIPE_SECRET_KEY,NO_COLOR:'1'};
  // API key comes only from the sandbox file, never CLI defaults or command-line arguments.
  const child=spawn('stripe',['listen','--events','checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.expired',
   '--forward-to','http://localhost:3200/api/stripe-webhook'],{cwd:root,env,stdio:['ignore','pipe','pipe']});
  const audit=require('./listener-audit.cjs').createListenerAudit(record=>{
   console.log(record);
   try { fs.appendFileSync(path.resolve(root,'../listener-audit.jsonl'),record+'\n',{mode:0o600}); }
   catch { console.error('FAIL: sanitized listener audit storage'); }
  });
  let buffer='',saved=false;
  const capture=chunk=>{
   buffer=(buffer+chunk.toString()).slice(-65536);
   // Wait for a delimiter so a secret split across stream chunks cannot be saved partially.
   const match=buffer.match(/\bwhsec_[A-Za-z0-9]{12,}(?=[^A-Za-z0-9])/);
   if(match && !saved){
    try{
     const current=settings();if(current.STRIPE_SECRET_KEY!==s.STRIPE_SECRET_KEY)throw new Error();
     current.STRIPE_WEBHOOK_SECRET=match[0];guard.validateSettings(current);
     fs.writeFileSync(settingsFile,JSON.stringify(current,null,2)+'\n',{mode:0o600});saved=true;
     console.log('READY: webhook secret saved locally; raw CLI output suppressed. Start/restart app separately.');
    }catch{console.error('FAIL: webhook secret storage');child.kill();process.exitCode=1;}
   }
  };
  child.stdout.on('data',chunk=>{capture(chunk);audit('stdout',chunk);});
  child.stderr.on('data',chunk=>{capture(chunk);audit('stderr',chunk);});
  child.on('error',()=>{console.error('FAIL: Stripe CLI unavailable; no raw output');process.exitCode=1;});
  child.on('exit',code=>{console.log(saved?'Listener stopped':'FAIL: listener stopped before secret capture');process.exitCode=saved?(code??1):1;});
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>child.kill(signal));return;
 }
 throw new Error('unknown-mode');
}
try{launch();}catch{console.error('FAIL: isolated configuration or files invalid (values suppressed)');process.exitCode=1;}
