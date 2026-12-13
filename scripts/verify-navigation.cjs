'use strict';
// Real local browser. Posts, views, storage and writes are intercepted fixtures.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict');
const {LANGUAGES,translateUi}=require('../tests/helpers/load-video-ts.cjs')()('lib/i18n.ts');
async function main(){
 const {chromium}=require(path.resolve(process.argv[2])),output=path.resolve('review-artifacts/navigation');fs.mkdirSync(output,{recursive:true});
 const origin='http://127.0.0.1:3253';
 const server=cp.spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3253'],{windowsHide:true,stdio:'ignore',env:{...process.env,NEXT_PUBLIC_SUPABASE_URL:'https://build.invalid',NEXT_PUBLIC_SUPABASE_ANON_KEY:'build-only',NEXT_TELEMETRY_DISABLED:'1'}});
 let browser;
 try{
  for(let i=0;i<60;i++){if(server.exitCode!==null)throw Error('Local server exited');try{if((await fetch(origin)).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const expiry=new Date(Date.now()+86400000).toISOString(),base=Date.now();
  const cells=[{id:'11111111-1111-4111-8111-111111111111',x:0,y:0,title:'OLDER',created_at:new Date(base-180000).toISOString()},
   {id:'22222222-2222-4222-8222-222222222222',x:4,y:0,title:'NEWER',created_at:new Date(base-120000).toISOString()},
   {id:'33333333-3333-4333-8333-333333333333',x:30,y:31,title:'NEWEST VIEWED',created_at:new Date(base-60000).toISOString()},
   {id:'44444444-4444-4444-8444-444444444444',x:8,y:0,title:'NO VIEWS',created_at:new Date(base).toISOString()}].map(c=>({...c,expires_at:expiry,image_url:origin+'/fixture.png',rental_days:1,is_premium:false}));
  const views=[...Array.from({length:1000},()=>({cell_id:cells[0].id,cells:cells[0]})),...Array.from({length:2},()=>({cell_id:cells[1].id,cells:cells[1]})),...Array.from({length:2},()=>({cell_id:cells[2].id,cells:cells[2]}))];
  const image=await require('sharp')({create:{width:80,height:80,channels:3,background:'#175754'}}).png().toBuffer();
  const slots=Array.from({length:1024},(_,i)=>({x:i%32,y:Math.floor(i/32),slot_id:'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0')}));
  async function create(width){
   const context=await browser.newContext({viewport:{width,height:844},isMobile:width<768,hasTouch:width<768});const page=await context.newPage(),errors=[],pages=[];page.on('pageerror',e=>errors.push(e.message));
   const json=(r,data)=>r.fulfill({contentType:'application/json',body:JSON.stringify(data)});
   await page.route('**/*',r=>{const u=new URL(r.request().url());
    if(u.hostname==='build.invalid'||u.hostname.endsWith('.supabase.co')){
     if(u.pathname==='/rest/v1/cells')return json(r,cells);
     if(u.pathname==='/rest/v1/cell_views'){const start=Number(u.searchParams.get('offset')||0);pages.push(start);return json(r,views.slice(start,start+1000));}
     return json(r,[]);
    }
    if(u.origin!==origin)return r.abort();
    if(u.pathname==='/fixture.png')return r.fulfill({contentType:'image/png',body:image});
    if(u.pathname==='/api/board-availability')return json(r,{server_now:new Date().toISOString(),cells,holds:[],editors:[],slots});
    if(u.pathname==='/api/translate-content')return json(r,{available:false});
    if(u.pathname.startsWith('/api/'))return json(r,u.pathname==='/api/edit-cell'?{status:'editing',expires_at:expiry}:{status:'none'});
    return r.continue();
   });
   await page.goto(origin);await page.locator('[data-testid="board-viewport"][aria-busy="false"]').waitFor();return {context,page,errors,pages};
  }
  const reports=[];
  for(const width of [320,390,430,1440]){
   const h=await create(width),{page}=h;try{
    for(const {code} of LANGUAGES){
     const t=s=>translateUi(code,s);await page.locator('header select').selectOption(code);await page.locator('html[lang="'+code+'"]').waitFor();
     const logo=await page.locator('header h1').boundingBox(),menu=await page.getByRole('button',{name:t('メニュー'),exact:true}).boundingBox(),language=await page.locator('header select').boundingBox();
     assert.ok(Math.abs(logo.x+logo.width/2-width/2)<1,code+' centered logo');assert.ok(menu.x+menu.width<logo.x);assert.ok(language.x>logo.x+logo.width);assert.ok(language.width<=76);assert.ok(menu.width>=43.9&&language.height>=43.9,JSON.stringify({code,menu,language}));
     assert.equal(await page.locator('[data-testid="board-ranking"]').count(),0);
    }
    await page.locator('header select').selectOption('ja');await page.getByRole('button',{name:'メニュー',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'メニュー',exact:true});await dialog.waitFor();assert.equal(await dialog.locator('a').count(),5);
    await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await page.getByRole('button',{name:'メニュー',exact:true}).evaluate(e=>{if(document.activeElement!==e)throw Error('Focus was not restored');});
    await page.getByRole('button',{name:'メニュー',exact:true}).click();await page.screenshot({path:path.join(output,'menu-'+width+'.png')});
    await dialog.getByRole('link',{name:'使い方',exact:true}).click();await page.getByRole('heading',{name:'使い方',exact:true}).waitFor();
    assert.match(await page.locator('article').innerText(),/直近24時間/);
    for(const route of ['terms','privacy','legal','contact']){await page.goto(origin+'/'+route);assert.equal(await page.locator('article [data-unfilled-business-field]').count()>0||route==='contact',true);assert.match(await page.locator('article').innerText(),/確認用の案/);assert.doesNotMatch(await page.locator('article').innerText(),/【|要確認|山田|example\.com/);if(width===390&&route==='legal')await page.screenshot({path:path.join(output,'legal-390.png')});}
    await page.goto(origin);
    if(width<768){
     await page.getByRole('button',{name:'片手モード（4列）',exact:true}).click();await page.locator('main[data-view-mode="one-hand"]').waitFor();
     const first=()=>page.locator('[data-cell]').evaluateAll(els=>els.slice(0,5).map(e=>e.dataset.cell));
     assert.deepEqual((await first()).slice(0,4),['8,0','30,31','4,0','0,0']);
     await page.getByRole('button',{name:'PV順',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[data-cell]')?.getAttribute('data-cell')==='0,0');
     assert.deepEqual((await first()).slice(0,4),['0,0','30,31','4,0','8,0']);assert.ok(h.pages.includes(1000),'views beyond first page loaded');
     assert.equal(await page.locator('[data-cell="0,0"] [data-testid="cell-pv"]').innerText(),'1000 PV');assert.equal(await page.locator('[data-cell="8,0"] [data-testid="cell-pv"]').innerText(),'0 PV');
     await page.screenshot({path:path.join(output,'pv-'+width+'.png')});
     await page.locator('[data-cell="4,0"]').click();await page.getByRole('heading',{name:'NEWER',exact:true}).waitFor();await page.locator('[data-testid="cell-detail"]').getByRole('button',{name:'×',exact:true}).click();
     await page.reload();await page.locator('main[data-view-mode="one-hand"][data-browse-sort="pv"]').waitFor();await page.waitForFunction(()=>document.querySelector('[data-cell]')?.getAttribute('data-cell')==='0,0');
     await page.getByRole('button',{name:'新着順',exact:true}).click();assert.deepEqual((await first()).slice(0,4),['8,0','30,31','4,0','0,0']);assert.equal(await page.locator('[data-testid="cell-pv"]').count(),0);
     await page.evaluate(()=>scrollTo({top:500,behavior:'instant'}));await page.getByRole('button',{name:'PV順',exact:true}).scrollIntoViewIfNeeded();await page.getByRole('button',{name:'PV順',exact:true}).click();await page.waitForFunction(()=>scrollY===0);
     await page.locator('header select').selectOption('fa');await page.locator('html[dir="rtl"]').waitFor();assert.deepEqual((await first()).slice(0,4),['0,0','30,31','4,0','8,0']);
     assert.equal(await page.locator('[data-testid="board-grid"]').evaluate(e=>getComputedStyle(e).direction),'ltr');
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    }
    assert.deepEqual(h.errors,[]);reports.push({width,centeredLogoAll18:true,smallRightLanguage:true,leftMenu:true,menuEscapeAndFocus:true,allFivePages:true,identityBlank:true,rankingRemoved:true,pvSort:width<768,paginatedViews:width<768,pageErrors:h.errors});
   }finally{await h.context.close();}
  }
  fs.writeFileSync(path.join(output,'evidence.json'),JSON.stringify({mode:'local-browser-fixtures',productionWrites:0,reports},null,2));console.log(JSON.stringify({reports}));
 }finally{if(browser)await browser.close();if(server.exitCode===null){if(process.platform==='win32')cp.spawnSync('taskkill.exe',['/PID',String(server.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});else server.kill();}}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
