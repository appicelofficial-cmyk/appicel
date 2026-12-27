const {test}=require('node:test'),assert=require('node:assert/strict');
const makeLoader=require('./helpers/load-video-ts.cjs');
const id='11111111-1111-4111-8111-111111111111';
function setup({mode='orders',published=true,expiresIn=3600}={}){
 const env={APPICEL_MAINTENANCE_MODE:mode,NEXT_PUBLIC_SUPABASE_URL:'https://example.invalid',SUPABASE_SERVICE_ROLE_KEY:'offline',VERCEL:'1'};
 const state={clients:0,calls:[],signed:[],translations:0};
 const bucket={info:async()=>({data:{contentType:'image/jpeg'},error:null}),createSignedUrl:async(path,ttl)=>{state.signed.push({path,ttl});return{data:{signedUrl:'https://storage.invalid/'+path},error:null}}};
 const admin={storage:{from:()=>bucket},rpc:async(name,args)=>{state.calls.push({name,args});return{data:name==='record_cell_view'?true:published?{path:id+'/video.mp4',expires_at:new Date(Date.now()+expiresIn*1000).toISOString()}:null,error:null}}};
 const load=makeLoader({'../../../lib/admission-store':{admissionPaused:async()=>false},'./admission-store':{admissionPaused:async()=>false},'next/server':require('next/server'),'@supabase/supabase-js':{createClient:()=>{state.clients++;return admin}},
  '../../../lib/checkout-owner':{sameOrigin:r=>r.headers.get('origin')===new URL(r.url).origin,checkoutOwner:()=>null},
  '../../../lib/content-translation':{translationConfigured:()=>true,validTranslationItem:x=>x.kind==='cell'&&x.field==='title',translatePublicContent:async()=>{state.translations++;return[{source:'title',text:'translated',status:'translated'}]}}},
 {process:{env},Request,File,FormData});
 const request=(route,body)=>new Request('https://appicel.invalid/api/'+route,{method:'POST',headers:{'content-type':'application/json',origin:'https://appicel.invalid','x-vercel-forwarded-for':'127.0.0.1'},body:JSON.stringify(body)});
 return {load,env,state,request};
}

test('normal/unset and orders admit viewing; all and unknown modes block before dependencies',async()=>{
 const s=setup(),gate=s.load('lib/maintenance.ts');
 for(const mode of ['normal',undefined,'orders']){if(mode===undefined)delete s.env.APPICEL_MAINTENANCE_MODE;else s.env.APPICEL_MAINTENANCE_MODE=mode;assert.equal(await gate.maintenanceResponse('view'),null);assert.equal(await gate.maintenanceResponse('orders'),null);assert.equal((await gate.maintenanceResponse('public'))?.status,mode==='orders'?503:undefined);}
 for(const mode of ['all','typo']){s.env.APPICEL_MAINTENANCE_MODE=mode;for(const kind of ['public','view','orders'])assert.equal((await gate.maintenanceResponse(kind)).status,503);}
});

test('orders: active published video and its image thumbnail remain accessible with bounded signed URLs',async()=>{
 const s=setup({expiresIn:20});const video=await s.load('app/api/cell-video/route.ts').POST(s.request('cell-video',{cellId:id}));assert.equal(video.status,200);assert.equal(video.headers.get('cache-control'),'no-store');assert((await video.json()).url.endsWith('/video.mp4'));
 const thumb=await s.load('app/api/cell-video-thumbnail/route.ts').GET(new Request('https://appicel.invalid/api/cell-video-thumbnail?cellId='+id));assert.equal(thumb.status,307);assert(thumb.headers.get('location').endsWith('/thumbnail.jpg'));assert.equal(thumb.headers.get('cache-control'),'no-store');
 assert.equal(s.state.signed.length,2);for(const sign of s.state.signed)assert(sign.ttl>=1&&sign.ttl<=20);assert(s.state.calls.every(c=>c.name==='play_cell_video'));
 const capped=setup();await capped.load('app/api/cell-video/route.ts').POST(capped.request('cell-video',{cellId:id}));assert.equal(capped.state.signed[0].ttl,60);
});

test('orders: unavailable, unpaid, removed or expired media gets no signed URL; uploads still reject first',async()=>{
 for(const options of [{published:false},{expiresIn:-1}]){const s=setup(options);assert.equal((await s.load('app/api/cell-video/route.ts').POST(s.request('cell-video',{cellId:id}))).status,404);assert.equal((await s.load('app/api/cell-video-thumbnail/route.ts').GET(new Request('https://appicel.invalid/api/cell-video-thumbnail?cellId='+id))).status,404);assert.equal(s.state.signed.length,0);}
 const s=setup(),unreadable=new Proxy({}, {get(){throw Error('New request read before maintenance gate')}});
 for(const file of ['app/api/cell-video-thumbnail/route.ts','app/api/cell-video-upload/route.ts','app/api/upload-cell-image/route.ts']){const response=await s.load(file).POST(unreadable);assert.equal(response.status,503);assert.equal((await response.json()).code,'maintenance');}
 assert.equal(s.state.clients,0);assert.equal(s.state.signed.length,0);
});

test('orders: existing public content translation and deduplicated view recording continue',async()=>{
 const s=setup(),translation=s.load('app/api/translate-content/route.ts');assert.equal((await translation.GET()).status,200);
 const response=await translation.POST(s.request('translate-content',{locale:'en',items:[{id,kind:'cell',field:'title'}]}));assert.equal(response.status,200);assert.equal(s.state.translations,1);
 const wrongOrigin=new Request('https://appicel.invalid/api/translate-content',{method:'POST',headers:{origin:'https://other.invalid'},body:'{}'});assert.equal((await translation.POST(wrongOrigin)).status,403);assert.equal(s.state.translations,1);
 const view=await s.load('app/api/record-view/route.ts').POST(s.request('record-view',{cellId:id,viewerId:id}));assert.equal(view.status,200);assert.equal((await view.json()).recorded,true);assert.equal(s.state.calls.filter(c=>c.name==='record_cell_view').length,1);
});

test('all/invalid modes keep media, translation and view recording closed before any body or dependency',async()=>{
 for(const mode of ['all','invalid']){const s=setup({mode});for(const [file,method]of [['cell-video','POST'],['cell-video-thumbnail','GET'],['cell-video-thumbnail','POST'],['translate-content','GET'],['translate-content','POST'],['record-view','POST']]){const response=await s.load('app/api/'+file+'/route.ts')[method](new Proxy({}, {get(){throw Error('Request touched before gate')}}));assert.equal(response.status,503);assert.equal(response.headers.get('retry-after'),'60');}assert.equal(s.state.clients,0);assert.equal(s.state.signed.length,0);assert.equal(s.state.translations,0);}
});
