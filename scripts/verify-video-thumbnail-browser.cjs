'use strict';
// Real appicel-test post (15,15), read/play only. No service credentials in browser.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
async function main(){
 const [driver,output,mode]=process.argv.slice(2);if(!driver||!output)throw Error('Required: driver output [fallback]');
 fs.mkdirSync(output,{recursive:true});
 const browser=await require(path.resolve(driver)).chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();
  let videoRequests=0,playbackRequests=0,firstOriginal;
  page.on('response',async r=>{if(new URL(r.url()).pathname==='/rest/v1/cells'){try{const rows=await r.json();const c=Array.isArray(rows)&&rows.find(c=>c.x===15&&c.y===15);if(c)firstOriginal=c.original_image_url||c.image_url;}catch{}}});
  page.on('request',r=>{const u=new URL(r.url());if(u.pathname.endsWith('/video.mp4'))videoRequests++;if(u.pathname==='/api/cell-video')playbackRequests++;});
  await page.goto('http://localhost:3200',{waitUntil:'networkidle'});
  await page.locator('[data-testid="board-viewport"][aria-busy="false"]').waitFor();
  const tile=page.locator('[data-cell="15,15"]'),boardImage=await tile.locator('img').getAttribute('src');
  const thumbResponse=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/cell-video-thumbnail');
  await tile.click();const response=await thumbResponse;
  const region=page.getByRole('region',{name:'投稿動画'}),play=page.getByRole('button',{name:'動画を再生',exact:true});await play.waitFor();
  if(mode==='fallback'){
   assert.equal(response.status(),404);await page.waitForFunction(()=>!document.querySelector('[aria-label="投稿動画"] img'));
  }else{
   assert.equal(response.status(),307);
   await page.waitForFunction(()=>{const i=document.querySelector('[aria-label="投稿動画"] img');return i?.complete&&i.naturalWidth>0;});
  }
  assert.equal(videoRequests,0);assert.equal(playbackRequests,0);assert.equal(await page.locator('video').count(),0);
  const bar=page.getByTestId('video-initial-controls');await bar.waitFor({state:'visible'});
  assert.equal(await bar.locator('input[type="range"]').isDisabled(),true);
  assert.equal(await bar.getByRole('button',{name:'音量（準備中）',exact:true}).isDisabled(),true);
  assert.equal(await bar.getByRole('button',{name:'操作バーから動画を再生',exact:true}).isEnabled(),true);
  const regionBox=await region.boundingBox(),buttonBox=await play.boundingBox();
  const barBox=await bar.boundingBox();
  assert.ok(Math.abs(barBox.y+barBox.height-regionBox.y-regionBox.height)<1,'operation bar must sit at the bottom of the video frame');
  assert.ok(Math.abs(buttonBox.x+buttonBox.width/2-regionBox.x-regionBox.width/2)<1);assert.ok(Math.abs(buttonBox.y+buttonBox.height/2-regionBox.y-regionBox.height/2)<1);
  await page.screenshot({path:path.join(output,mode==='fallback'?'legacy-black-frame.png':'first-frame-before-play.png')});
  await region.hover();await page.getByRole('button',{name:'›',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('[aria-label="投稿動画"]'));
  const detail=page.locator('[data-testid="cell-detail"]');
  assert.ok(firstOriginal);assert.ok((await detail.locator('img').evaluateAll(es=>es.map(e=>e.getAttribute('src')))).includes(firstOriginal));
  assert.equal(await tile.locator('img').getAttribute('src'),boardImage);
  await page.screenshot({path:path.join(output,'attached-image-slide.png')});
  await detail.hover();await page.getByRole('button',{name:'‹',exact:true}).click();await play.waitFor();
  assert.equal(videoRequests,0);assert.equal(playbackRequests,0);
  await play.click();await page.waitForFunction(()=>{const v=document.querySelector('video');return v&&v.currentTime>0.1&&!v.paused;},{timeout:20000});
  assert.ok(videoRequests>0);assert.equal(playbackRequests,1);
  await page.screenshot({path:path.join(output,'playing-in-same-frame.png')});
  await page.locator('video').focus();await page.locator('video').press('Space');
  await page.waitForFunction(()=>document.querySelector('video')?.paused===true);
  await page.locator('video').press('Space');
  await page.waitForFunction(()=>document.querySelector('video')?.paused===false);
  await region.hover();await page.getByRole('button',{name:'›',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('video'));
  console.log(JSON.stringify({mode:mode||'thumbnail',realPost:'15,15',thumbnailStatus:response.status(),noVideoBeforeClick:true,centeredPlayButton:true,initialControlBar:true,unreadyControlsDisabled:true,actualPlayback:true,pauseResume:true,imageSwitching:true,boardImagePreserved:true,videoRemovedOnSlideChange:true}));
 }finally{await browser.close();}
}
main().catch(e=>{console.error('Thumbnail browser test failed: '+e.message);process.exitCode=1});
