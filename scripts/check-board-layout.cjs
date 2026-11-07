'use strict';
// Headless fixture only. Uses a fresh browser profile; never opens the user's browser/session.
const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');const {spawn}=require('node:child_process');
const isolated=process.argv.includes('--isolated');
const origin=isolated?'http://localhost:3200':'http://127.0.0.1:3100';
const comparing=process.argv.includes('--compare')||isolated;
const symmetry=process.argv.includes('--symmetric');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function main(){
 const response=await fetch(origin,{signal:AbortSignal.timeout(30000)});
 if(!response.ok||(!isolated&&!response.headers.get('content-security-policy')?.includes("form-action 'none'")))throw new Error('fixture-required');
 const executable=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(f=>fs.existsSync(f));
 if(!executable)throw new Error('headless-browser-unavailable');
 const profileRoot=path.resolve(__dirname,'../.local-board-preview/browser-profiles');fs.mkdirSync(profileRoot,{recursive:true});
 const profile=fs.mkdtempSync(path.join(profileRoot,'board-'));
 const child=spawn(executable,['--headless=new','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-sync','--disable-extensions','--disable-component-update','--disable-features=MediaRouter,OptimizationHints'],{stdio:'ignore',windowsHide:true});
 let sequence=0,socket;const pending=new Map();let mutations=0,mockedViews=0;const blockedWriteCategories={},results=[];
 child.on('error',()=>{});
 function send(method,params={},sessionId){return new Promise((resolve,reject)=>{const id=++sequence;const timeout=setTimeout(()=>{pending.delete(id);reject(new Error('headless-timeout'));},method==='Browser.close'?1000:30000);pending.set(id,{resolve,reject,timeout});socket.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));});}
 function receive(data){let msg;try{msg=JSON.parse(data);}catch{return;}
  if(msg.id){const task=pending.get(msg.id);if(task){pending.delete(msg.id);clearTimeout(task.timeout);msg.error?task.reject(new Error('headless-command-failed')):task.resolve(msg.result);}}
  if(msg.method==='Fetch.requestPaused'){
   const req=msg.params.request;
   if(!isolated&&req.url===origin+'/api/record-view'&&req.method==='POST'){
    mockedViews++;
    send('Fetch.fulfillRequest',{requestId:msg.params.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'application/json'}],body:Buffer.from('{"recorded":false}').toString('base64')},msg.sessionId).catch(()=>{});return;
   }
   if(isolated){
    // Render the actual isolated UI, but never invoke its APIs (some GETs reconcile orders).
    const url=new URL(req.url),local=url.origin===origin;
    const headers=[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:origin},{name:'Access-Control-Allow-Headers',value:'apikey,authorization,content-type,x-client-info,prefer'},{name:'Access-Control-Allow-Methods',value:'GET,OPTIONS'}];
    let payload;
    if(req.method==='OPTIONS')payload='';
    else if(req.method==='GET'&&local&&url.pathname==='/api/board-availability')payload=JSON.stringify({server_now:new Date().toISOString(),cells:[],holds:[]});
    else if(req.method==='GET'&&local&&url.pathname==='/api/checkout-status')payload=JSON.stringify({status:'none'});
    else if(req.method==='GET'&&url.hostname.endsWith('.supabase.co')&&url.pathname.startsWith('/rest/v1/'))payload='[]';
    if(payload!==undefined){send('Fetch.fulfillRequest',{requestId:msg.params.requestId,responseCode:req.method==='OPTIONS'?204:200,responseHeaders:headers,body:Buffer.from(payload).toString('base64')},msg.sessionId).catch(()=>{});return;}
    const asset=local&&(url.pathname==='/'||url.pathname.startsWith('/_next/'))&&req.method==='GET';
    if(!asset){if(req.method!=='GET'){
      const category=local&&url.pathname.startsWith('/__nextjs')?'next-dev-diagnostics':local&&url.pathname.startsWith('/api/')?'app-api':url.hostname.endsWith('.supabase.co')?'external-app':'other';
      blockedWriteCategories[category]=(blockedWriteCategories[category]||0)+1;
      if(category!=='next-dev-diagnostics')mutations++;
    }send('Fetch.failRequest',{requestId:msg.params.requestId,errorReason:'BlockedByClient'},msg.sessionId).catch(()=>{});return;}
   }
   const allowed=req.url.startsWith(origin+'/')&&req.method==='GET';
   if(req.method!=='GET')mutations++;
   send(allowed?'Fetch.continueRequest':'Fetch.failRequest',allowed?{requestId:msg.params.requestId}:{requestId:msg.params.requestId,errorReason:'BlockedByClient'},msg.sessionId).catch(()=>{});
  }
 }
 async function evaluate(session,expression){const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true},session);if(result.exceptionDetails)throw new Error('fixture-evaluation-failed');return result.result.value;}
 const measurements=`(() => {
  const viewport=document.querySelector('[data-testid="board-viewport"]'),grid=document.querySelector('[data-testid="board-grid"]'),ranking=document.querySelector('[data-testid="board-ranking"]'),summary=document.querySelector('[aria-live="polite"]'),reserve=document.querySelector('[data-testid="board-reserve"]');
  if(summary&&!/残り\\d+セル/.test(summary.textContent||''))return null;
  if(!viewport||!grid||!ranking||(viewport.getAttribute('aria-busy')!=='false'&&viewport.getAttribute('data-reference-ready')!=='true'))return null;
  const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom}};
  const logo=document.createRange();logo.selectNodeContents(document.querySelector('h1'));
  return {viewport:rect(viewport),grid:rect(grid),ranking:rect(ranking),heading:rect(document.querySelector('h1')),logo:rect(logo),displayCenter:document.documentElement.clientWidth/2,reserve:reserve?rect(reserve):null,reserveHidden:!reserve||getComputedStyle(reserve).display==='none',reserveEmpty:!reserve||reserve.textContent.trim()==='',transform:grid.style.transform,horizontalOverflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+1};
 })()`;
 try{
  let connection;
  for(let i=0;i<100;i++){
   try{const [port,endpoint]=fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').trim().split(/\r?\n/);if(/^\d+$/.test(port)&&Number(port)>1023&&Number(port)<65536&&/^\/devtools\/browser\/[a-f0-9-]+$/.test(endpoint)){connection='ws://127.0.0.1:'+port+endpoint;break;}}catch{}
   if(child.exitCode!==null)throw new Error('headless-start-failed');await delay(100);
  }
  if(!connection)throw new Error('headless-start-timeout');
  socket=new WebSocket(connection);socket.addEventListener('message',event=>receive(event.data));
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',()=>reject(new Error('headless-connection-failed')),{once:true});});
  await send('Browser.getVersion');
  const sizes=comparing&&!isolated?[[1366,900,false],[1920,1080,false],[390,844,true]]:[[1024,900,false],[1279,900,false],[1280,900,false],[1366,900,false],[1440,900,false],[1920,1080,false],[390,844,true]];
  for(const route of (comparing&&!isolated?['/reference-main','/before-fit','/']:['/']))for(const [width,height,mobile] of sizes){
   const {targetId}=await send('Target.createTarget',{url:'about:blank'});const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
   await send('Page.enable',{},sessionId);await send('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'}]},sessionId);
   if(isolated){await send('Network.enable',{},sessionId);await send('Network.setBlockedURLs',{urls:['wss://*','ws://*']},sessionId);}
   await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile},sessionId);
   if(mobile)await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2},sessionId);
   await send('Page.addScriptToEvaluateOnNewDocument',{source:`window.__fixtureIntervals=[];const interval=window.setInterval;window.setInterval=(callback,ms,...args)=>{if(ms===15000)window.__fixtureIntervals.push(callback);return interval(callback,ms,...args);};`},sessionId);
   await send('Page.navigate',{url:origin+route},sessionId);
   let initial;
   for(let i=0;i<200;i++){initial=await evaluate(sessionId,measurements);if(initial)break;await delay(100);}
   assert.ok(initial,'board readiness');
   const v=initial.viewport,g=initial.grid,r=initial.ranking;
   if(initial.reserve){
    const centers={board:g.x+g.width/2,logo:initial.logo.x+initial.logo.width/2,display:initial.displayCenter};
    assert.ok(Math.abs(centers.board-centers.logo)<0.5&&Math.abs(centers.board-centers.display)<0.5,'board/logo/display horizontal centers');
    assert.ok(initial.reserveEmpty,'reserve has no content');
    if(!initial.reserveHidden){
     assert.equal(initial.reserve.width,256);assert.equal(r.width,initial.reserve.width,'equal side widths');
     assert.ok(initial.reserve.right<=v.x+1&&v.right<=r.x+1,'three columns stay separate');
    }else assert.ok(r.y>=v.bottom-1,'stacked ranking below board');
    assert.ok(!initial.horizontalOverflow,'no horizontal page overflow');
    assert.ok(g.x>=v.x-1&&g.right<=v.right+1&&g.y>=v.y-1&&g.bottom<=v.bottom+1,'initial board stays in middle');
    if(mobile)assert.ok(initial.reserveHidden,'no reserve on mobile');
   }
   if(comparing){
    const label=isolated?(symmetry?'isolated-symmetric':process.argv.includes('--after')?'isolated-after':'isolated-before'):route==='/'?'after':route.slice(1),output=path.resolve(__dirname,'../.local-board-preview/measurements');fs.mkdirSync(output,{recursive:true});
    const capture=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false},sessionId);
    fs.writeFileSync(path.join(output,`${label}-${width}x${height}.png`),Buffer.from(capture.data,'base64'));
    const result={variant:label,screen:[width,height],...initial};results.push(result);console.log(JSON.stringify(result));
    await send('Target.closeTarget',{targetId});continue;
   }
   assert.ok(Math.abs(g.x+g.width/2-(v.x+v.width/2))<1,'horizontal center');
   assert.ok(Math.abs(g.y+g.height/2-(v.y+v.height/2))<1,'vertical center');
   assert.ok(g.x>=v.x-1&&g.right<=v.right+1&&g.y>=v.y-1&&g.bottom<=v.bottom+1,'initial board fits');
   assert.ok(!initial.horizontalOverflow,'no horizontal page overflow');
   assert.ok(initial.reserveHidden?r.y>=v.bottom-1:r.x>=v.right-1,'ranking stays outside viewport');
   const x=Math.round(v.x+v.width/2),y=Math.round(v.y+v.height/2);
   await send('Input.dispatchMouseEvent',{type:'mouseWheel',x,y,deltaX:0,deltaY:-1500},sessionId);await delay(100);
   const zoomed=await evaluate(sessionId,measurements);assert.notEqual(zoomed.transform,initial.transform,'wheel zoom');
   if(mobile){
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:1,x:x-35,y},{id:2,x:x+35,y}]},sessionId);
    await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{id:1,x:x-55,y},{id:2,x:x+55,y}]},sessionId);await delay(100);
    const pinched=await evaluate(sessionId,measurements);assert.notEqual(pinched.transform,zoomed.transform,'pinch zoom');
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]},sessionId);
   }
   const beforeDrag=await evaluate(sessionId,measurements);
   for(const [dx,dy] of [[80,0],[-160,0],[0,80],[0,-160]]){
    const previous=await evaluate(sessionId,measurements);
    if(mobile){
     await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:1,x,y}]},sessionId);
     await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{id:1,x:x+dx,y:y+dy}]},sessionId);
     await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]},sessionId);
    }else{
     await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1},sessionId);
     await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:x+dx,y:y+dy,button:'left',buttons:1},sessionId);
     await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:x+dx,y:y+dy,button:'left',buttons:0,clickCount:1},sessionId);
    }await delay(70);
    const moved=await evaluate(sessionId,measurements);
    assert.equal(Math.sign(dx?moved.grid.x-previous.grid.x:moved.grid.y-previous.grid.y),Math.sign(dx||dy),'each drag direction');
   }
   const operated=await evaluate(sessionId,measurements);assert.notEqual(operated.transform,beforeDrag.transform,'pan');
   await evaluate(sessionId,'Promise.all(window.__fixtureIntervals.map(callback=>callback())).then(()=>true)');await delay(300);
   const polled=await evaluate(sessionId,measurements);assert.equal(polled.transform,operated.transform,'polling preserves pan and zoom');
   assert.equal(await evaluate(sessionId,'document.querySelectorAll("main > div.fixed.inset-0").length'),0,'drag does not open cell or posting form');
   const viewsBefore=mockedViews;
   const rankPoint=await evaluate(sessionId,'(() => {const button=document.querySelector("[data-testid=board-ranking] button");button.scrollIntoView({block:"center",behavior:"instant"});const r=button.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()');
   await send('Input.dispatchMouseEvent',{type:'mousePressed',...rankPoint,button:'left',buttons:1,clickCount:1},sessionId);
   await send('Input.dispatchMouseEvent',{type:'mouseReleased',...rankPoint,button:'left',buttons:0,clickCount:1},sessionId);await delay(100);
   assert.equal(await evaluate(sessionId,'document.querySelectorAll("[data-testid=cell-detail]").length'),1,'ranking opens details');
   assert.equal(mockedViews,viewsBefore+1,'view request mocked without server write');
   await evaluate(sessionId,'document.querySelector("[data-testid=cell-detail] button").click()');
   console.log(JSON.stringify({viewport:[width,height],mobile,boardPixels:Math.round(g.width),centers:{board:g.x+g.width/2,logo:initial.logo.x+initial.logo.width/2,display:initial.displayCenter},sideWidths:[initial.reserve.width,r.width],stacked:initial.reserveHidden,panAndZoom:true,pollingPreserved:true,rankingClickable:true}));
   await send('Target.closeTarget',{targetId});
  }
  if(isolated)console.log(JSON.stringify({stage:'blocked-write-request-categories',categories:blockedWriteCategories}));
  if(symmetry){const output=path.resolve(__dirname,'../.local-board-preview/measurements');fs.writeFileSync(path.join(output,'symmetric-metrics.json'),JSON.stringify(results,null,2)+'\n');}
  assert.equal(mutations,0,'fixture must not attempt mutations');
 }finally{
  if(socket?.readyState===WebSocket.OPEN){try{await send('Browser.close');}catch{}socket.close();}child.kill();
  for(const task of pending.values())clearTimeout(task.timeout);
 }
}
main().catch(()=>{console.error('FAIL: local fixture layout verification; details suppressed');process.exitCode=1;});
