'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const PIXEL=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6vncAAAAASUVORK5CYII=','base64');
function config(env){
 const origin=env.DISPLAY_MONITOR_ORIGIN||'https://www.appicel.com',db=env.MONITOR_SUPABASE_URL,key=env.MONITOR_SUPABASE_ANON_KEY,token=env.MONITOR_WRITE_TOKEN;
 const site=new URL(origin),url=new URL(db||'https://invalid');
 const local=env.DISPLAY_MONITOR_LOCAL_TEST==='1'&&['localhost','127.0.0.1'].includes(site.hostname)&&site.protocol==='http:';
 if(!local&&!['https://www.appicel.com','https://appicel.vercel.app'].includes(origin))throw Error('CONFIG');
 if(url.protocol!=='https:'||!['vrtykwkzihmrqfgucewr.supabase.co','axvkqoehexqjfwapnfwt.supabase.co'].includes(url.hostname)||url.pathname!=='/'||!key||!token||!/^[A-Za-z0-9_-]{43,128}$/.test(token))throw Error('CONFIG');
 if(url.hostname.startsWith('axvk')&&!local&&env.DISPLAY_MONITOR_TEST_PROJECT!=='1')throw Error('CONFIG');
 if(local&&!url.hostname.startsWith('axvk'))throw Error('CONFIG');
 if(key.startsWith('eyJ')){const claims=JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString());if(claims.role!=='anon'||claims.ref!==url.hostname.split('.')[0])throw Error('CONFIG');}
 if(!key.startsWith('eyJ')&&!key.startsWith('sb_publishable_'))throw Error('CONFIG');
 return {origin,db:url.origin,key,token,local,spool:path.resolve(env.DISPLAY_MONITOR_STATE||'.display-monitor-state/state.enc'),chrome:env.DISPLAY_MONITOR_CHROME||(process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':'/usr/bin/google-chrome')};
}
function seal(value,secret,project){const text=Buffer.from(JSON.stringify(value));if(text.length>64*1024*1024)throw Error('SPOOL_LIMIT');const nonce=crypto.randomBytes(12),key=crypto.createHash('sha256').update('display-monitor-state-v1\0'+project+'\0'+secret).digest(),cipher=crypto.createCipheriv('aes-256-gcm',key,nonce);const bytes=Buffer.concat([cipher.update(zlib.gzipSync(text)),cipher.final()]);return Buffer.concat([Buffer.from('APM1'),nonce,cipher.getAuthTag(),bytes]);}
function unseal(bytes,secret,project){if(bytes.subarray(0,4).toString()!=='APM1')throw Error('SPOOL_INVALID');const key=crypto.createHash('sha256').update('display-monitor-state-v1\0'+project+'\0'+secret).digest(),dec=crypto.createDecipheriv('aes-256-gcm',key,bytes.subarray(4,16));dec.setAuthTag(bytes.subarray(16,32));const text=zlib.gunzipSync(Buffer.concat([dec.update(bytes.subarray(32)),dec.final()]),{maxOutputLength:64*1024*1024});return JSON.parse(text);}
function loadState(c){if(!fs.existsSync(c.spool))return {origin:c.origin,project:c.db,manifest:{posts:[]},pending:[]};const state=unseal(fs.readFileSync(c.spool),c.token,c.db);if(state.origin!==c.origin||state.project!==c.db||!Array.isArray(state.pending))throw Error('SPOOL_INVALID');return state;}
function saveState(c,state){fs.mkdirSync(path.dirname(c.spool),{recursive:true});fs.writeFileSync(c.spool+'.tmp',seal(state,c.token,c.db),{mode:0o600});fs.renameSync(c.spool+'.tmp',c.spool);}
async function readPrefix(response,limit=512){const reader=response.body?.getReader();if(!reader)return Buffer.alloc(0);const chunks=[];let count=0;try{while(count<limit){const {done,value}=await reader.read();if(done)break;const part=Buffer.from(value).subarray(0,limit-count);chunks.push(part);count+=part.length;}}finally{await reader.cancel().catch(()=>{});}return Buffer.concat(chunks);}
function allowed(url,c){try{const u=new URL(url);return !u.username&&!u.password&&((u.origin===c.origin)||(u.origin===c.db&&u.pathname.startsWith('/storage/v1/')));}catch{return false;}}
async function boundedFetch(url,options,c,fetcher=fetch){
 for(let i=0;i<5;i++){if(!allowed(url,c))throw Error('UNSUPPORTED_URL');const r=await fetcher(url,{...options,redirect:'manual',signal:AbortSignal.timeout(8000)});if([301,302,303,307,308].includes(r.status)){const location=r.headers.get('location');await r.body?.cancel().catch(()=>{});if(!location||!['GET','HEAD'].includes(options.method||'GET'))throw Error('REDIRECT');url=new URL(location,url).href;continue;}return r;}throw Error('REDIRECT');
}
async function probeMedia(url,kind,c,fetcher=fetch){
 try{const r=await boundedFetch(url,{method:'GET',headers:{Range:'bytes=0-511'}},c,fetcher);if(![200,206].includes(r.status)){await r.body?.cancel().catch(()=>{});return {status:'failed',reason:kind==='video'?'video_http':'image_http',http_status:r.status};}
  const type=(r.headers.get('content-type')||'').toLowerCase(),bytes=await readPrefix(r),image=bytes.length>=8&&(bytes[0]===255&&bytes[1]===216||bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.subarray(0,3).toString()==='GIF'||bytes.subarray(0,4).toString()==='RIFF'||bytes.subarray(4,8).toString()==='ftyp');
  const valid=kind==='video'?type.includes('video/mp4')&&bytes.subarray(4,8).toString()==='ftyp':type.startsWith('image/')&&image;
  return {status:valid?'ok':'failed',reason:valid?'healthy':kind==='video'?'video_http':'image_type',http_status:r.status};
 }catch(e){return {status:e.message==='UNSUPPORTED_URL'?'unknown':'failed',reason:e.message==='UNSUPPORTED_URL'?'observer_error':'timeout'};}
}
function rpcClient(c,fetcher=fetch){return async(name,args={})=>{if(!['support_monitor_manifest','support_record_observations'].includes(name))throw Error('RPC_DENIED');const r=await fetcher(c.db+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:c.key,Authorization:'Bearer '+c.key,'Content-Type':'application/json'},body:JSON.stringify({...args,p_token:c.token}),signal:AbortSignal.timeout(15000),redirect:'error'});if(!r.ok){await r.body?.cancel().catch(()=>{});throw Error('DATABASE');}const bytes=await readPrefix(r,2*1024*1024);return JSON.parse(bytes.toString());};}
async function inspectSite(c,manifest,{chromium,fetcher=fetch}={}){
 let browser;const begin=Date.now(),deadline=begin+180000,posts=(manifest.posts||[]).filter(p=>typeof p.id==='string'&&/^[A-Za-z0-9-]{1,128}$/.test(p.id)&&Date.parse(p.expires_at)>begin);
 let site={status:'unknown',reason:'observer_error'},refs=new Map();
 try{
  const pageResponse=await boundedFetch(c.origin,{method:'GET'},c,fetcher);
  if(!pageResponse.ok){site={status:'failed',reason:'site_http',http_status:pageResponse.status};await pageResponse.body?.cancel().catch(()=>{});}else{
   await pageResponse.body?.cancel().catch(()=>{});
   const board=await boundedFetch(c.origin+'/api/board-availability',{method:'GET'},c,fetcher);
   if(!board.ok){site={status:'failed',reason:'board_api',http_status:board.status};await board.body?.cancel().catch(()=>{});}else{
    const snapshot=JSON.parse((await readPrefix(board,1024*1024)).toString());
    if(!Array.isArray(snapshot.slots)||snapshot.slots.length!==1024||new Set(snapshot.slots.map(s=>s.slot_id)).size!==1024)site={status:'failed',reason:'board_api'};
    else{
     try{browser=await chromium.launch({executablePath:c.chrome,headless:true});}catch{site={status:'unknown',reason:'observer_error'};}
     if(browser){const context=await browser.newContext({viewport:{width:1280,height:900}}),page=await context.newPage();let errors=0;page.on('pageerror',()=>errors++);
      await page.route('**/*',async r=>{const u=new URL(r.request().url());if(r.request().resourceType()==='image')return r.fulfill({contentType:'image/png',body:PIXEL});if(!['GET','HEAD','OPTIONS'].includes(r.request().method())||![new URL(c.origin).origin,new URL(c.db).origin].includes(u.origin))return r.abort();return r.fallback();});
      try{
       const loaded=page.waitForResponse(r=>new URL(r.url()).pathname==='/rest/v1/cells'&&r.status()===200,{timeout:25000}).catch(()=>null);
       await page.goto(c.origin,{waitUntil:'domcontentloaded',timeout:25000});const response=await loaded;if(!response)throw Error('POSTS');await response.finished();
       await page.locator('[data-testid="board-viewport"][aria-busy="false"]').waitFor({timeout:15000});await page.waitForTimeout(300);
       const nodes=await page.locator('[data-cell]').evaluateAll(els=>els.map(e=>({id:e.getAttribute('data-cell-id'),coordinate:e.getAttribute('data-cell'),src:e.querySelector('img')?.getAttribute('src')})));
       const compatible=await page.locator('main[data-monitor-version="1"]').count();
       site=!compatible?{status:'unknown',reason:'observer_error'}:nodes.length===1024&&!errors?{status:'ok',reason:'healthy'}:{status:'failed',reason:'site_dom'};
       refs=new Map(nodes.filter(n=>n.id).map(n=>[String(n.id),n]));
      }catch{site={status:'failed',reason:'site_dom'};}
     }
    }
   }
  }
 }catch{site={status:'failed',reason:'site_http'};}finally{if(browser)await browser.close();}
 const results=posts.map(p=>({target:'cell:'+p.id,status:'unknown',reason:'observer_error'}));
 if(site.status==='ok'){
  let cursor=0;
  await Promise.all(Array.from({length:12},async()=>{for(;;){const i=cursor++;if(i>=posts.length)return;const p=posts[i];
   if(Date.now()>deadline){results[i]={target:'cell:'+p.id,status:'unknown',reason:'probe_budget'};continue;}
   const ref=refs.get(String(p.id));let state;
   if(!ref||ref.coordinate!==p.x+','+p.y)state={status:'failed',reason:'cell_missing'};
   else if(!p.image_url||!ref.src||ref.src!==p.image_url)state={status:'failed',reason:'image_type'};
   else state=await probeMedia(p.image_url,'image',c,fetcher);
   if(state.status==='ok')for(const url of (Array.isArray(p.image_urls)?p.image_urls:[]).slice(0,12)){if(url===p.image_url)continue;state=await probeMedia(url,'image',c,fetcher);if(state.status!=='ok')break;}
   if(state.status==='ok'&&p.has_video){
    state=await probeMedia(c.origin+'/api/cell-video-thumbnail?cellId='+encodeURIComponent(p.id),'image',c,fetcher);
    if(state.status==='failed')state.reason='video_thumbnail';
    if(state.status==='ok')try{const r=await boundedFetch(c.origin+'/api/cell-video',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({cellId:p.id})},c,fetcher);
     if(!r.ok){state={status:'failed',reason:'video_api',http_status:r.status};await r.body?.cancel().catch(()=>{});}else{const data=JSON.parse((await readPrefix(r,16384)).toString());state=await probeMedia(data.url,'video',c,fetcher);}
    }catch{state={status:'failed',reason:'video_api'};}
   }
   results[i]={target:'cell:'+p.id,...state};
  }}));
 }
 const at=new Date().toISOString();return [{target:'site',...site},...results].map(s=>({...s,id:crypto.randomUUID(),observed_at:at,elapsed_ms:Math.min(600000,Date.now()-begin)}));
}
async function runOnce(c,{chromium,fetcher=fetch}={}){
 const state=loadState(c),rpc=rpcClient(c,fetcher);let manifestAvailable=true;
 try{const manifest=await rpc('support_monitor_manifest');if(!manifest||!Array.isArray(manifest.posts))throw Error();state.manifest=manifest;}catch{manifestAvailable=false;}
 const samples=await inspectSite(c,state.manifest,{chromium,fetcher});
 if((!manifestAvailable||state.manifest.truncated)&&samples[0].status==='ok'){samples[0].status='unknown';samples[0].reason='manifest_unavailable';}
 state.pending.push({origin:c.origin,samples});saveState(c,state);
 let flushed=0;while(state.pending.length){const batch=state.pending[0];try{await rpc('support_record_observations',{p_origin:batch.origin,p_samples:batch.samples});state.pending.shift();flushed++;saveState(c,state);}catch{break;}}
 return {samples:samples.length,failed:samples.filter(s=>s.status==='failed').length,unknown:samples.filter(s=>s.status==='unknown').length,manifestAvailable,pendingBatches:state.pending.length,flushed};
}
module.exports={config,seal,unseal,loadState,saveState,readPrefix,allowed,probeMedia,rpcClient,inspectSite,runOnce};
