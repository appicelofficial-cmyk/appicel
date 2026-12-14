'use strict';
// Local browser + synthetic content. Never calls production or real checkout.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict');
async function main(){
 const {chromium}=require(path.resolve(process.argv[2])),output=path.resolve('review-artifacts/post-text'),origin='http://127.0.0.1:3256',sharp=require('sharp');fs.mkdirSync(output,{recursive:true});
 const text=require('../tests/helpers/load-video-ts.cjs')()('lib/post-text.ts');
 const server=cp.spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3256'],{stdio:'ignore',windowsHide:true,env:{...process.env,NEXT_PUBLIC_SUPABASE_URL:'https://build.invalid',NEXT_PUBLIC_SUPABASE_ANON_KEY:'build-only'}});let browser;
 try{
  for(let i=0;i<60;i++){if(server.exitCode!==null)throw Error('Local server exited');try{if((await fetch(origin)).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});const reports=[];
  const expiry=new Date(Date.now()+86400000).toISOString(),image=await sharp({create:{width:80,height:80,channels:3,background:'blue'}}).png().toBuffer(),slots=Array.from({length:1024},(_,i)=>({x:i%32,y:Math.floor(i/32),slot_id:'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0')}));
  for(const width of [390,1440]){
   const context=await browser.newContext({viewport:{width,height:844},isMobile:width<768,hasTouch:width<768}),page=await context.newPage(),errors=[],sent=[],alerts=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{alerts.push(d.message());await d.dismiss();});
   const json=(r,data)=>r.fulfill({contentType:'application/json',body:JSON.stringify(data)});
   await page.route('**/*',r=>{const req=r.request(),u=new URL(req.url());if(u.hostname==='build.invalid'||u.hostname.endsWith('.supabase.co'))return json(r,[]);if(u.origin!==origin)return r.abort();if(u.pathname==='/api/board-availability')return json(r,{server_now:new Date().toISOString(),slots,cells:[],holds:[],editors:[]});if(u.pathname==='/api/translate-content')return json(r,{available:false});if(u.pathname==='/api/checkout-owner')return json(r,{ok:true});if(u.pathname==='/api/edit-cell')return json(r,{status:'editing',expires_at:expiry});if(u.pathname==='/api/upload-cell-image')return json(r,{url:origin+'/image.png'});if(u.pathname==='/api/create-checkout-session'){const body=req.postDataJSON();const checked=text.validatePostText(body,true);assert(checked.ok);sent.push(body);return json(r,{url:origin+'/fixture-checkout'});}if(u.pathname==='/fixture-checkout')return r.fulfill({contentType:'text/html',body:'Checkout fixture'});if(u.pathname.startsWith('/api/'))return json(r,{status:'none'});return r.continue();});
   try{
    await page.goto(origin);await page.locator('[data-testid="board-viewport"][aria-busy="false"]').waitFor();await page.locator('[data-cell="0,0"]').click();await page.getByRole('heading',{name:'新規投稿',exact:true}).waitFor();
    const title=page.getByPlaceholder('タイトル（60文字まで・必須）'),author=page.getByPlaceholder('投稿者名（40文字まで・空欄なら名無し）'),body=page.getByPlaceholder('本文（1000文字まで）'),plan=page.locator('select').filter({has:page.locator('option[value="premium_1d"]')});
    assert.equal(await title.getAttribute('maxlength'),null);assert.equal(await author.getAttribute('maxlength'),null);assert.equal(await body.getAttribute('maxlength'),null);
    for(const value of ['e\u0301','👨‍👩‍👧‍👦','🇯🇵','👍🏽','ก้','कि']){await title.fill(value);assert.equal(await page.locator('#post-title-count').innerText(),'1/60文字');}
    await title.dispatchEvent('compositionstart',{data:'か'});await title.fill('か\u3099');assert.equal(await title.inputValue(),'か\u3099');await title.dispatchEvent('compositionend',{data:'か\u3099'});assert.equal(await page.locator('#post-title-count').innerText(),'1/60文字');
    await title.fill('👨‍👩‍👧‍👦'.repeat(61));assert.equal(await title.inputValue(),'👨‍👩‍👧‍👦'.repeat(61));assert.equal(await title.getAttribute('aria-invalid'),'true');await page.getByRole('button',{name:'保存',exact:true}).click();await page.getByRole('button',{name:'保存',exact:true}).waitFor();assert.equal(sent.length,0);assert.match(alerts.at(-1),/60文字/);
    await title.fill('👨‍👩‍👧‍👦'.repeat(60));await author.fill('e\u0301'.repeat(40));await plan.selectOption('premium_1d');const premiumBody=page.getByPlaceholder('本文（2500文字まで）');await premiumBody.fill('文'.repeat(2500));assert.equal(await page.locator('#post-body-count').innerText(),'2500/2500文字');
    await plan.selectOption('normal_free_1d');assert.equal(await page.getByPlaceholder('本文（1000文字まで）').inputValue(),'文'.repeat(2500));assert.equal(await page.locator('#post-body-count').innerText(),'2500/1000文字');assert.match(await page.locator('#post-text-error').innerText(),/1000文字/);
    await page.getByPlaceholder('本文（1000文字まで）').fill('a'+'\u0301'.repeat(5000));assert.match(await page.locator('#post-text-error').innerText(),/容量/);assert.equal(sent.length,0);
    await plan.selectOption('premium_1d');await page.getByPlaceholder('本文（2500文字まで）').fill('文'.repeat(2500));assert.equal(await page.locator('#post-text-error').innerText(),'');await page.locator('input[type="file"][accept="image/*"]').first().setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:image});await page.locator('img.reactEasyCrop_Image').waitFor();
    await page.screenshot({path:path.join(output,'form-'+width+'.png')});await page.getByRole('button',{name:'決済へ進む',exact:true}).click();await page.waitForURL(origin+'/fixture-checkout');assert.equal(sent.length,1);assert.equal(sent[0].title,'👨‍👩‍👧‍👦'.repeat(60));assert.equal(sent[0].author,'é'.repeat(40));assert.equal(sent[0].description,'文'.repeat(2500));assert.deepEqual(errors,[]);
    reports.push({width,graphemeCounter:true,compositionRetained:true,noAutomaticCut:true,planSwitchRetains2500:true,byteCap:true,payloadTitle:60,payloadAuthor:40,payloadBody:2500,checkoutReached:true,pageErrors:errors});
   }finally{await context.close();}
  }
  fs.writeFileSync(path.join(output,'evidence.json'),JSON.stringify({mode:'local-fixtures',productionWrites:0,reports},null,2));console.log(JSON.stringify({reports}));
 }finally{if(browser)await browser.close();if(server.exitCode===null)cp.spawnSync('taskkill.exe',['/PID',String(server.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
