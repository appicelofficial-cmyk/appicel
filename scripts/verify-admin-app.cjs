'use strict';
// Local browser fixtures only. No real cells, passwords, payments or deletions.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
async function main(){
 const origin='http://127.0.0.1:3260',out=path.resolve('review-artifacts/admin-app');fs.mkdirSync(out,{recursive:true});
 const server=cp.spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3260'],{windowsHide:true,stdio:'ignore',env:{...process.env,NEXT_PUBLIC_SUPABASE_URL:'https://build.invalid',NEXT_PUBLIC_SUPABASE_ANON_KEY:'build-only',NEXT_TELEMETRY_DISABLED:'1'}});let browser;
 try{
  for(let i=0;i<80;i++){if(server.exitCode!==null)throw Error('Local server exited');try{if((await fetch(origin+'/admin')).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});const reports=[];
  const manifest=await (await fetch(origin+'/admin/manifest.webmanifest')).json();assert.equal(manifest.scope,'/admin');assert.equal(manifest.start_url,'/admin');assert.equal(manifest.display,'standalone');for(const icon of manifest.icons)assert.equal((await fetch(origin+icon.src)).status,200);
  for(const width of [390,1440]){
   const context=await browser.newContext({viewport:{width,height:900},isMobile:width<768,hasTouch:width<768,serviceWorkers:'block'}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));let logged=false,deletes=0,version=1;
   let cells=Array.from({length:65},(_,i)=>({id:'11111111-1111-4111-8111-'+String(i+1).padStart(12,'0'),x:i%32,y:Math.floor(i/32),title:'管理確認'+String(i+1).padStart(2,'0'),description:'削除対象の本文',created_at:new Date(Date.now()-i*60000).toISOString(),expires_at:new Date(Date.now()+86400000).toISOString(),image_url:null}));
   await page.route('**/*',async r=>{const u=new URL(r.request().url()),method=r.request().method(),json=(d,status=200)=>r.fulfill({status,contentType:'application/json',headers:{'Cache-Control':'no-store, private'},body:JSON.stringify(d)});if(u.origin!==origin)return r.abort();
    if(u.pathname==='/api/support/session'){if(method==='POST')logged=true;if(method==='DELETE')logged=false;return json({authenticated:logged,configured:true});}
    if(u.pathname==='/api/support/desk'){const b=r.request().postDataJSON();return json({rows:[],counts:{new:0,investigating:0,waiting_customer:0,refund_pending:0,resolved:0},next_cursor:null});}
    if(u.pathname==='/api/support/cells'){
     if(!logged)return json({code:'session_required',error:'管理者ログインが必要です。'},401);const b=r.request().postDataJSON();
     if(b.action==='list')return json({cells:cells.map(({description,image_url,...c})=>c),server_now:new Date().toISOString()});
     if(b.action==='preview')return json({cell:cells.find(c=>c.id===b.cellId),previewToken:'fixture-'+version});
     if(b.action==='delete'){if(b.adminKey!=='fixture-delete-only')return json({error:'管理者パスワードが違います。'},401);if(b.previewToken!=='fixture-'+version)return json({error:'対象が変更・削除されています。一覧を更新して再確認してください。'},409);cells=cells.filter(c=>c.id!==b.cellId);deletes++;return json({ok:true});}
    }
    return r.continue();
   });
   await page.goto(origin+'/support');assert.ok(page.url().endsWith('/admin'));await page.getByLabel('管理者パスワード',{exact:true}).fill('fixture-login-only');await page.getByRole('button',{name:'ログイン',exact:true}).click();
   await page.getByRole('button',{name:'セル管理・削除',exact:true}).click();await page.getByRole('article').first().waitFor();assert.equal(await page.getByRole('article').count(),32);await page.getByRole('button',{name:'次の32件',exact:true}).click();assert.equal(await page.getByRole('article').count(),32);await page.getByRole('button',{name:'次の32件',exact:true}).click();assert.equal(await page.getByRole('article').count(),1);
   await page.getByLabel('タイトル・座標・セル番号',{exact:true}).fill('管理確認01');assert.equal(await page.getByRole('article').count(),1);await page.getByRole('button',{name:'対象を確認',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.waitFor();assert.match(await dialog.innerText(),/削除対象の本文/);assert.equal(await dialog.getByRole('button',{name:'このセルを削除する',exact:true}).isEnabled(),false);
   await dialog.getByLabel('確認文字列：削除 0,0',{exact:true}).press('Shift+Tab');assert.equal(await dialog.getByRole('button',{name:'キャンセル',exact:true}).evaluate(el=>el===document.activeElement),true);await dialog.getByRole('button',{name:'キャンセル',exact:true}).click();assert.equal(deletes,0);
   await page.getByRole('button',{name:'対象を確認',exact:true}).click();await dialog.getByLabel('確認文字列：削除 0,0',{exact:true}).fill('削除 0,0');await dialog.getByLabel('管理者削除用パスワード',{exact:true}).fill('wrong-fixture');await dialog.getByRole('button',{name:'このセルを削除する',exact:true}).click();await dialog.getByText('管理者パスワードが違います。',{exact:true}).waitFor();assert.equal(await dialog.getByLabel('管理者削除用パスワード',{exact:true}).inputValue(),'');assert.equal(logged,true);assert.equal(deletes,0);
   version++;await dialog.getByLabel('管理者削除用パスワード',{exact:true}).fill('fixture-delete-only');await dialog.getByRole('button',{name:'このセルを削除する',exact:true}).click();await dialog.getByText('対象が変更・削除されています。一覧を更新して再確認してください。',{exact:true}).waitFor();assert.equal(deletes,0);await dialog.getByRole('button',{name:'キャンセル',exact:true}).click();
   await page.getByRole('button',{name:'対象を確認',exact:true}).click();await dialog.getByLabel('確認文字列：削除 0,0',{exact:true}).fill('削除 0,0');await dialog.getByLabel('管理者削除用パスワード',{exact:true}).fill('fixture-delete-only');await page.screenshot({path:path.join(out,'confirmation-'+width+'.png'),fullPage:true});await dialog.getByRole('button',{name:'このセルを削除する',exact:true}).click();await page.getByText('この条件に該当するセルはありません。',{exact:true}).waitFor();assert.equal(deletes,1);assert.match(await page.getByRole('status').innerText(),/返金は実行していません/);
   await page.getByRole('button',{name:'障害・対象注文',exact:true}).click();await page.getByText('障害はまだ登録されていません。',{exact:true}).waitFor();await page.getByRole('button',{name:'問い合わせ管理',exact:true}).click();await page.getByRole('button',{name:'新しい問い合わせを登録',exact:true}).waitFor();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.ok(await page.evaluate(()=>!JSON.stringify(localStorage).includes('fixture-delete-only')));await page.screenshot({path:path.join(out,'management-'+width+'.png'),fullPage:true});
   await page.getByRole('button',{name:'ログアウト',exact:true}).click();await page.getByLabel('管理者パスワード',{exact:true}).waitFor();assert.equal(await page.getByRole('dialog').count(),0);assert.doesNotMatch(await page.locator('main').innerText(),/管理確認01|fixture-delete-only/);assert.deepEqual(errors,[]);
   reports.push({width,oldAddressRedirects:true,pagination65:true,previewCancelDoesNotDelete:true,separatePasswordRequired:true,passwordCleared:true,stalePreviewRejected:true,fixtureDeletedOnce:true,existingManagementTabs:true,noHorizontalOverflow:true,logoutClearsData:true,errors});await context.close();
  }
  const context=await browser.newContext(),page=await context.newPage();await page.goto(origin+'/admin');const worker=await page.evaluate(async()=>{const r=await navigator.serviceWorker.ready;return {scope:r.scope,caches:await caches.keys()};});assert.equal(worker.scope,origin+'/admin');assert.deepEqual(worker.caches,[]);assert.equal(await page.locator('link[rel=manifest]').getAttribute('href'),'/admin/manifest.webmanifest');await context.setOffline(true);const offline=await page.evaluate(async()=>{try{await fetch('/api/support/cells',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"action":"list"}',cache:'no-store'});return false;}catch{return true;}});assert.equal(offline,true);await context.setOffline(false);await context.close();
  const evidence={reports,manifestScoped:true,iconsAvailable:true,workerNetworkOnly:true,workerCachesEmpty:true,offlineDoesNotReturnSavedCustomerData:true,productionWrites:false};fs.writeFileSync(path.join(out,'evidence.json'),JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));
 }finally{if(browser)await browser.close();server.kill();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
