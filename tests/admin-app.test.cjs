'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const load=require('./helpers/load-video-ts.cjs');
const row=()=>({id:'11111111-1111-4111-8111-111111111111',x:2,y:3,title:'確認対象',description:'本文',image_url:null,created_at:'2026-12-10T00:00:00',expires_at:'2027-01-01T00:00:00',delete_password:'never-browser',owner_token:'never-browser'});
const secret='test-server-secret-only';
test('signed previews exclude private fields, bind the cell and expire; tampering fails',()=>{
 const lib=load()('lib/admin-cell-preview.ts'),cell=lib.publicCell(row()),now=Date.now(),token=lib.cellPreviewToken(cell,secret,now);
 assert.doesNotMatch(JSON.stringify(cell),/never-browser|owner_token|delete_password/);assert.equal(lib.verifiedCellPreview(token,cell.id,secret,now+1).title,cell.title);
 for(const args of [[token,'another-cell',secret,now],[token,cell.id,'wrong',now],[token,cell.id,secret,now+600000],[token+'x',cell.id,secret,now],['bad',cell.id,secret,now]])assert.equal(lib.verifiedCellPreview(...args),null);
 assert.equal(lib.validCellId('9'.repeat(129)),false);
});
function fixture(){
 const state={authenticated:true,rows:[row()],db:0,attempts:0,filters:[],deletions:0,fail:false,allowed:true};
 const admin={rpc:async()=>{state.attempts++;return {data:{allowed:state.allowed,retry_after:state.allowed?0:900},error:null};},from:()=>{
  state.db++;let operation='read',filters=[];const q={
   select:columns=>{if(operation==='delete'){state.filters=filters;const match=state.rows.filter(r=>filters.every(([k,v])=>r[k]===v));if(!state.fail){state.rows=state.rows.filter(r=>!match.includes(r));state.deletions+=match.length;}return Promise.resolve({data:match.map(r=>({id:r.id})),error:state.fail?{message:'private-error'}:null});}state.columns=columns;return q;},
   order:()=>q,limit:async()=>({data:state.rows,error:state.fail?{}:null}),eq:(k,v)=>{filters.push([k,v]);return q;},is:(k,v)=>{filters.push([k,v]);return q;},maybeSingle:async()=>({data:state.rows.find(r=>filters.every(([k,v])=>r[k]===v))||null,error:null}),delete:()=>{operation='delete';return q;}
  };return q;
 }};
 const env={NODE_ENV:'production',VERCEL:'1',NEXT_PUBLIC_SUPABASE_URL:'https://test.invalid',SUPABASE_SERVICE_ROLE_KEY:secret,ADMIN_DELETE_KEY:'separate-delete-password'};
 const loader=load({'../../../../lib/support-auth':{authorizedSupportSession:async()=>state.authenticated,supportAdmin:()=>admin,SUPPORT_HEADERS:{'Cache-Control':'no-store, private'}},'../../../lib/support-auth':{authorizedSupportSession:async()=>state.authenticated},'@supabase/supabase-js':{createClient:()=>admin},'../../../lib/maintenance':{maintenanceResponse:()=>null}},{Request,Headers,process:{env}});
 const route=loader('app/api/support/cells/route.ts').POST;
 const call=(data,origin='https://admin.invalid')=>route(new Request('https://admin.invalid/api/support/cells',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','x-vercel-forwarded-for':'203.0.113.1'},body:JSON.stringify(data)}));
 return {state,call};
}
test('management authentication and origin are required before DB access; list/preview never expose private columns',async()=>{
 const {state,call}=fixture();state.authenticated=false;assert.equal((await call({action:'list'})).status,401);state.authenticated=true;assert.equal((await call({action:'list'},'https://attacker.invalid')).status,403);assert.equal(state.db,0);
 let r=await call({action:'list'});assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);const data=await r.json();assert.equal(data.cells.length,1);assert.doesNotMatch(JSON.stringify(data),/never-browser|description|owner_token/);assert.doesNotMatch(state.columns,/password|token|\*/);
 r=await call({action:'preview',cellId:state.rows[0].id});const p=await r.json();assert.equal(p.cell.description,'本文');assert.doesNotMatch(JSON.stringify(p),/never-browser|owner_token|delete_password/);assert.ok(p.previewToken);assert.equal(state.attempts,0);
});
test('deletion needs its separate password and exact signed snapshot; edited or missing cells cannot be deleted',async()=>{
 const {state,call}=fixture(),id=state.rows[0].id,p=await (await call({action:'preview',cellId:id})).json();const request={action:'delete',cellId:id,previewToken:p.previewToken,adminKey:'wrong'};
 assert.equal((await call(request)).status,401);assert.equal(state.deletions,0);request.adminKey='separate-delete-password';state.rows[0].title='編集中の新しい内容';assert.equal((await call(request)).status,409);assert.equal(state.deletions,0);assert.ok(state.filters.some(([k,v])=>k==='title'&&v==='確認対象'));assert.ok(state.filters.some(([k,v])=>k==='image_url'&&v===null));
 const fresh=await (await call({action:'preview',cellId:id})).json();request.previewToken=fresh.previewToken;assert.equal((await call(request)).status,200);assert.equal(state.deletions,1);assert.equal((await call(request)).status,409);assert.equal(state.deletions,1);
});
test('invalid previews and rate limits fail closed and do not delete',async()=>{
 const {state,call}=fixture();const request={action:'delete',cellId:state.rows[0].id,previewToken:'invalid',adminKey:'separate-delete-password'};
 assert.equal((await call(request)).status,409);assert.equal(state.deletions,0);state.allowed=false;const r=await call(request);assert.equal(r.status,429);assert.equal(r.headers.get('retry-after'),'900');assert.equal(state.deletions,0);
 assert.equal((await call({action:'create-refund'})).status,400);
});
test('manifest scopes the installed app to administration and does not affect the public board',async()=>{
 const manifest=await load()('app/admin/manifest.webmanifest/route.ts').GET().json();assert.equal(manifest.start_url,'/admin');assert.equal(manifest.scope,'/admin');assert.equal(manifest.display,'standalone');assert.equal(manifest.icons.length,2);
 const fs=require('node:fs'),response=load()('app/admin/sw.js/route.ts').GET(),sw=await response.text();assert.equal(response.headers.get('service-worker-allowed'),'/admin');assert.doesNotMatch(sw,/caches\.|localStorage|indexedDB/);assert.match(sw,/fetch\(event.request\)/);assert.doesNotMatch(fs.readFileSync('app/page.tsx','utf8'),/adminDeleteCell|管理者削除/);
});
