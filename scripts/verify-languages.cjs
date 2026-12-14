'use strict';
// Real browser, local build; public posts and every external service are fixtures.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict');
const {LANGUAGES,translateUi}=require('../tests/helpers/load-video-ts.cjs')()('lib/i18n.ts');
async function main(){
 const {chromium}=require(path.resolve(process.argv[2])),output=path.resolve('review-artifacts/languages18');fs.mkdirSync(output,{recursive:true});
 const origin='http://127.0.0.1:3252';
 const server=cp.spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3252'],{windowsHide:true,stdio:'ignore',env:{...process.env,NEXT_PUBLIC_SUPABASE_URL:'https://build.invalid',NEXT_PUBLIC_SUPABASE_ANON_KEY:'build-only',NEXT_TELEMETRY_DISABLED:'1'}});
 let browser;
 try{
  for(let i=0;i<60;i++){if(server.exitCode!==null)throw Error('Local server exited');try{if((await fetch(origin)).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const expiry=new Date(Date.now()+86400000).toISOString(),id='11111111-1111-4111-8111-111111111111',commentId='22222222-2222-4222-8222-222222222222';
  const cell={id,x:0,y:0,title:'公開タイトル',description:'公開されている本文',author:'名無し',expires_at:expiry,is_premium:true,has_video:true,rental_days:1,comments_enabled:true,image_url:origin+'/fixture.png'};
  const comment={id:commentId,cell_id:id,body:'公開されているコメント',author:'名無し'};
  const image=await require('sharp')({create:{width:100,height:100,channels:3,background:'#185c60'}}).png().toBuffer();
  const slots=Array.from({length:1024},(_,i)=>({x:i%32,y:Math.floor(i/32),slot_id:'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0')}));
  async function create({available=true,fail=false,delayEnglish=false,savedLocale='ja',paymentCancel=false}={}){
   const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
   if(savedLocale!=='ja')await context.addInitScript(code=>localStorage.setItem('appicel_language',code),savedLocale);
   const page=await context.newPage(),errors=[],requests=[],dialogs=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{if(paymentCancel){dialogs.push(d.message());await d.dismiss();}});
   const json=(r,data,status=200)=>r.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
   await page.route('**/*',async r=>{
    const u=new URL(r.request().url());
    if(u.hostname==='build.invalid'||u.hostname.endsWith('.supabase.co'))return json(r,u.pathname==='/rest/v1/cells'?[cell]:u.pathname==='/rest/v1/comments'?[comment]:u.pathname==='/rest/v1/cell_views'?[{cell_id:id,cells:cell}]:[]);
    if(u.origin!==origin)return r.abort();
    if(u.pathname==='/fixture.png'||u.pathname==='/api/cell-video-thumbnail')return r.fulfill({contentType:'image/png',body:image});
    if(u.pathname==='/api/board-availability')return json(r,{server_now:new Date().toISOString(),cells:[{x:0,y:0,expires_at:expiry}],holds:[],editors:[],slots});
    if(u.pathname==='/api/translate-content'){
     if(r.request().method()==='GET')return json(r,{available});
     const body=r.request().postDataJSON();requests.push(body);
     if(fail)return json(r,{error:'translation_unavailable'},503);
     if(delayEnglish&&body.locale==='en')await new Promise(resolve=>setTimeout(resolve,600));
     return json(r,{results:body.items.map(i=>({source:i.kind==='comment'?comment.body:cell[i.field],text:body.locale+': '+i.field,status:'translated'}))});
    }
    if(u.pathname.startsWith('/api/'))return json(r,u.pathname==='/api/edit-cell'?{status:'editing',expires_at:expiry}:{status:'none'});
    return r.continue();
   });
   await page.goto(origin+(paymentCancel?'/?payment=cancel':''));await page.locator('[data-testid="board-viewport"][aria-busy="false"]').waitFor();
   await page.getByRole('button',{name:translateUi(savedLocale,'片手モード（4列）'),exact:true}).click();
   await page.locator('main[data-view-mode="one-hand"]').waitFor();return {context,page,errors,requests,dialogs};
  }
  const h=await create(),reports=[];
  try{
   for(const {code} of LANGUAGES){
    const t=s=>translateUi(code,s);
    await h.page.locator('header select').selectOption(code);await h.page.locator('html[lang="'+code+'"]').waitFor();
    const rtl=['ar','fa'].includes(code);
    await h.page.waitForFunction(dir=>document.documentElement.dir===dir,rtl?'rtl':'ltr');
    assert.equal(await h.page.locator('[data-testid="board-grid"]').evaluate(e=>getComputedStyle(e).direction),'ltr');
    const bounds=await h.page.locator('[data-cell]').evaluateAll(els=>els.slice(0,4).map(e=>({x:e.getBoundingClientRect().x,y:e.getBoundingClientRect().y})));
    for(let i=1;i<4;i++){assert.ok(bounds[i].x>bounds[i-1].x);assert.equal(bounds[i].y,bounds[0].y);}
    assert.ok(await h.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal page overflow in '+code);
    await h.page.getByRole('button',{name:t('通常の盤面に戻る'),exact:true}).waitFor();
    await h.page.locator('[data-cell="0,0"]').click();const detail=h.page.locator('[data-testid="cell-detail"]');await detail.waitFor();
    await detail.getByRole('heading',{name:code+': title',exact:true}).waitFor();
    assert.equal(await detail.getByRole('button',{name:t('動画を再生'),exact:true}).count(),1);
    await detail.locator('p.whitespace-pre-wrap').scrollIntoViewIfNeeded();await detail.getByText(code+': description',{exact:true}).waitFor();
    await detail.locator('div.text-sm.whitespace-pre-wrap').scrollIntoViewIfNeeded();await detail.getByText(code+': body',{exact:true}).waitFor();
    const before=h.requests.length;
    await detail.getByRole('button',{name:t('原文を表示'),exact:true}).click();await detail.getByRole('heading',{name:cell.title,exact:true}).waitFor();
    await detail.getByRole('button',{name:t('翻訳を表示'),exact:true}).click();await detail.getByRole('heading',{name:code+': title',exact:true}).waitFor();assert.equal(h.requests.length,before);
    if(!['ja','zh-Hans','zh-Hant','ko'].includes(code)){
     const text=await h.page.evaluate(()=>{const walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let result='',node;while(node=walk.nextNode())if(!node.parentElement?.closest('option,[translate="no"],script,style'))result+=' '+node.textContent;return result;});
     assert.doesNotMatch(text,/[ぁ-んァ-ン一-龯]/,'untranslated interface text in '+code);
    }
    assert.equal(await detail.locator('[data-testid="video-initial-controls"]').getAttribute('dir'),'ltr');
    if(['en','zh-Hant','ar','fa'].includes(code))await h.page.screenshot({path:path.join(output,'detail-'+code+'.png')});
    await detail.getByRole('button',{name:'×',exact:true}).click();
    await h.page.locator('[data-cell="1,0"]').click();await h.page.getByRole('heading',{name:t('新規投稿'),exact:true}).waitFor();
    await h.page.locator('select').filter({has:h.page.locator('option[value="premium_1d"]')}).selectOption('premium_1d');
    await h.page.getByText(t('動画（任意）'),{exact:true}).waitFor();
    await h.page.getByPlaceholder(t('タイトル（60文字まで・必須）')).fill('');
    assert.equal(await h.page.getByPlaceholder(t('タイトル（60文字まで・必須）')).evaluate(e=>getComputedStyle(e).direction),rtl?'rtl':'ltr');
    assert.equal(await h.page.getByPlaceholder(t('リンクURL')).getAttribute('dir'),'ltr');
    const dialog=h.page.waitForEvent('dialog'),click=h.page.getByRole('button',{name:t('決済へ進む'),exact:true}).click();const d=await dialog;assert.equal(d.message(),t('タイトルを入力してください'));await d.dismiss();await click;
    if(['en','ar','fa'].includes(code))await h.page.screenshot({path:path.join(output,'form-'+code+'.png')});
    await h.page.getByRole('button',{name:'×',exact:true}).click();
    reports.push({locale:code,direction:rtl?'rtl':'ltr',boardDirection:'ltr',interface:true,publicTitle:true,publicBody:true,comments:true,videoControls:true,localizedAlert:true,originalToggle:true});
   }
   await h.page.locator('[data-cell="1,0"]').click();
   const lastLocale=LANGUAGES.at(-1).code;
   await h.page.getByPlaceholder(translateUi(lastLocale,'タイトル（60文字まで・必須）')).fill('保持する下書き');
   await h.page.getByPlaceholder(translateUi(lastLocale,'本文（{count}文字まで）',{count:1000})).fill('送信しない下書き本文');
   await h.page.getByRole('combobox',{name:translateUi(lastLocale,'言語'),exact:true}).last().selectOption('de');
   assert.equal(await h.page.getByPlaceholder(translateUi('de','タイトル（60文字まで・必須）')).inputValue(),'保持する下書き');
   assert.equal(JSON.stringify(h.requests).includes('下書き'),false);
   await h.page.getByRole('button',{name:'×',exact:true}).click();await h.page.reload();await h.page.locator('html[lang="de"]').waitFor();
   assert.equal(await h.page.locator('main').getAttribute('data-view-mode'),'one-hand');assert.deepEqual(h.errors,[]);
  }finally{await h.context.close();}
  const fallback=await create({available:false});try{
   await fallback.page.locator('header select').selectOption('en');await fallback.page.getByText(translateUi('en','投稿の自動翻訳は準備中です。原文を表示しています。'),{exact:true}).first().waitFor();
   await fallback.page.locator('[data-cell="0,0"]').click();await fallback.page.getByRole('heading',{name:cell.title,exact:true}).waitFor();assert.equal(fallback.requests.length,0);assert.deepEqual(fallback.errors,[]);
  }finally{await fallback.context.close();}
  const late=await create({delayEnglish:true});try{
   await late.page.locator('[data-cell="0,0"]').click();const detail=late.page.locator('[data-testid="cell-detail"]');
   await late.page.locator('header select').selectOption('en');await late.page.locator('header select').selectOption('fr');
   await detail.getByRole('heading',{name:'fr: title',exact:true}).waitFor();await late.page.waitForTimeout(700);await detail.getByRole('heading',{name:'fr: title',exact:true}).waitFor();
   assert.deepEqual(late.errors,[]);
  }finally{await late.context.close();}
  const failed=await create({fail:true});try{
   await failed.page.locator('header select').selectOption('en');await failed.page.locator('[data-cell="0,0"]').click();
   await failed.page.getByRole('heading',{name:cell.title,exact:true}).waitFor();await failed.page.getByText(translateUi('en','翻訳できませんでした。原文を表示しています。'),{exact:true}).first().waitFor();assert.deepEqual(failed.errors,[]);
  }finally{await failed.context.close();}
  const cancelled=await create({savedLocale:'en',paymentCancel:true});try{assert.deepEqual(cancelled.dialogs,[translateUi('en','決済がキャンセルされました。投稿はまだ完了していません。')]);assert.deepEqual(cancelled.errors,[]);}finally{await cancelled.context.close();}
  const result={mode:'local-browser-with-mocked-translation-and-posts',liveProviderTested:false,productionWrites:0,reports,draftPreserved:true,noDraftTransmission:true,persistedLanguage:true,persistedCheckoutNoticeLanguage:true,missingProviderFallback:true,providerFailureFallback:true,staleLanguageResponseIgnored:true};
  fs.writeFileSync(path.join(output,'evidence.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 }finally{if(browser)await browser.close();if(server.exitCode===null){if(process.platform==='win32')cp.spawnSync('taskkill.exe',['/PID',String(server.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});else server.kill();}}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
