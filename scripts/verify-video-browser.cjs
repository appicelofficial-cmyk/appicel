'use strict';
// Local UI test with a REAL synthetic H.264/AAC file. All DB/Stripe routes are
// intercepted: this is not evidence of live Supabase uploads or test payments.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
async function main(){
 const [driver,fixture,output]=process.argv.slice(2);
 if(!driver||!fixture||!output)throw Error('Usage: node verify-video-browser.cjs <playwright-core dir> <synthetic mp4> <output dir>');
 const {chromium}=require(path.resolve(driver));
 const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();
 const movie=fs.readFileSync(fixture);fs.mkdirSync(output,{recursive:true});let playbackCalls=0,mediaRequests=0;
 const now=Date.now(),expiry=new Date(now+86400000).toISOString();
 const cell={id:'11111111-1111-4111-8111-111111111111',x:0,y:0,title:'Video test fixture',author:'test',description:'Synthetic video',is_premium:true,has_video:true,rental_days:1,expires_at:expiry,image_url:'http://localhost:3200/__video-test-image.png',comments_enabled:false};
 const image=await require('sharp')({create:{width:64,height:64,channels:3,background:'#24685a'}}).png().toBuffer();
 const json=(route,body)=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
 await page.route('**/*.supabase.co/**',route=>{
  const url=route.request().url();return json(route,url.includes('/rest/v1/cells?')?[cell]:[]);
 });
 await page.route('**/api/board-availability',route=>json(route,{server_now:new Date(now).toISOString(),cells:[{x:0,y:0,expires_at:expiry}],holds:[],editors:[],slots:[{x:0,y:0,slot_id:cell.id},{x:1,y:0,slot_id:'22222222-2222-4222-8222-222222222222'}]}));
 await page.route('**/api/checkout-status',route=>json(route,{status:'none'}));
 await page.route('**/api/checkout-owner',route=>json(route,{ok:true}));
 await page.route('**/api/edit-cell',route=>json(route,{status:'editing',expires_at:expiry}));
 await page.route('**/api/record-view',route=>json(route,{ok:true}));
 await page.route('**/api/cell-video',route=>{playbackCalls++;return json(route,{url:'http://localhost:3200/__video-test.mp4'})});
 await page.route('**/__video-test-image.png',route=>route.fulfill({contentType:'image/png',body:image}));
 await page.route('**/__video-test.mp4',route=>{
  mediaRequests++;const range=route.request().headers().range;
  if(!range)return route.fulfill({contentType:'video/mp4',body:movie});
  const match=range.match(/bytes=(\d+)-(\d*)/);const start=Number(match[1]),end=match[2]?Math.min(Number(match[2]),movie.length-1):movie.length-1;
  return route.fulfill({status:206,headers:{'Content-Type':'video/mp4','Accept-Ranges':'bytes','Content-Range':`bytes ${start}-${end}/${movie.length}`},body:movie.subarray(start,end+1)});
 });
 try{
  await page.goto('http://localhost:3200',{waitUntil:'networkidle'});
  await page.locator('[data-testid="board-viewport"][aria-busy="false"]').waitFor();
  assert.equal(await page.locator('[data-testid="board-grid"] video').count(),0);assert.equal(mediaRequests,0);assert.equal(playbackCalls,0);
  await page.locator('[data-cell="0,0"]').click();await page.getByRole('button',{name:'動画を再生',exact:true}).waitFor();
  assert.equal(mediaRequests,0);assert.equal(playbackCalls,0);assert.equal(await page.locator('video').count(),0);
  const playButton=page.getByRole('button',{name:'動画を再生',exact:true});
  const playBounds=await playButton.boundingBox();
  const imageBounds=await page.getByRole('region',{name:'投稿動画'}).boundingBox();
  const firstImage=page.locator('[data-testid="cell-detail"] img').last();
  const firstImageBounds=await firstImage.boundingBox();
  assert.ok(firstImageBounds && imageBounds && firstImageBounds.x >= imageBounds.x+imageBounds.width-1);
  assert.ok(playBounds && imageBounds);
  assert.ok(Math.abs(playBounds.x+playBounds.width/2-imageBounds.x-imageBounds.width/2)<1);
  assert.ok(Math.abs(playBounds.y+playBounds.height/2-imageBounds.y-imageBounds.height/2)<1);
  await page.screenshot({path:path.join(output,'detail-before-play.png')});
  await page.getByRole('button',{name:'動画を再生',exact:true}).click();
  await page.waitForFunction(()=>{const v=document.querySelector('video');return v&&v.currentTime>0.1&&!v.paused;},{timeout:15000});
  assert.equal(playbackCalls,1);assert.ok(mediaRequests>0);
  await page.screenshot({path:path.join(output,'detail-playing.png')});
  await page.locator('[data-testid="cell-detail"]').getByRole('button',{name:'×',exact:true}).click();
  await page.locator('[data-cell="1,0"]').click();await page.locator('select').filter({has:page.locator('option[value="premium_1d"]')}).selectOption('premium_1d');
  const input=page.getByLabel('動画を選択・差し替え');
  await input.setInputFiles({name:'bad.webm',mimeType:'video/webm',buffer:Buffer.from('invalid')});
  await page.getByRole('alert').filter({hasText:'MP4'}).waitFor();
  await input.setInputFiles({name:'first.mp4',mimeType:'video/mp4',buffer:movie});await page.getByText('first.mp4',{exact:false}).waitFor();
  await input.setInputFiles({name:'replacement.mp4',mimeType:'video/mp4',buffer:movie});await page.getByText('replacement.mp4',{exact:false}).waitFor();
  await page.getByRole('button',{name:'動画を取り外す',exact:true}).click();assert.equal(await page.getByRole('button',{name:'動画を取り外す',exact:true}).count(),0);
  await page.screenshot({path:path.join(output,'form-video-removed.png')});
  console.log(JSON.stringify({mode:'local-browser-real-mp4-mocked-services',noBoardVideo:true,noDetailMediaBeforeClick:true,playedAfterClick:true,selectionReplacementRemoval:true,formatError:true,playbackCalls,mediaRequests}));
 }finally{await context.close();await browser.close();}
}
main().catch(e=>{console.error('Video browser test failed: '+e.message);process.exitCode=1});
