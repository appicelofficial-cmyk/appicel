'use strict';
// Browser regression with real touch input. Every data/write route is a fixture.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict');
const {isLocale,translateUi,localeDirection}=require('../tests/helpers/load-video-ts.cjs')()('lib/i18n.ts');
async function main(){
 const locale=process.env.APPICEL_VERIFY_LOCALE||'ja';if(!isLocale(locale))throw Error('Unsupported verification language');
 const heading=translateUi(locale,'新規投稿');
 const {chromium}=require(process.argv[2]);
 const output=path.resolve(process.argv[3]||'review-artifacts/mobile-board');fs.mkdirSync(output,{recursive:true});
 const origin=process.argv[4]||'http://127.0.0.1:3231';
 if(!['http://127.0.0.1:3231','https://www.appicel.com','https://appicel.vercel.app'].includes(origin))throw Error('Unsupported verification origin');
 const server=process.argv[4]?null:cp.spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3231'],{stdio:'ignore',windowsHide:true,env:{...process.env,NEXT_PUBLIC_SUPABASE_URL:'https://build.invalid',NEXT_PUBLIC_SUPABASE_ANON_KEY:'build-only'}});
 let browser;
 try{
  if(server)for(let n=0;n<60;n++){if(server.exitCode!==null)throw Error('Local server exited');try{if((await fetch(origin)).ok)break;}catch{}await new Promise(r=>setTimeout(r,500));}
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await context.addInitScript(code=>localStorage.setItem('appicel_language',code),locale);
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.hostname==='build.invalid'||url.hostname.endsWith('.supabase.co'))return route.fulfill({status:200,contentType:'application/json',body:'[]'});
   if(url.origin!==origin)return route.abort();
   if(url.pathname.startsWith('/api/')){
    const body=url.pathname==='/api/board-availability'?{server_now:new Date().toISOString(),cells:[],holds:[],editors:[],slots:[]}:{status:'none'};
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
   }
   return route.continue();
  });
  await page.goto(origin);await page.locator('[data-testid="board-viewport"][aria-busy="false"]').waitFor();
  await page.locator('html[lang="'+locale+'"][dir="'+localeDirection(locale)+'"]').waitFor();
  assert.equal(await page.locator('[data-testid="board-grid"]').evaluate(el=>getComputedStyle(el).direction),'ltr');
  const viewport=await page.locator('[data-testid="board-viewport"]').boundingBox(),center={x:viewport.x+viewport.width/2,y:viewport.y+viewport.height/2};
  const cdp=await context.newCDPSession(page);
  const finger=(id,x,y)=>({id,x,y,radiusX:2,radiusY:2,force:1});
  const send=async(type,touchPoints)=>{await cdp.send('Input.dispatchTouchEvent',{type,touchPoints});await page.waitForTimeout(35);};
  const view=()=>page.locator('[data-testid="board-grid"]').evaluate(el=>{const m=new DOMMatrix(getComputedStyle(el).transform);return {x:m.m41,y:m.m42,scale:m.a};});
  const before=await view();
  await send('touchStart',[finger(1,center.x-30,center.y),finger(2,center.x+30,center.y)]);
  await send('touchMove',[finger(1,center.x-120,center.y),finger(2,center.x+120,center.y)]);
  const zoomed=await view();assert.ok(zoomed.scale>before.scale*2,'pinch must zoom');
  // Keep one finger down and continue panning immediately.
  await send('touchEnd',[finger(2,center.x+120,center.y)]);
  await send('touchMove',[finger(1,center.x-80,center.y+40)]);
  const afterPinch=await view();assert.ok(afterPinch.x>zoomed.x+20);assert.ok(afterPinch.y>zoomed.y+20);
  await send('touchEnd',[]);
  await send('touchStart',[finger(1,center.x,center.y)]);
  await send('touchMove',[finger(1,center.x-30,center.y-30)]);
  await send('touchMove',[finger(1,center.x-60,center.y-60)]);
  const panned=await view();assert.ok(panned.x<afterPinch.x-40,'pan must continue across cell boundaries');
  await send('touchEnd',[]);
  assert.equal(await page.getByText(heading,{exact:true}).count(),0,'drag must not open a cell');
  await page.waitForTimeout(350);
  await page.touchscreen.tap(center.x,center.y);await page.getByText(heading,{exact:true}).waitFor();
  assert.deepEqual(errors,[]);await page.screenshot({path:path.join(output,'mobile-board-form.png')});
  const result={origin,locale,direction:localeDirection(locale),boardDirection:'ltr',dataRoutes:'intercepted; no production writes',mobileViewport:'390x844',pinch:true,pinchToOneFingerPan:true,continuousPan:true,dragDoesNotSelect:true,tapSelects:true,pageErrors:errors,before,zoomed,afterPinch,panned};
  fs.writeFileSync(path.join(output,'mobile-board.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 }finally{if(browser)await browser.close();server?.kill();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
