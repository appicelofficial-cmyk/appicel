'use strict';
// Local synthetic images and intercepted services only. Never create real payments.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto'),assert=require('node:assert/strict');
async function main(){
 const {chromium}=require(path.resolve(process.argv[2])),sharp=require('sharp'),origin='http://127.0.0.1:3254',output=path.resolve('review-artifacts/image-upload');fs.mkdirSync(output,{recursive:true});
 const fixture=await sharp(crypto.randomBytes(2600*2000*3),{raw:{width:2600,height:2000,channels:3}}).jpeg({quality:96}).withMetadata({orientation:6}).toBuffer();assert(fixture.length>4500000&&fixture.length<8*1024*1024);
 const server=cp.spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3254'],{windowsHide:true,stdio:'ignore',env:{...process.env,NEXT_PUBLIC_SUPABASE_URL:'https://build.invalid',NEXT_PUBLIC_SUPABASE_ANON_KEY:'build-only',NEXT_TELEMETRY_DISABLED:'1'}});let browser;
 try{
  for(let i=0;i<60;i++){if(server.exitCode!==null)throw Error('Local server exited');try{if((await fetch(origin)).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});const reports=[];
  for(const scenario of ['success','image413','checkoutHtml']){
   const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true}),page=await context.newPage(),errors=[],alerts=[],uploads=[],checkouts=[];let fail=true;
   page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{alerts.push(d.message());await d.dismiss();});
   const expiry=new Date(Date.now()+86400000).toISOString(),slots=Array.from({length:1024},(_,i)=>({x:i%32,y:Math.floor(i/32),slot_id:'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0')}));
   const json=(r,data)=>r.fulfill({contentType:'application/json',body:JSON.stringify(data)});
   await page.route('**/*',async route=>{const request=route.request(),u=new URL(request.url());
    if(u.hostname==='build.invalid'||u.hostname.endsWith('.supabase.co'))return json(route,[]);
    if(u.origin!==origin)return route.abort();
    if(u.pathname==='/api/board-availability')return json(route,{server_now:new Date().toISOString(),slots,cells:[],holds:[],editors:[]});
    if(u.pathname==='/api/checkout-status')return json(route,{status:'none'});
    if(u.pathname==='/api/translate-content')return json(route,{available:false});
    if(u.pathname==='/api/checkout-owner')return json(route,{ok:true});
    if(u.pathname==='/api/edit-cell')return json(route,{status:'editing',expires_at:expiry});
    if(u.pathname==='/api/upload-cell-image'){
     const body=request.postDataBuffer();assert(body.length<4500000,'Multipart exceeds hosting limit');
     const form=await new Request(origin+u.pathname,{method:'POST',headers:request.headers(),body}).formData(),file=form.get('file');const bytes=Buffer.from(await file.arrayBuffer()),meta=await sharp(bytes).metadata();assert(file.size<=3500000);assert.equal(meta.exif,undefined);assert.equal(meta.orientation,undefined);uploads.push({bytes:file.size,requestBytes:body.length,width:meta.width,height:meta.height});
     if(scenario==='image413'&&fail){fail=false;return route.fulfill({status:413,contentType:'text/plain',body:'Request Entity Too Large'});}
     return json(route,{url:origin+'/fixture-'+uploads.length+'.jpg'});
    }
    if(u.pathname==='/api/create-checkout-session'){
     const body=request.postDataJSON();assert.equal(body.title,'UPLOAD FIXTURE');assert.equal(body.images.length,2);checkouts.push(body);
     if(scenario==='checkoutHtml'&&fail){fail=false;return route.fulfill({status:502,contentType:'text/html',body:'<html>private gateway failure</html>'});}
     return json(route,{url:origin+'/fixture-checkout'});
    }
    if(u.pathname==='/fixture-checkout')return route.fulfill({contentType:'text/html',body:'<h1>Checkout fixture</h1>'});
    if(u.pathname.startsWith('/api/'))throw Error('Unexpected API '+u.pathname);
    return route.continue();
   });
   try{
    await page.goto(origin);await page.locator('[data-testid="board-viewport"][aria-busy="false"]').waitFor();await page.locator('[data-cell="0,0"]').click();await page.getByRole('heading',{name:'新規投稿',exact:true}).waitFor();
    await page.locator('select').filter({has:page.locator('option[value="normal_1d"]')}).selectOption('normal_1d');await page.getByPlaceholder('タイトル（15文字まで・必須）').fill('UPLOAD FIXTURE');
    for(let n=0;n<2;n++)await page.locator('input[type="file"][accept="image/*"]').nth(n).setInputFiles({name:'synthetic-large-'+n+'.jpg',mimeType:'image/jpeg',buffer:fixture});
    await page.getByRole('button',{name:'決済へ進む',exact:true}).click();
    if(scenario!=='success'){
     await page.getByRole('button',{name:'決済へ進む',exact:true}).waitFor();assert.equal(alerts.length,1);assert.doesNotMatch(alerts[0],/Unexpected|Request Entity|private gateway/);assert.match(alerts[0],scenario==='image413'?/送信データが大きすぎます/:/投稿処理に失敗しました/);
     assert.equal(await page.getByPlaceholder('タイトル（15文字まで・必須）').inputValue(),'UPLOAD FIXTURE');await page.screenshot({path:path.join(output,scenario+'-retry.png')});
     await page.getByRole('button',{name:'決済へ進む',exact:true}).click();
    }
    await page.waitForURL(origin+'/fixture-checkout');assert.deepEqual(errors,[]);
    if(scenario==='checkoutHtml'){assert.deepEqual(checkouts[0],checkouts[1]);assert.equal(uploads.length,3,'Ambiguous checkout retry must not reupload images');}
    if(scenario==='success'){assert.equal(uploads.length,3);assert.equal(alerts.length,0);assert(uploads[0].height>uploads[0].width,'EXIF orientation was applied');}
    reports.push({scenario,inputBytes:fixture.length,uploads,checkoutAttempts:checkouts.length,alerts,retainedDraft:scenario!=='success',reachedCheckout:true,pageErrors:errors});
   }finally{await context.close();}
  }
  fs.writeFileSync(path.join(output,'evidence.json'),JSON.stringify({mode:'local-mobile-browser-synthetic-images',productionWrites:0,reports},null,2));console.log(JSON.stringify({reports}));
 }finally{if(browser)await browser.close();if(server.exitCode===null)cp.spawnSync('taskkill.exe',['/PID',String(server.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
