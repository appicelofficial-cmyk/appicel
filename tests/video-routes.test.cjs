const {test}=require('node:test');const assert=require('node:assert/strict');
const makeLoader=require('./helpers/load-video-ts.cjs');
function setup({premium=true,owner=true,missing=false,jobState="queued"}={}){
 const calls=[],signed=[];let asset={id:'11111111-1111-4111-8111-111111111111',path:'opaque/video.mp4',expected_size:100,state:'uploading'};
 const bucket={createSignedUploadUrl:async(path,options)=>{signed.push({path,options});return{data:{token:'scoped-token'},error:null}},
  info:async()=>({data:{size:100,contentType:'video/mp4'}}),createSignedUrl:async()=>({data:{signedUrl:'https://test.invalid/signed'}})};
 const admin={storage:{from:name=>{assert.equal(name,'cell-videos');return bucket}},rpc:async(name,args)=>{calls.push({name,args});return{data:name==='inspect_video_conversion'?{...asset,state:jobState,failure_code:jobState==='failed'?'unsupported_video_codec':null}:name==='play_cell_video'?missing?null:{path:asset.path,expires_at:new Date(Date.now()+86400000).toISOString()}:name==='complete_video_upload'?true:asset,error:null}}};
 const load=makeLoader({'next/server':{NextResponse:{json:(body,options)=>({body,status:options?.status||200,headers:options?.headers})}},
  '../../../lib/checkout-owner':{checkoutOwner:()=>owner?'a'.repeat(64):null,sameOrigin:r=>r.headers.get('origin')==='http://localhost:3200'},
  '../../../lib/posting-rate-limit':{reservePostingAttempt:async()=>({ok:true,admin})},
  '../../../lib/maintenance':{maintenanceResponse:()=>null},'@supabase/supabase-js':{createClient:()=>admin},
  '../../../lib/video-metadata':{inspectStoredVideo:async()=>({duration:3})}});
 const request=body=>new Request('http://localhost:3200/api',{method:'POST',headers:{origin:'http://localhost:3200','content-type':'application/json'},body:JSON.stringify(body)});
 const issue={action:'issue',name:'a.mp4',type:'video/mp4',size:100,requestId:asset.id,planId:premium?'premium_1d':'normal_1d'};
 return{load,request,issue,calls,signed,asset};
}
test('upload URL requires owner, premium, one supported file and is bound to a server path without upsert',async()=>{
 const s=setup(),post=s.load('app/api/cell-video-upload/route.ts').POST;
 assert.equal((await post(s.request(s.issue))).status,200);
 assert.equal(s.signed[0].path,'opaque/video.mp4');assert.equal(s.signed[0].options.upsert,false);
 for(const body of [{...s.issue,planId:'normal_1d'},{...s.issue,type:'video/webm'},{...s.issue,size:20971521},{...s.issue,requestId:'../bad'}])assert.equal((await post(s.request(body))).status,400);
 const n=setup({owner:false});assert.equal((await n.load('app/api/cell-video-upload/route.ts').POST(n.request(n.issue))).status,409);
 const bad=new Request('http://localhost:3200/api',{method:'POST',headers:{origin:'https://evil.invalid'},body:'{}'});assert.equal((await post(bad)).status,403);
 assert.equal((await post(s.request({action:'complete',id:s.asset.id,planId:'premium_1d'}))).body.ready,true);
 assert.ok(s.calls.some(c=>c.name==='complete_video_upload'&&c.args.p_duration===3));
});
test('only a published paid active cell gets a short playback URL; none is returned for pending/missing',async()=>{
 const s=setup(),post=s.load('app/api/cell-video/route.ts').POST;
 const response=await post(s.request({cellId:s.asset.id}));assert.equal(response.status,200);assert.equal(response.headers['Cache-Control'],'no-store');
 const n=setup({missing:true});assert.equal((await n.load('app/api/cell-video/route.ts').POST(n.request({cellId:n.asset.id}))).status,404);
 assert.equal((await post(s.request({cellId:'bad'}))).status,400);
});

test('MP4-only API rejects conversion formats and actions before any upload or conversion RPC',async()=>{
 const s=setup(),post=s.load('app/api/cell-video-upload/route.ts').POST;
 for(const [name,type] of [['iphone.mov','video/quicktime'],['movie.avi','video/x-msvideo'],['movie.wmv','video/x-ms-wmv']])assert.equal((await post(s.request({...s.issue,name,type}))).status,400);
 for(const body of [{action:'status',id:s.asset.id,planId:'premium_1d'},{action:'complete',id:s.asset.id,planId:'premium_1d',conversion:true}])assert.equal((await post(s.request(body))).status,400);
 assert.equal(s.calls.length,0);assert.equal(s.signed.length,0);
});
