'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const loader=require('./helpers/load-video-ts.cjs');
const load=loader(),{LANGUAGES,translateUi,isLocale,localeDirection}=load('lib/i18n.ts'),{catalogRows}=load('lib/i18n-catalog.ts');
test('all eighteen languages have every interface entry and preserve numbers and interpolation values',()=>{
 assert.equal(LANGUAGES.length,18);assert.equal(new Set(catalogRows.map(r=>r[0])).size,catalogRows.length);
 for(const row of catalogRows){assert.equal(row.length,18,row[0]);for(const text of row)assert.ok(text.trim(),row[0]);}
 for(const {code} of LANGUAGES)assert.equal(localeDirection(code),['ar','fa'].includes(code)?'rtl':'ltr');
 const placeholders=s=>[...s.matchAll(/\{\w+\}/g)].map(m=>m[0]).sort();
 for(const row of catalogRows)for(const text of row)assert.deepEqual(placeholders(text),placeholders(row[0]),row[0]);
 for(const {code} of LANGUAGES){assert.ok(isLocale(code));assert.match(translateUi(code,'残り123/1024'),/123\/1024/);assert.match(translateUi(code,'画像（最大{count}枚）',{count:5}),/5/);assert.ok(!translateUi(code,'{count}枚目を選択',{count:2}).includes('{count}'));}
 assert.equal(isLocale('constructor'),false);assert.equal(translateUi('en','プレミアム7日'),'Premium · 7 days');assert.match(translateUi('en','2,500円'),/JPY\s*2,500/);assert.match(translateUi('de','2,500円'),/2\.500\s*JPY/);
 assert.equal(translateUi('ja','元の日本語'),'元の日本語');assert.equal(translateUi('en',false),'');
 assert.equal(translateUi('en','動画は20MB以下にしてください。').includes('H.264'),true);
 assert.equal(translateUi('en','hello@example.com'),'hello@example.com');
});
test('translation cache shares a conservative lifetime budget, rejects stale workers and is service-role only',async()=>{
 const {PGlite}=require('../node_modules/.cache/reservation-db-test/node_modules/@electric-sql/pglite');const db=new PGlite();
 try{
  await db.exec('create role anon;create role authenticated;create role service_role;create schema private;');
  await db.exec(fs.readFileSync('supabase/migrations/202612070001_content_translations.sql','utf8'));
  const claim=async(items,limit=12)=>(await db.query('select public.claim_content_translations($1,$2) r',[items,limit])).rows[0].r;
  const store=async(items)=>(await db.query('select public.store_content_translations($1) r',[items])).rows[0].r;
  const a='a'.repeat(64),b='b'.repeat(64),c='c'.repeat(64);
  const first=(await claim([{key:a,characters:10}]))[0];assert.equal(first.status,'claimed');
  assert.equal((await claim([{key:a,characters:10}]))[0].status,'busy');assert.equal((await claim([{key:b,characters:3}]))[0].status,'quota');
  await assert.rejects(store([{key:a,token:'11111111-1111-4111-8111-111111111111',text:'wrong worker'}]));
  assert.equal(await store([{key:a,token:first.token,text:'translation'}]),true);
  assert.equal((await claim([{key:a,characters:10}]))[0].text,'translation');
  const last=(await claim([{key:c,characters:2}]))[0];assert.equal(last.status,'claimed');
  await db.exec("update private.content_translations set lease_until=clock_timestamp()-interval '1 second' where key='"+c+"'");
  assert.equal((await claim([{key:c,characters:2}]))[0].status,'quota');
  await assert.rejects(store([{key:c,token:last.token,text:'late'}]));
  assert.equal(Number((await db.query('select characters from private.content_translation_budget')).rows[0].characters),12);
  await assert.rejects(claim([{key:b,characters:3}],1000001));await assert.rejects(claim(null));
  for(const role of ['anon','authenticated'])assert.equal((await db.query("select has_function_privilege($1,'public.claim_content_translations(jsonb,bigint)','execute') ok",[role])).rows[0].ok,false);
  assert.equal((await db.query("select has_function_privilege('service_role','public.claim_content_translations(jsonb,bigint)','execute') ok")).rows[0].ok,true);
  await db.exec('set role anon');await assert.rejects(db.query('select * from private.content_translations'));await db.exec('reset role');
 }finally{await db.close();}
});
function harness({expired=false,commentsOff=false,cached=false,quota=false,disabled=false}={}){
 const cell='11111111-1111-4111-8111-111111111111',comment='22222222-2222-4222-8222-222222222222';
 const calls=[],provider=[],env=disabled?{}:{TRANSLATION_ENABLED:'1',DEEPL_AUTH_KEY:'unit-only:fx',TRANSLATION_CHARACTER_BUDGET:'100',NEXT_PUBLIC_SUPABASE_URL:'https://db.invalid',SUPABASE_SERVICE_ROLE_KEY:'test-only'};
 const admin={from:table=>({select:fields=>({in:async()=>{calls.push({table,fields});return {data:table==='cells'?[{id:cell,title:'公開タイトル',description:'公開本文',expires_at:new Date(Date.now()+(expired?-60000:60000)).toISOString(),comments_enabled:!commentsOff}]:[{id:comment,cell_id:cell,body:'公開コメント'}],error:null};}})}),
  rpc:async(name,args)=>{calls.push({name,args});return {error:null,data:name==='claim_content_translations'?args.p_items.map(r=>({...r,token:'job',status:quota?'quota':cached?'cached':'claimed',text:'CACHED'})):true};}};
 const load=loader({'@supabase/supabase-js':{createClient:()=>admin}}, {process:{env},fetch:async(url,init)=>{provider.push({url,init});return {ok:true,json:async()=>({translations:JSON.parse(init.body).text.map((_,i)=>({text:'TRANSLATED '+i}))})};}});
 return {api:load('lib/content-translation.ts'),calls,provider,cell,comment,load};
}
test('content translation sends only current published text to the fixed provider and deduplicates texts',async()=>{
 const h=harness();const results=await h.api.translatePublicContent([{kind:'cell',id:h.cell,field:'title'},{kind:'cell',id:h.cell,field:'title'},{kind:'comment',id:h.comment,field:'body'}],'en');
 assert.equal(h.provider.length,1);assert.equal(h.provider[0].url,'https://api-free.deepl.com/v2/translate');
 const payload=JSON.parse(h.provider[0].init.body);assert.deepEqual(payload.text,['公開タイトル','公開コメント']);assert.equal(payload.target_lang,'EN-US');
 assert.equal(results[0].text,results[1].text);assert.equal(results[0].source,'公開タイトル');
 assert.equal(h.calls.find(c=>c.name==='claim_content_translations').args.p_limit,100);
 assert.ok(h.calls.filter(c=>c.fields).every(c=>!c.fields.includes('author')&&!c.fields.includes('password')));
 for(const {code,target} of LANGUAGES){
  const h=harness();await h.api.translatePublicContent([{kind:'cell',id:h.cell,field:'title'}],code);
  assert.equal(JSON.parse(h.provider[0].init.body).target_lang,target);
 }
});
test('expired posts, comments disabled by their author, absent credentials and quota never call the provider',async()=>{
 for(const options of [{expired:true},{commentsOff:true},{disabled:true}]){
  const h=harness(options);await assert.rejects(h.api.translatePublicContent([{kind:'comment',id:h.comment,field:'body'}],'de'));assert.equal(h.provider.length,0);
 }
 for(const options of [{cached:true},{quota:true}]){const h=harness(options);const r=await h.api.translatePublicContent([{kind:'cell',id:h.cell,field:'title'}],'fr');assert.equal(h.provider.length,0);assert.equal(r[0].status,options.cached?'translated':'unavailable');}
 const h=harness();for(const item of [{kind:'cell',id:h.cell,field:'password'},{kind:'comment',id:h.comment,field:'author'},{kind:'cell',id:'https://evil.invalid',field:'title'}])assert.equal(h.api.validTranslationItem(item),false);
});
test('browser batches translations, never submits draft text, and reuses only matching source/language results',async()=>{
 const sent=[];const load=loader({}, {queueMicrotask,fetch:async(_url,init)=>{const body=JSON.parse(init.body);sent.push(body);return {ok:true,json:async()=>({results:body.items.map(()=>({source:'published',text:body.locale==='en'?'English':'Français',status:'translated'}))})};}});
 const {requestPublicTranslation:request}=load('lib/public-translation-client.ts');
 const item={kind:'cell',id:'11111111-1111-4111-8111-111111111111',field:'title'};
 assert.deepEqual(await Promise.all([request(item,'published','en'),request(item,'published','en')]),['English','English']);assert.equal(sent.length,1);
 assert.equal(await request(item,'published','en'),'English');assert.equal(sent.length,1);
 assert.equal(await request(item,'published','fr'),'Français');assert.equal(sent.length,2);
 assert.equal(JSON.stringify(sent).includes('published'),false);
 await assert.rejects(request(item,'edited source','en'));
});

test('public translation route rejects cross-origin and invalid requests before opening a DB or provider connection',async()=>{
 const env={TRANSLATION_ENABLED:'1',DEEPL_AUTH_KEY:'unit-only:fx',TRANSLATION_CHARACTER_BUDGET:'100'};
 let clients=0;const load=loader({'next/server':{NextResponse:Response},'@supabase/supabase-js':{createClient:()=>{clients++;throw Error('Unexpected DB connection');}}},{process:{env}});
 const api=load('app/api/translate-content/route.ts');
 const request=(body,origin='https://app.invalid')=>new Request('https://app.invalid/api/translate-content',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await api.POST(request({locale:'en',items:[]},'https://other.invalid'))).status,403);
 assert.equal((await api.POST(request({locale:'xx',items:[]}))).status,400);
 assert.equal((await api.POST(request({locale:'en',items:[{kind:'cell',id:'bad',field:'password'}]}))).status,400);
 assert.equal((await api.POST(request({locale:'en',items:[],draft:'x'.repeat(13000)}))).status,413);
 env.TRANSLATION_ENABLED='0';assert.equal((await api.POST(request({locale:'en',items:[]}))).status,503);
 assert.deepEqual(await(await api.GET()).json(),{available:false});assert.equal(clients,0);
});
