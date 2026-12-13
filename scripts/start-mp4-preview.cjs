'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const guard=require('./sandbox-support/sandbox-guard.cjs');
try{
 const file=process.argv[2];if(!file)throw Error();
 const settings=JSON.parse(fs.readFileSync(path.resolve(file),'utf8').replace(/^\uFEFF/,''));guard.validateSettings(settings);
 const lan=process.argv.includes('--lan');
 const lanIp=lan?Object.values(require('node:os').networkInterfaces()).flat().find(a=>a&&a.family==='IPv4'&&!a.internal&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address))?.address:null;
 if(lan&&!lanIp)throw Error();
 const host=lanIp||'127.0.0.1',port=lan?'3241':'3240',origin=lan?`http://${host}:${port}`:'http://localhost:3240';
 const env={...guard.osEnvironment(process.env),...settings,NODE_ENV:'development',NEXT_TELEMETRY_DISABLED:'1',NEXT_PUBLIC_SUPABASE_URL:guard.URL,NEXT_PUBLIC_SITE_URL:origin,APPICEL_ISOLATED_SANDBOX:'1',...(lanIp?{APPICEL_PREVIEW_LAN_IP:lanIp}:{})};
 console.log('MP4 preview: '+origin+' | appicel-test | Stripe test mode | no conversion worker');
 const child=cp.spawn(process.execPath,['node_modules/next/dist/bin/next','dev','-H',host,'-p',port],{env,stdio:'inherit',windowsHide:true});
 const stop=()=>{if(child.exitCode===null){if(process.platform==='win32')cp.spawnSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});else child.kill();}};
 process.once('SIGINT',stop);process.once('SIGTERM',stop);child.once('exit',code=>{process.exitCode=code||0;});child.once('error',()=>{console.error('Preview could not start; values suppressed');process.exitCode=1;});
}catch{console.error('Preview requires existing appicel-test and Stripe test settings; values suppressed');process.exitCode=1;}
