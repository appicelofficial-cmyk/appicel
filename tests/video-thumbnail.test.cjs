const {test}=require('node:test');const assert=require('node:assert/strict'),sharp=require('sharp');
const loader=require('./helpers/load-video-ts.cjs');
const id='11111111-1111-4111-8111-111111111111',path=id+'/video.mp4';
function setup({published=true,owned=true,duplicate=false,missing=false}={}){
 const calls=[];
 const bucket={info:async p=>{calls.push(['info',p]);return missing?{error:{}}:{data:{contentType:'image/jpeg'}}},
  createSignedUrl:async(p,ttl)=>{calls.push(['sign',p,ttl]);return{data:{signedUrl:'https://storage.invalid/'+p}}},
  upload:async(p,bytes,options)=>{calls.push(['upload',p,bytes.length,options]);return{error:duplicate?{}:null}}};
 const admin={rpc:async(name)=>({data:name==='mark_video_thumbnail'?true:name==='play_cell_video'?published?{path,expires_at:new Date(Date.now()+86400000).toISOString()}:null:owned?{path}:null,error:null}),storage:{from:()=>bucket}};
 const load=loader({'next/server':require('next/server'),'@supabase/supabase-js':{createClient:()=>admin},
  '../../../lib/checkout-owner':{checkoutOwner:()=> 'a'.repeat(64),sameOrigin:()=>true},
  '../../../lib/maintenance':{maintenanceResponse:()=>null},'../../../lib/posting-rate-limit':{reservePostingAttempt:async()=>({ok:true,admin})}},{File,FormData,Request});
 return{route:load('app/api/cell-video-thumbnail/route.ts'),calls};
}
test('thumbnail access uses paid-active gate and signs only the image, never the video',async()=>{
 const s=setup(),r=await s.route.GET(new Request('http://localhost/api?cellId='+id));
 assert.equal(r.status,307);assert.ok(r.headers.get('location').endsWith('/thumbnail.jpg'));
 assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(s.calls.filter(c=>c[0]==='sign').length,1);
 assert.equal(s.calls.find(c=>c[0]==='sign')[1],id+'/thumbnail.jpg');
 const denied=setup({published:false});assert.equal((await denied.route.GET(new Request('http://localhost/api?cellId='+id))).status,404);assert.equal(denied.calls.length,0);
 const old=setup({missing:true});assert.equal((await old.route.GET(new Request('http://localhost/api?cellId='+id))).status,404);assert.equal(old.calls.filter(c=>c[0]==='sign').length,0);
});
test('thumbnail writes validate real JPEG, bind to owned unreserved asset, and never overwrite on retry',async()=>{
 const jpeg=await sharp({create:{width:640,height:360,channels:3,background:'#336699'}}).jpeg().toBuffer();
 const request=(bytes=jpeg,type='image/jpeg')=>{const f=new FormData();f.set('id',id);f.set('file',new File([bytes],'thumbnail.jpg',{type}));return new Request('http://localhost/api',{method:'POST',body:f})};
 const s=setup({duplicate:true});assert.equal((await s.route.POST(request())).status,200);
 const write=s.calls.find(c=>c[0]==='upload');assert.equal(write[1],id+'/thumbnail.jpg');assert.equal(write[3].upsert,false);assert.ok(write[2]<256*1024);
 assert.equal((await s.route.POST(request(Buffer.from('not JPEG')))).status,400);
 assert.equal((await s.route.POST(request(jpeg,'image/png'))).status,400);
 assert.equal((await s.route.POST(request(Buffer.alloc(256*1024+1)))).status,400);
 const denied=setup({owned:false});assert.equal((await denied.route.POST(request())).status,409);assert.equal(denied.calls.length,0);
});
