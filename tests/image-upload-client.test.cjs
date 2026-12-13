const {test}=require('node:test'),assert=require('node:assert/strict');
const load=require('./helpers/load-video-ts.cjs');
function setup({sizes=[1000000],width=4000,height=3000,decodeFail=false,contextFail=false}={}){
 const calls={revoked:[],draws:[],qualities:[],fetches:[]};let index=0;
 class MockImage{set src(value){if(decodeFail)this.onerror();else{this.naturalWidth=width;this.naturalHeight=height;this.onload();}}}
 const canvas={width:0,height:0,getContext:()=>contextFail?null:{drawImage:(...a)=>calls.draws.push(a.slice(1))},toBlob:(resolve,type,quality)=>{calls.qualities.push(quality);const size=sizes[Math.min(index++,sizes.length-1)];resolve(size===null?null:new Blob([new Uint8Array(size)],{type}));}};
 const lib=load({}, {Blob,File,FormData,Image:MockImage,document:{createElement:()=>canvas},URL:{createObjectURL:()=> 'blob:fixture',revokeObjectURL:url=>calls.revoked.push(url)},fetch:async(url,options)=>{calls.fetches.push({url,options});return Response.json({url:'https://fixture.invalid/clean.jpg'});}})('lib/image-upload-client.ts');
 return {lib,calls,canvas};
}
const large=()=>new Blob([new Uint8Array(6000000)],{type:'image/jpeg'});
test('small images preserve bytes, while large images are resized and bounded before upload',async()=>{
 const a=setup(),small=new Blob(['small'],{type:'image/png'});assert.equal(await a.lib.prepareImageUpload(small),small);assert.equal(a.calls.draws.length,0);
 const h=setup({sizes:[4000000,3600000,3400000]});const result=await h.lib.prepareImageUpload(large());assert.equal(result.size,3400000);assert.equal(result.type,'image/jpeg');assert.deepEqual(h.calls.qualities,[0.92,0.82,0.72]);assert.deepEqual(h.calls.draws[0],[0,0,3072,2304]);assert.deepEqual(h.calls.revoked,['blob:fixture']);assert.equal(h.canvas.width,0);
});
test('PNG transparency uses WebP, resizing retries stay bounded and decoding resources are released on errors',async()=>{
 const h=setup({sizes:[4000000,4000000,4000000,3000000]});const result=await h.lib.prepareImageUpload(new Blob([new Uint8Array(6000000)],{type:'image/png'}));assert.equal(result.type,'image/webp');assert.equal(h.calls.draws.length,2);
 for(const options of [{sizes:[null]},{sizes:[4000000]},{width:8000,height:8000},{decodeFail:true},{contextFail:true}]){const h=setup(options);await assert.rejects(h.lib.prepareImageUpload(large()));assert.deepEqual(h.calls.revoked,['blob:fixture']);assert.equal(h.canvas.width,0);assert.equal(h.calls.fetches.length,0);}
});
test('empty, oversize and unsupported large inputs never reach the upload endpoint',async()=>{
 const h=setup();for(const file of [new Blob([]),new Blob([new Uint8Array(8*1024*1024+1)],{type:'image/jpeg'}),new Blob([new Uint8Array(6000000)],{type:'image/heic'})])await assert.rejects(h.lib.uploadCellImage(file,'photo'));
 assert.equal(h.calls.fetches.length,0);
});
test('multipart upload contains only the bounded prepared image and validates the returned URL',async()=>{
 const h=setup({sizes:[3000000]});assert.equal(await h.lib.uploadCellImage(large(),'original.jpg'),'https://fixture.invalid/clean.jpg');assert.equal(h.calls.fetches.length,1);const f=h.calls.fetches[0].options.body.get('file');assert.equal(f.size,3000000);assert.equal(f.type,'image/jpeg');assert.equal(f.name,'prepared.jpg');
});
test('hosting text/HTML errors and malformed JSON produce actionable messages without leaking bodies',async()=>{
 const {lib}=setup();await assert.rejects(lib.readPostingResponse(new Response('Request Entity Too Large',{status:413}),'fallback'),/送信データが大きすぎます/);
 for(const response of [new Response('<html>private gateway</html>',{status:502}),new Response('Request Entity Too Large',{status:400}),Response.json(null),Response.json([]),Response.json('text'),Response.json({error:{private:'details'}}),Response.json({url:123})])await assert.rejects(lib.readPostingResponse(response,'friendly fallback'),e=>e.message==='friendly fallback');
 const valid=await lib.readPostingResponse(Response.json({code:'editing_conflict',error:'busy'},{status:409}),'fallback');assert.equal(valid.code,'editing_conflict');
});
test('new image upload messages have translations in all eighteen languages',()=>{
 const {LANGUAGES,translateUi}=load()('lib/i18n.ts');for(const source of ['画像を送信できるサイズに調整できませんでした。小さい画像で再度お試しください。','送信データが大きすぎます。画像を小さくして再度お試しください。'])for(const {code} of LANGUAGES)assert.ok(translateUi(code,source)&& (code==='ja'||translateUi(code,source)!==source));
});
