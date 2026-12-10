'use strict';
// Temporary local-only key. Only the shared login-attempt counter is written.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const guard=require('./sandbox-support/sandbox-guard.cjs');
async function main(){
 let browser,server,stage='configuration';
 try{
  const file=process.argv[2];if(!file)throw Error();const settings=JSON.parse(fs.readFileSync(path.resolve(file),'utf8').replace(/^\uFEFF/,''));guard.validateSettings(settings);
  const stripe=new(require('stripe'))(settings.STRIPE_SECRET_KEY,{timeout:10000,maxNetworkRetries:0});assert.equal((await stripe.balance.retrieve()).livemode,false);
  const sessions=await stripe.checkout.sessions.list({status:'complete',limit:100}),session=sessions.data.find(s=>!s.livemode&&s.payment_status==='paid'&&s.metadata?.orderId&&s.client_reference_id===s.metadata.orderId);assert.ok(session);
  const origin='http://localhost:3243',key=crypto.randomBytes(32).toString('base64url');
  const env={...guard.osEnvironment(process.env),...settings,NODE_ENV:'development',NEXT_TELEMETRY_DISABLED:'1',NEXT_PUBLIC_SUPABASE_URL:guard.URL,NEXT_PUBLIC_SITE_URL:origin,APPICEL_ISOLATED_SANDBOX:'1',APPICEL_SUPPORT_PREVIEW:'1',SUPPORT_ADMIN_KEY:key};
  stage='local-server';server=cp.spawn(process.execPath,['node_modules/next/dist/bin/next','dev','-H','127.0.0.1','-p','3243'],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});server.stdout.on('data',()=>{});server.stderr.on('data',()=>{});
  let ready=false;for(let i=0;i<120;i++){if(server.exitCode!==null)throw Error();try{if((await fetch(origin+'/api/support/session')).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,500));}assert.equal(ready,true);
  const {chromium}=require('playwright-core');browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();let errors=0;page.on('pageerror',()=>errors++);
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  stage='login';await page.goto(origin+'/support');await page.getByLabel('管理者パスワード',{exact:true}).fill(key);await page.getByRole('button',{name:'ログイン',exact:true}).click();await page.getByRole('button',{name:'決済ID・注文番号で探す',exact:true}).click();
  stage='case';await page.getByPlaceholder('pi_… / cs_… / 注文番号').fill(session.id);await page.getByRole('button',{name:'照合する',exact:true}).click();await page.getByRole('button',{name:'詳しく確認',exact:true}).click();await page.getByRole('region',{name:'照合結果',exact:true}).waitFor({timeout:60000});
  const content=await page.getByRole('region',{name:'照合結果',exact:true}).innerText();assert.match(content,/支払い済み/);assert.match(content,/掲載確定/);assert.match(content,/Stripeテスト決済/);assert.match(content,/記録がなく判断できない時間/);assert.doesNotMatch(content,/Stripeで返金成功の記録\s+不明/);
  const cookies=await context.cookies(),cookie=cookies.find(c=>c.name==='appicel_support');assert.ok(cookie?.httpOnly);assert.equal(cookie.sameSite,'Strict');assert.ok(!page.url().includes(session.id));
  stage='setup-read';await page.goto(origin+'/support/setup');await page.getByText('接続先：検証用（本番監視には使わないでください）',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'監視専用の接続情報を発行',exact:true}).count(),1);
  stage='logout';await page.goto(origin+'/support');await page.getByRole('button',{name:'ログアウト',exact:true}).click();await page.getByLabel('管理者パスワード',{exact:true}).waitFor();const denied=await context.request.post(origin+'/api/support/case',{headers:{Origin:origin},data:{sessionId:session.id}});assert.equal(denied.status(),401);assert.equal(errors,0);
  const report={project:guard.REF,temporaryLocalKey:true,realBrowser:true,realTestCaseMatched:true,httpOnlySession:true,logoutRevokesAccess:true,setupLabelsTestEnvironment:true,monitorTokenIssued:false,observationsWritten:false,ordersOrPaymentsChanged:false,loginAttemptCounterWritten:true,pageErrors:errors};const out=path.resolve('review-artifacts/support-live');fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'session-evidence.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }catch{console.error('Support live UI verification failed at '+stage+' (values suppressed).');process.exitCode=1;}
 finally{if(browser)await browser.close();if(server&&server.exitCode===null){if(process.platform==='win32')cp.spawnSync('taskkill.exe',['/PID',String(server.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});else server.kill();}}
}
main();
