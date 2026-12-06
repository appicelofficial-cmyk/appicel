'use strict';
// Local browser regression: all data, editing and view-recording calls are fixtures.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict');
async function main(){
 const {chromium}=require(path.resolve(process.argv[2]));
 const output=path.resolve(process.argv[3]||'review-artifacts/one-hand-mode');fs.mkdirSync(output,{recursive:true});
 const origin='http://127.0.0.1:3251';
 const server=cp.spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3251'],{windowsHide:true,stdio:'ignore',env:{...process.env,NEXT_PUBLIC_SUPABASE_URL:'https://build.invalid',NEXT_PUBLIC_SUPABASE_ANON_KEY:'build-only',NEXT_TELEMETRY_DISABLED:'1'}});
 let browser;
 try{
  for(let i=0;i<60;i++){if(server.exitCode!==null)throw Error('Local server exited');try{if((await fetch(origin)).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const reports=[];
  const expiry=new Date(Date.now()+86400000).toISOString();
  const image=await require('sharp')({create:{width:160,height:160,channels:3,background:'#165b58'}}).png().toBuffer();
  const cells=[{id:'11111111-1111-4111-8111-111111111111',x:0,y:0,title:'FIRST POST'},
   {id:'22222222-2222-4222-8222-222222222222',x:4,y:0,title:'SECOND ROW'},
   {id:'33333333-3333-4333-8333-333333333333',x:30,y:31,title:'LAST ROW'}].map((c,index)=>({...c,created_at:new Date(Date.now()-(2-index)*60000).toISOString(),expires_at:expiry,is_premium:false,comments_enabled:false,image_url:origin+'/fixture.png',rental_days:1}));
  const slots=Array.from({length:1024},(_,i)=>({x:i%32,y:Math.floor(i/32),slot_id:'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0')}));
  async function create(width,blockedStorage=false){
   const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true});
   if(blockedStorage)await context.addInitScript(()=>{Storage.prototype.getItem=Storage.prototype.setItem=()=>{throw new DOMException('Blocked','SecurityError');};});
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   const json=(r,data)=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
   await page.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.hostname==='build.invalid'||u.hostname.endsWith('.supabase.co'))return json(r,u.pathname==='/rest/v1/cells'?cells:[]);
    if(u.origin!==origin)return r.abort();
    if(u.pathname==='/fixture.png')return r.fulfill({contentType:'image/png',body:image});
    if(u.pathname==='/api/board-availability')return json(r,{server_now:new Date().toISOString(),cells:cells.map(({x,y,expires_at})=>({x,y,expires_at})),holds:[{x:2,y:0,expires_at:expiry}],editors:[{x:3,y:0,expires_at:expiry}],slots});
    if(u.pathname.startsWith('/api/'))return json(r,u.pathname==='/api/edit-cell'?{status:'editing',expires_at:expiry}:{status:'none'});
    return r.continue();
   });
   await page.goto(origin);await page.locator('[data-testid="board-viewport"][aria-busy="false"]').waitFor();
   await page.waitForFunction(()=>document.body.textContent.includes('残り1020/1024'));
   return {context,page,errors};
  }
  for(const width of [320,390,430]){
   const {context,page,errors}=await create(width);
   try{
    const grid=page.locator('[data-testid="board-grid"]');
    const normalTransform=await grid.evaluate(el=>getComputedStyle(el).transform);
    await page.getByRole('button',{name:'片手モード（4列）',exact:true}).click();
    await page.locator('main[data-view-mode="one-hand"]').waitFor();
    const boxes=await page.locator('[data-cell]').evaluateAll(els=>els.slice(0,5).map(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};}));
    assert.equal(await page.locator('[data-cell]').count(),1024);
    assert.deepEqual(await page.locator('[data-cell]').evaluateAll(els=>els.slice(0,3).map(el=>el.dataset.cell)),['30,31','4,0','0,0']);
    assert.equal(new Set(boxes.slice(0,4).map(b=>b.y)).size,1);assert.ok(boxes[4].y>boxes[0].y);
    for(const b of boxes)assert.ok(Math.abs(b.width-b.height)<1&&b.width>=68);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.equal(await page.locator('[data-cell="2,0"]').getAttribute('title'),'決済手続き中');
    assert.equal(await page.locator('[data-cell="3,0"]').getAttribute('title'),'ほかのユーザーが編集中');
    assert.equal(await page.locator('[data-testid="board-grid"] video').count(),0);
    await page.screenshot({path:path.join(output,'one-hand-'+width+'.png')});
    const cdp=await context.newCDPSession(page);
    const touch=y=>[{id:1,x:width/2,y,radiusX:2,radiusY:2,force:1}];
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:touch(600)});
    for(const y of [550,500,450,400,350,300]){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:touch(y)});await page.waitForTimeout(25);}
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await page.waitForFunction(()=>scrollY>100);
    assert.equal(await page.locator('[data-testid="cell-detail"]').count(),0);
    assert.equal(await page.getByText('新規投稿',{exact:true}).count(),0);
    // Stop the browser's inertial fling before measuring a precise saved offset.
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:touch(500)});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
    // Restore precisely after switching away, without refitting the normal view.
    await page.evaluate(()=>scrollTo({top:800,behavior:'instant'}));await page.waitForTimeout(250);
    const scroll=await page.evaluate(()=>scrollY);
    await page.getByRole('button',{name:'通常の盤面に戻る',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('main')?.dataset.viewMode==='board'&&scrollY===0);
    assert.equal(await grid.evaluate(el=>getComputedStyle(el).transform),normalTransform);
    await page.getByRole('button',{name:'片手モード（4列）',exact:true}).click();
    await page.waitForFunction(y=>Math.abs(scrollY-y)<2,scroll,{timeout:5000});
    await page.getByRole('button',{name:'↑ 先頭',exact:true}).click();await page.waitForFunction(()=>scrollY===0);
    await page.locator('[data-cell="4,0"]').click();await page.locator('[data-testid="cell-detail"]').waitFor();
    await page.getByRole('heading',{name:'SECOND ROW',exact:true}).waitFor();
    await page.locator('[data-testid="cell-detail"]').getByRole('button',{name:'×',exact:true}).click();
    await page.locator('[data-cell="30,31"]').click();await page.getByRole('heading',{name:'LAST ROW',exact:true}).waitFor();
    await page.locator('[data-testid="cell-detail"]').getByRole('button',{name:'×',exact:true}).click();
    await page.evaluate(()=>scrollTo({top:document.body.scrollHeight,behavior:'instant'}));
    await page.locator('[data-cell="31,31"]').click();await page.getByText('新規投稿',{exact:true}).waitFor();
    await page.locator('select').filter({has:page.locator('option[value="premium_1d"]')}).selectOption('premium_1d');await page.getByText('動画（任意）',{exact:true}).waitFor();
    await page.getByRole('button',{name:'×',exact:true}).click();
    await page.reload();await page.locator('main[data-view-mode="one-hand"]').waitFor();
    await page.setViewportSize({width:1440,height:900});await page.locator('main[data-view-mode="board"]').waitFor();
    assert.equal(await page.getByRole('navigation',{name:'スマホの閲覧モード'}).isVisible(),false);
    assert.equal((await grid.evaluate(el=>getComputedStyle(el).gridTemplateColumns)).split(' ').length,32);
    assert.deepEqual(errors,[]);
    reports.push({width,fourColumns:true,squareCells:true,nativeTouchScroll:true,noAccidentalTap:true,coordinateSelection:true,all1024Reachable:true,restoredScroll:true,restoredNormalView:true,persistedMode:true,desktopUnchanged:true,pageErrors:errors});
   }finally{await context.close();}
  }
  const blocked=await create(390,true);try{await blocked.page.getByRole('button',{name:'片手モード（4列）',exact:true}).click();await blocked.page.locator('main[data-view-mode="one-hand"]').waitFor();assert.deepEqual(blocked.errors,[]);}finally{await blocked.context.close();}
  fs.writeFileSync(path.join(output,'evidence.json'),JSON.stringify({mode:'local-build-with-fixture-services',productionWrites:0,reports,blockedStorageSupported:true},null,2));
  console.log(JSON.stringify({reports,blockedStorageSupported:true}));
 }finally{
  if(browser)await browser.close();
  if(server.exitCode===null){if(process.platform==='win32')cp.spawnSync('taskkill.exe',['/PID',String(server.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});else server.kill();}
 }
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
