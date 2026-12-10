'use strict';
// Local browser fixtures only. No Stripe, production DB, or refund writes.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict'),os=require('node:os');
const {chromium}=require('playwright-core'),core=require('./display-monitor-core.cjs');
async function main(){
 const origin='http://127.0.0.1:3255',out=path.resolve('review-artifacts/support');fs.mkdirSync(out,{recursive:true});
 const server=cp.spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3255'],{windowsHide:true,stdio:'ignore',env:{...process.env,NEXT_PUBLIC_SUPABASE_URL:'https://build.invalid',NEXT_PUBLIC_SUPABASE_ANON_KEY:'build-only',NEXT_TELEMETRY_DISABLED:'1'}});
 const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'appicel-monitor-review-'));let browser;
 try{
  for(let i=0;i<100;i++){if(server.exitCode!==null)throw Error('Local server exited');try{if((await fetch(origin)).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const now=Date.now(),start=now-3600000,end=now+23*3600000;
  const payment={sessionId:'cs_test_fixture_support',orderId:'11111111-1111-4111-8111-111111111111',email:'buyer-fixture@example.invalid',amount:250,currency:'jpy',paymentStatus:'paid',createdAt:new Date(start).toISOString(),livemode:false,paymentIntent:'pi_fixture_support'};
  const order={history:{title:'問い合わせ確認用の投稿',status:'paid',x:2,y:3,cell_id:'22222222-2222-4222-8222-222222222222',amount_yen:250,publication_start:new Date(start).toISOString(),publication_end:new Date(end).toISOString(),source:'order_trigger'},current:{status:'paid'},cell:{expires_at:new Date(end).toISOString()}};
  const details={payment,order,monitor:{last_observed_at:new Date(now).toISOString()},refunded:50,pendingRefund:25,estimatedRefund:2,dashboardUrl:'https://dashboard.stripe.com/test/payments/pi_fixture_support',refundsTruncated:false,
   refunds:[{id:'re_fixture_success',amount:50,currency:'jpy',status:'succeeded',createdAt:new Date(now).toISOString()},{id:'re_fixture_pending',amount:25,currency:'jpy',status:'pending',createdAt:new Date(now).toISOString()}],
   events:[{id:1,occurred_at:new Date(start).toISOString(),kind:'order_state',detail:{status:'paid'}}],
   display:{available:true,start,end:now,estimatedFailedMs:600000,unknownMs:300000,failed:[{start:start+900000,end:start+1500000,reasons:['image_http']}],note:'5分間隔の観測から推定した区間です。厳密な開始・復旧時刻ではありません。'}};
  const reports=[];
  for(const width of [390,1440]){
   const context=await browser.newContext({serviceWorkers:'block',viewport:{width,height:900},isMobile:width<768,hasTouch:width<768}),page=await context.newPage(),errors=[];let logged=false,searchBody;
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',async r=>{const u=new URL(r.request().url()),method=r.request().method(),json=d=>r.fulfill({contentType:'application/json',headers:{'Cache-Control':'no-store'},body:JSON.stringify(d)});
    if(u.origin!==origin)return r.abort();
    if(u.pathname==='/api/support/session'){if(method==='POST')logged=true;if(method==='DELETE')logged=false;return json({authenticated:logged,configured:true});}
    if(u.pathname==='/api/support/search'){searchBody=r.request().postDataJSON();return json({matches:[{payment,order}],truncated:false});}
    if(u.pathname==='/api/support/case')return json(details);
    if(u.pathname==='/api/support/monitor-setup')return json(method==='GET'?{configured:false,environment:'test',last_observed_at:null}:{APPICEL_MONITOR_SUPABASE_URL:'https://fixture.supabase.co',APPICEL_MONITOR_ANON_KEY:'fixture-publishable-key',APPICEL_MONITOR_WRITE_TOKEN:'fixture-token-not-a-real-secret-xxxxxxxxxxxxx'});
    return r.continue();
   });
   await page.goto(origin+'/support');await page.getByLabel('管理者パスワード',{exact:true}).fill('fixture-admin-key');await page.getByRole('button',{name:'ログイン',exact:true}).click();
   await page.getByLabel('決済時のメールアドレス',{exact:true}).fill(payment.email);await page.getByLabel('決済した日（前後1日も検索）',{exact:true}).fill('2026-12-10');await page.getByRole('button',{name:'照合する',exact:true}).click();
   await page.getByRole('button',{name:'詳しく確認',exact:true}).click();await page.getByRole('region',{name:'照合結果',exact:true}).waitFor();
   const text=await page.locator('main').innerText();assert.match(text,/支払い済み/);assert.match(text,/掲載確定/);assert.match(text,/返金保留/);assert.match(text,/0時間10分0秒/);assert.match(text,/0時間5分0秒/);assert.match(text,/画像への接続異常/);
   assert.equal(searchBody.email,payment.email);assert.ok(!page.url().includes('buyer'));assert.equal(await page.evaluate(()=>JSON.stringify(localStorage).includes('buyer-fixture')),false);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   const procedure=page.getByTestId('support-procedure');await procedure.locator('summary').click();await procedure.getByRole('heading',{name:'Google Payなど・メールが不明な場合',exact:true}).waitFor();assert.match(await procedure.innerText(),/既返金・保留分の控除前/);assert.equal(await page.getByRole('region',{name:'照合結果',exact:true}).count(),1);assert.equal(await page.getByLabel('決済時のメールアドレス',{exact:true}).inputValue(),payment.email);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:path.join(out,'procedure-'+width+'.png'),fullPage:true});await procedure.locator('summary').click();assert.equal(await procedure.getByRole('heading',{name:'Google Payなど・メールが不明な場合',exact:true}).isVisible(),false);
   await page.screenshot({path:path.join(out,'case-'+width+'.png'),fullPage:true});
   await page.getByRole('button',{name:'ログアウト',exact:true}).click();await page.getByLabel('管理者パスワード',{exact:true}).waitFor();assert.doesNotMatch(await page.locator('main').innerText(),/buyer-fixture/);
   logged=true;await page.goto(origin+'/support/setup');await page.getByRole('button',{name:'監視専用の接続情報を発行',exact:true}).click();await page.getByRole('heading',{name:'GitHubに登録する3項目',exact:true}).waitFor();assert.equal(await page.locator('input[type=password]').count(),3);assert.match(await page.locator('main').innerText(),/検証用/);
   await page.screenshot({path:path.join(out,'setup-'+width+'.png'),fullPage:true});assert.deepEqual(errors,[]);reports.push({width,login:true,search:true,paymentAndPublicationSeparated:true,refundPendingSeparated:true,unknownCoverage:true,noPersistentPersonalData:true,noHorizontalOverflow:true,setupKeysMasked:true,errors});await context.close();
  }
  const slots=Array.from({length:1024},(_,i)=>({x:i%32,y:Math.floor(i/32),slot_id:'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0')}));
  const cell={id:order.history.cell_id,x:2,y:3,title:'MONITOR FIXTURE',created_at:new Date(start).toISOString(),expires_at:new Date(end).toISOString(),image_url:origin+'/fixture.jpg',rental_days:1,is_premium:true};
  const manifest={posts:[{...cell,image_urls:[cell.image_url],has_video:false}]},c={origin,db:'https://build.invalid',key:'fixture-anon',token:'A'.repeat(43),chrome:'C:/Program Files/Google/Chrome/Application/chrome.exe',spool:path.join(scratch,'state.enc'),local:true};
  let phase='healthy',databaseDown=false;const stored=new Map(),writes=[];
  const board=()=>({server_now:new Date().toISOString(),slots,cells:[cell],holds:[],editors:[]});
  const fetcher=async(url,options={})=>{const u=new URL(url);if(u.origin===c.db){const args=JSON.parse(options.body);assert.equal(args.p_token,c.token);assert.equal(options.headers.apikey,c.key);if(databaseDown)return new Response('{}',{status:503});
    if(u.pathname.endsWith('support_monitor_manifest'))return Response.json(manifest);
    if(u.pathname.endsWith('support_record_observations')){writes.push(args.p_samples);for(const s of args.p_samples)stored.set(s.id,s);return Response.json(args.p_samples.length);}throw Error('Unexpected RPC');}
   if(u.origin!==origin)throw Error('External request forbidden');if(u.pathname==='/api/board-availability')return Response.json(board());if(u.pathname==='/fixture.jpg')return phase==='image-failed'?new Response('',{status:503}):new Response(Buffer.from([255,216,255,224,0,16,74,70,73,70]),{status:206,headers:{'content-type':'image/jpeg'}});if(u.pathname==='/'&&phase==='site-failed')return new Response('',{status:503});return fetch(url,options);};
  const observedChromium={launch:async options=>{const b=await chromium.launch(options),original=b.newContext.bind(b);b.newContext=async options=>{const ctx=await original(options);await ctx.route('**/*',r=>{const u=new URL(r.request().url()),json=d=>r.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(d)});if(u.origin===c.db){if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});return json(u.pathname==='/rest/v1/cells'?(phase==='cell-missing'?[]:[cell]):[]);}if(u.origin!==origin)return r.abort();if(u.pathname==='/api/board-availability')return json(board());if(u.pathname.startsWith('/api/'))return json({status:'none',available:false});return r.continue();});return ctx;};return b;}};
  let result=await core.runOnce(c,{chromium:observedChromium,fetcher});assert.equal(result.failed,0);assert.equal(result.unknown,0);assert.equal(result.pendingBatches,0);
  phase='image-failed';result=await core.runOnce(c,{chromium:observedChromium,fetcher});assert.equal(result.failed,1);assert.ok(writes.at(-1).some(s=>s.reason==='image_http'));
  phase='cell-missing';result=await core.runOnce(c,{chromium:observedChromium,fetcher});assert.equal(result.failed,1);assert.ok(writes.at(-1).some(s=>s.reason==='cell_missing'));
  phase='site-failed';databaseDown=true;result=await core.runOnce(c,{chromium:observedChromium,fetcher});assert.equal(result.pendingBatches,1);assert.equal(result.manifestAvailable,false);assert.equal(result.failed,1);assert.equal(core.loadState(c).pending.length,1);assert.ok(!fs.readFileSync(c.spool).includes(Buffer.from(cell.id)));
  phase='healthy';databaseDown=false;result=await core.runOnce(c,{chromium:observedChromium,fetcher});assert.equal(result.pendingBatches,0);assert.equal(result.flushed,2);assert.equal(stored.size,10);assert.ok([...stored.values()].some(s=>s.reason==='site_http'));
  fs.writeFileSync(path.join(out,'evidence.json'),JSON.stringify({mode:'local-fixtures-with-real-Chrome',productionWrites:0,ui:reports,monitor:{healthy:true,imageFailure:true,missingPost:true,siteFailure:true,encryptedOfflineQueue:true,recoveryReplaysOldSamples:true,storedSamples:stored.size}},null,2));console.log(JSON.stringify({ui:reports,monitor:true,productionWrites:0}));
 }finally{if(browser)await browser.close();if(server.exitCode===null){if(process.platform==='win32')cp.spawnSync('taskkill.exe',['/PID',String(server.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});else server.kill();}fs.rmSync(scratch,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
