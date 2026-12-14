'use strict';
// Explicit appicel-test + Stripe test credentials only. Never loads .env files.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const guard=require('./sandbox-support/sandbox-guard.cjs');
const port=Number(process.argv[5]||3240);if(!Number.isInteger(port)||port<3240||port>3249)throw Error('Unsupported local test port');
const origin=`http://localhost:${port}`;
async function main(){
 const [settingsPath,driverPath,fixture]=process.argv.slice(2);if(!settingsPath||!driverPath||!fixture)throw Error('Pass test settings path, browser driver and generated MP4');
 const settings=JSON.parse(fs.readFileSync(settingsPath,'utf8').replace(/^\uFEFF/,''));guard.validateSettings(settings);
 const admin=require('@supabase/supabase-js').createClient(guard.URL,settings.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const stripe=new(require('stripe'))(settings.STRIPE_SECRET_KEY,{timeout:10000,maxNetworkRetries:0});assert.equal((await stripe.balance.retrieve()).livemode,false);
 const output=path.resolve('review-artifacts/mp4-live');fs.mkdirSync(output,{recursive:true});
 const evidence={project:guard.REF,origin,runId:crypto.randomUUID(),mode:'real test Storage and Stripe; actual event with local test signature'};
 const save=()=>fs.writeFileSync(path.join(output,'evidence.json'),JSON.stringify(evidence,null,2));
 const env={...guard.osEnvironment(process.env),...settings,NODE_ENV:'development',NEXT_TELEMETRY_DISABLED:'1',NEXT_PUBLIC_SUPABASE_URL:guard.URL,NEXT_PUBLIC_SITE_URL:origin,APPICEL_ISOLATED_SANDBOX:'1'};
 const server=cp.spawn(process.execPath,['node_modules/next/dist/bin/next','dev','-H','127.0.0.1','-p',String(port)],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
 const audits=[];server.stdout.on('data',chunk=>{for(const line of chunk.toString().split('\n')){try{const record=JSON.parse(line);if(record.source==='sandbox_webhook')audits.push(record);}catch{}}});server.stderr.on('data',()=>{});
 let browser,order,page,stage='startup';
 try{
  for(let n=0;n<90;n++){if(server.exitCode!==null)throw Error('Test server exited');try{if((await fetch(origin)).ok)break;}catch{}await new Promise(r=>setTimeout(r,500));}
  const {chromium}=require(path.resolve(driverPath));browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const context=await browser.newContext({viewport:{width:1440,height:1000}});page=await context.newPage();
  page.on('dialog',d=>d.dismiss());
  await page.goto(origin);await page.locator('[data-testid="board-viewport"][aria-busy="false"]').waitFor();await page.getByText(/^残り\d+\/1024/).waitFor();
  const availability=await(await context.request.get(origin+'/api/board-availability')).json();
  const taken=new Set([...availability.cells,...availability.holds,...availability.editors].map(s=>s.x+','+s.y));
  const slot=availability.slots.find(s=>!taken.has(s.x+','+s.y));assert.ok(slot);
  evidence.coordinate={x:slot.x,y:slot.y};evidence.title='mp4-'+evidence.runId.slice(0,6);
  stage='open-form';await page.locator(`[data-cell="${slot.x},${slot.y}"]`).click();await page.getByText('新規投稿',{exact:true}).waitFor();await page.locator('select').filter({has:page.locator('option[value="premium_1d"]')}).selectOption('premium_1d');
  await page.getByPlaceholder('タイトル（60文字まで・必須）').fill(evidence.title);
  const png=await require('sharp')({create:{width:160,height:160,channels:3,background:'#315e9e'}}).png().toBuffer();
  await page.locator('input[accept="image/*"]').first().setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:png});
  await page.getByLabel('動画を選択・差し替え').setInputFiles(path.resolve(fixture));await page.waitForTimeout(600);
  assert.equal(await page.getByLabel('動画を選択・差し替え').getAttribute('accept'),'video/mp4,.mp4');
  stage='prepare-checkout';const checkout=page.waitForResponse(r=>r.url().endsWith('/api/create-checkout-session'),{timeout:90000});
  await page.getByRole('button',{name:'決済へ進む',exact:true}).click();const response=await checkout;assert.equal(response.status(),200);
  const found=await admin.from('pending_cell_orders').select('*').eq('cell_payload->>title',evidence.title).single();assert.equal(found.error,null);order=found.data;
  evidence.orderId=order.id;evidence.videoId=order.cell_payload.video_id;
  assert.ok(evidence.videoId);const poster=await admin.storage.from('cell-videos').info(evidence.videoId+'/thumbnail.jpg');assert.equal(poster.error,null);assert.equal(poster.data.contentType,'image/jpeg');
  evidence.directUpload=true;evidence.posterSaved=true;
  const session=await stripe.checkout.sessions.retrieve(order.stripe_session_id);assert.equal(session.livemode,false);assert.equal(session.amount_total,250);
  // Keep success redirect away from payment-result until the signed webhook runs.
  await page.route(origin+'/?payment=success**',route=>route.fulfill({status:200,contentType:'text/html',body:'Test payment complete; verifying webhook.'}));
  await page.waitForURL('https://checkout.stripe.com/**',{timeout:60000});
  stage='test-card-fields';async function fill(selector,value){for(let n=0;n<50;n++){for(const frame of page.frames()){for(const field of await frame.locator(selector).all()){if(await field.isVisible().catch(()=>false)){await field.fill(value);return;}}}await page.waitForTimeout(200);}throw Error('Test card field unavailable');}
  await fill('input[autocomplete="cc-number"]','4242424242424242');await fill('input[autocomplete="cc-exp"]','1230');await fill('input[autocomplete="cc-csc"]','123');
  stage='contact-email';await fill('input[type="email"],input[placeholder="you@example.com"]','appicel-test@example.com');
  stage='billing-name';await fill('input[autocomplete="cc-name"],input[autocomplete="name"],input[name="billingName"],input[placeholder="氏名"]','Appicel Test');
  const postal=page.locator('input[autocomplete="postal-code"]').first();if(await postal.isVisible())await postal.fill('1000001');
  await page.screenshot({path:path.join(output,'test-checkout.png')});save();
  stage='test-payment';let submitted=false;
  for(const frame of page.frames()){
    const button=frame.getByRole('button',{name:/支払う/}).first();
    if(await button.isVisible().catch(()=>false)){await button.click();submitted=true;break;}
  }
  assert.ok(submitted,'Visible test payment button required');
  let paid;
  for(let n=0;n<60;n++){paid=await stripe.checkout.sessions.retrieve(session.id);if(paid.payment_status==='paid')break;await page.waitForTimeout(1000);}
  assert.equal(paid.payment_status,'paid');evidence.stripePaid=true;
  stage='signed-webhook';const events=await stripe.events.list({type:'checkout.session.completed',limit:30}),event=events.data.find(e=>e.data.object.id===session.id);assert.ok(event&&!event.livemode);
  const payload=JSON.stringify(event),signature=stripe.webhooks.generateTestHeaderString({payload,secret:settings.STRIPE_WEBHOOK_SECRET});
  const forward=()=>context.request.post(origin+'/api/stripe-webhook',{headers:{'stripe-signature':signature,'content-type':'application/json'},data:payload});
  const webhook=await forward();assert.equal(webhook.status(),200);const outcome=await webhook.json();assert.equal(outcome.status,'paid');
  evidence.webhook={httpStatus:200,initialCellId:outcome.cell_id,localTestSignature:true};
  const saved=await admin.from('pending_cell_orders').select('*').eq('id',order.id).single();assert.equal(saved.data.status,'paid');
  const cellId=saved.data.finalized_cell_id;evidence.cellId=cellId;
  const rows=await admin.from('cell_images').select('id').eq('cell_id',cellId);assert.equal(rows.data.length,1);
  const replay=await forward();assert.equal(replay.status(),200);assert.equal((await replay.json()).alreadyProcessed,true);evidence.replayIdempotent=true;
  stage='playback';await page.unroute(origin+'/?payment=success**');await page.goto(origin);await page.locator('[data-testid="board-viewport"][aria-busy="false"]').waitFor();await page.getByText(/^残り\d+\/1024/).waitFor();
  const frame=page.locator(`[data-cell="${slot.x},${slot.y}"]`);assert.equal(await frame.locator('video').count(),0);assert.equal(await frame.locator('img').count(),1);
  let videoCalls=0;page.on('request',r=>{if(r.url().endsWith('/api/cell-video'))videoCalls++;});
  await frame.click();const play=page.getByRole('button',{name:'動画を再生',exact:true});await play.waitFor();assert.equal(videoCalls,0);
  await play.click();await page.waitForFunction(()=>{const v=document.querySelector('video');return v&&v.currentTime>0.1&&!v.paused;},null,{timeout:20000});
  evidence.playback=true;evidence.noPlaybackBeforeClick=true;
  await page.screenshot({path:path.join(output,'mp4-playing.png')});
  const snapshot=await(await context.request.get(origin+'/api/board-availability')).json();assert.equal(snapshot.holds.some(s=>s.x===slot.x&&s.y===slot.y),false);
  evidence.holdReleased=true;evidence.audits=audits;save();console.log(JSON.stringify({status:'PASS',...evidence}));
 }catch(error){evidence.failedStage=stage;save();await page?.screenshot({path:path.join(output,'incomplete.png')}).catch(()=>{});console.error('MP4 integration incomplete at '+stage+': '+(error instanceof assert.AssertionError?error.message:error.name+'; details suppressed'));process.exitCode=1;}
 finally{if(order){const current=await stripe.checkout.sessions.retrieve(order.stripe_session_id).catch(()=>null);if(current&&!current.livemode&&current.status==='open'){const expired=await stripe.checkout.sessions.expire(current.id);await admin.rpc('release_checkout_cell',{p_order_id:String(order.id),p_session_id:expired.id});}}
  await browser?.close();if(server.exitCode===null){if(process.platform==='win32')cp.spawnSync('taskkill.exe',['/PID',String(server.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});else server.kill();}}
}
main().catch(()=>{console.error('MP4 test setup failed; values suppressed');process.exitCode=1;});
