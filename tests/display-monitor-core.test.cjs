const {test}=require('node:test'),assert=require('node:assert/strict');
const core=require('../scripts/display-monitor-core.cjs');
const config={origin:'https://www.appicel.com',db:'https://vrtykwkzihmrqfgucewr.supabase.co',key:'sb_publishable_unit_only',token:'A'.repeat(43)};
test('monitor queue is authenticated encryption and cannot be read with an anon key, wrong token or altered bytes',()=>{
 const state={origin:config.origin,project:config.db,pending:[{samples:[{target:'cell:private-id',status:'failed'}]}]},bytes=core.seal(state,config.token,config.db);
 assert.equal(bytes.includes(Buffer.from('private-id')),false);assert.deepEqual(core.unseal(bytes,config.token,config.db),state);assert.throws(()=>core.unseal(bytes,config.key,config.db));
 const bad=Buffer.from(bytes);bad[bad.length-1]^=1;assert.throws(()=>core.unseal(bad,config.token,config.db));
});
test('media checks do not send DB credentials, block arbitrary hosts, and cancel oversized responses after a small prefix',async()=>{
 let calls=0,cancelled=false;
 const response=()=>new Response(new ReadableStream({start(c){c.enqueue(Buffer.concat([Buffer.from([255,216,255]),Buffer.alloc(2000)]));},cancel(){cancelled=true;}}),{status:200,headers:{'Content-Type':'image/jpeg'}});
 const fetcher=async(url,options)=>{calls++;assert.equal(options.headers.Authorization,undefined);assert.equal(options.headers.Range,'bytes=0-511');return response();};
 assert.equal((await core.probeMedia(config.db+'/storage/v1/object/public/cell-images/a.jpg','image',config,fetcher)).status,'ok');assert.equal(cancelled,true);
 assert.equal((await core.probeMedia('http://169.254.169.254/credentials','image',config,fetcher)).status,'unknown');assert.equal(calls,1);
 const html=async()=>new Response('not an image',{headers:{'Content-Type':'text/html'}});assert.equal((await core.probeMedia(config.origin+'/broken.jpg','image',config,html)).status,'failed');
});
test('worker credentials are restricted to an anon key plus a monitor token; RPC calls cannot query customer tables',async()=>{
 const c=core.config({DISPLAY_MONITOR_ORIGIN:config.origin,MONITOR_SUPABASE_URL:config.db,MONITOR_SUPABASE_ANON_KEY:config.key,MONITOR_WRITE_TOKEN:config.token});assert.equal(c.key,config.key);
 assert.throws(()=>core.config({MONITOR_SUPABASE_URL:config.db,MONITOR_SUPABASE_ANON_KEY:'sb_secret_not-allowed',MONITOR_WRITE_TOKEN:config.token}));
 let requested=false;const rpc=core.rpcClient(c,async(url,options)=>{requested=true;const body=JSON.parse(options.body);assert.equal(body.p_token,config.token);assert.ok(url.endsWith('/rpc/support_monitor_manifest'));return new Response('{"posts":[]}');});
 await assert.rejects(rpc('support_order_details'));assert.equal(requested,false);assert.deepEqual(await rpc('support_monitor_manifest'),{posts:[]});
});
