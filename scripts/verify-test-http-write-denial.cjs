'use strict';
// Explicit appicel-test only. No dotenv, browser, Stripe, authentication creation or cleanup.
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const guard=require('./sandbox-support/sandbox-guard.cjs');
function classify(status,body,storage=false){
  const message=typeof body?.message==='string'?body.message:'';
  if(status>=200&&status<300)return 'UNEXPECTED_SUCCESS_STOP';
  if(!storage&&[401,403].includes(status)&&body?.code==='42501'&&
    /permission denied|row.level security/i.test(message))return 'PERMISSION_DENIED';
  if(storage&&[400,401,403].includes(status)&&String(body?.statusCode)==='403'&&
    /row.level security|permission denied/i.test(message))return 'PERMISSION_DENIED';
  return 'NOT_PROVEN_STOP';
}
async function run(settings,fetcher=fetch,emit=()=>{},authToken){
  guard.validateSettings(settings,false);
  if(guard.REF!=='axvkqoehexqjfwapnfwt'||guard.URL!=='https://axvkqoehexqjfwapnfwt.supabase.co')throw Error('target');
  const anon=settings.NEXT_PUBLIC_SUPABASE_ANON_KEY,service=settings.SUPABASE_SERVICE_ROLE_KEY;
  const runId=randomUUID(),tag=`http-denial-${runId}`,id=randomUUID();
  const ipHash=createHash('sha256').update(tag).digest('hex');
  const object=`verification/${tag}/pixel.png`;
  const report={project:guard.REF,runId,checks:[],authenticated:'NOT_TESTED_NO_REAL_TOKEN',
    rls_auto_enable:'NOT_INVOKED; return type and event-trigger linkage need catalog evidence',
    syntheticIdentifiers:{cellId:id,viewerId:tag,ipHash,storageBucket:'cell-images',storageObject:object},
    externalChanges:'none observed'};
  const save=()=>emit(structuredClone(report));save();
  async function request(route,token,method='GET',body,extra={}){
    if(!route.startsWith('/rest/v1/')&&!route.startsWith('/storage/v1/')&&!route.startsWith('/auth/v1/'))throw Error('route');
    const res=await fetcher(new URL(route,guard.URL),{method,redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{apikey:anon,Authorization:`Bearer ${token}`,...extra},body});
    let data;try{data=await res.json()}catch{data=null}return {status:res.status,data};
  }
  function preflight(label,result,valid){
    const ok=result.status===200&&valid(result.data);report.checks.push({label,httpStatus:result.status,result:ok?'READ_PREFLIGHT_OK':'PREFLIGHT_FAILED_STOP'});save();
    if(!ok)throw Error('preflight');return result.data;
  }
  // Read only coordinates, not post contents/orders. Exclude expired rows too, so no reuse cleanup.
  const cells=preflight('service_read_coordinates_only',await request('/rest/v1/cells?select=x,y&limit=1025',service),Array.isArray);
  if(cells.length>1024)throw Error('board');
  const availability=preflight('service_read_availability_only',await request('/rest/v1/rpc/board_availability',service,'POST','{}',{'Content-Type':'application/json'}),
    x=>x&&Array.isArray(x.cells)&&Array.isArray(x.holds));
  const used=new Set([...cells,...availability.cells,...availability.holds].map(c=>`${c.x},${c.y}`));
  let coordinate;for(let y=31;y>=0&&!coordinate;y--)for(let x=31;x>=0;x--)if(!used.has(`${x},${y}`)){coordinate={x,y};break}
  if(!coordinate)throw Error('no-empty-coordinate');report.syntheticIdentifiers.coordinate=coordinate;save();
  const bucket=preflight('service_read_existing_bucket_metadata',await request('/storage/v1/bucket/cell-images',service),x=>x?.id==='cell-images');
  if(bucket.allowed_mime_types?.length&&!bucket.allowed_mime_types.includes('image/png')&&!bucket.allowed_mime_types.includes('image/*'))throw Error('png-not-allowed');
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII=','base64');
  if(bucket.file_size_limit&&Number(bucket.file_size_limit)<png.length)throw Error('size-not-allowed');
  const payload={...coordinate,title:tag,author:'HTTP permission test',description:tag,
    viewer_id:tag,plan_id:'normal_free_1d',price_yen:0,rental_days:1,is_premium:false,
    has_delete_password:false,comments_enabled:true,images:[],links:[]};
  const roles=[['anon',anon]];
  if(authToken){
    const claims=JSON.parse(Buffer.from(authToken.split('.')[1],'base64url').toString('utf8'));
    if(claims.role!=='authenticated'||claims.iss!==guard.URL+'/auth/v1'||claims.exp<=Date.now()/1000||!claims.sub)throw Error('auth-token');
    preflight('authenticated_real_user_token',await request('/auth/v1/user',authToken),x=>x?.id===claims.sub);
    roles.push(['authenticated',authToken]);report.authenticated='REAL_TOKEN_VERIFIED';
  }
  for(const [role,token] of roles){
    preflight(role+'_public_read_cells',await request('/rest/v1/cells?select=id&limit=0',token),Array.isArray);
    for(const spec of [
      ['rest_cells_insert','/rest/v1/cells',JSON.stringify({...payload,images:undefined,links:undefined,id,expires_at:new Date(Date.now()+86400000).toISOString()}),false],
      ['rpc_save_free_cell','/rest/v1/rpc/save_free_cell',JSON.stringify({p_payload:payload,p_ip_hash:ipHash,p_password_hash:null,p_salt:null}),false],
      ['rpc_consume_posting_attempt','/rest/v1/rpc/consume_posting_attempt',JSON.stringify({p_scope:'create-cell',p_ip_hash:ipHash}),false],
      ['storage_upload','/storage/v1/object/cell-images/'+object,png,true]
    ]){
      const [label,route,body,storage]=spec;
      // Persist the unique candidate BEFORE sending; network failure can have an unknown outcome.
      report.pendingAttempt={role,label};save();
      const r=await request(route,token,'POST',body,storage?{'Content-Type':'image/png','x-upsert':'false'}:{'Content-Type':'application/json',Prefer:'return=minimal'});
      const result=classify(r.status,r.data,storage);
      report.checks.push({role,label,httpStatus:r.status,result});delete report.pendingAttempt;
      if(result!=='PERMISSION_DENIED'){
        report.externalChanges=result==='UNEXPECTED_SUCCESS_STOP'?'possible synthetic write; stopped without cleanup':'not established; stopped';
        if(label==='rpc_save_free_cell'&&typeof r.data?.cell_id==='string'&&/^[0-9a-f-]{36}$/.test(r.data.cell_id))report.syntheticIdentifiers.rpcCreatedCellId=r.data.cell_id;
        save();return report;
      }save();
    }
  }
  report.completed=true;save();return report;
}
async function main(){
  const output=path.resolve(__dirname,'../review-artifacts/test-http-write-denial-results.json');
  let report;
  try{
    const settingsPath=path.resolve(__dirname,'../.local-stripe-sandbox/settings.json');
    if(fs.lstatSync(settingsPath).isSymbolicLink())throw Error('linked-settings');
    const settings=JSON.parse(fs.readFileSync(settingsPath,'utf8').replace(/^\uFEFF/,''));
    fs.mkdirSync(path.dirname(output),{recursive:true});
    report=await run(settings,fetch,x=>{report=x;fs.writeFileSync(output,JSON.stringify(x,null,2)+'\n')},process.env.APPICEL_TEST_AUTH_ACCESS_TOKEN);
    console.log(JSON.stringify(report));if(!report.completed)process.exitCode=1;
  }catch{
    // Never emit raw errors, response bodies, configuration or credentials.
    if(report){report.stopped=true;report.failure='SAFE_STOP; pending attempt, if present, has unknown outcome';fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n')}
    console.log(JSON.stringify({result:'SAFE_STOP',reportSaved:!!report}));process.exitCode=1;
  }
}
module.exports={classify,run};if(require.main===module)main();
