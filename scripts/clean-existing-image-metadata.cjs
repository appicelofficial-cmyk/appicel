'use strict';
// Fixed production, existing objects only. Prepare a private verified recovery
// copy before any Storage update. Never prints EXIF values or image contents.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),cp=require('node:child_process'),assert=require('node:assert/strict'),sharp=require('sharp');
const REF='vrtykwkzihmrqfgucewr',BUCKET='cell-images',URL='https://'+REF+'.supabase.co';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
async function sanitize(input){
 const before=await sharp(input,{limitInputPixels:40000000}).metadata();
 assert.ok(['jpeg','png','webp'].includes(before.format));assert.equal(before.pages||1,1);
 let pipeline=sharp(input,{limitInputPixels:40000000}).rotate();
 if(before.format==='jpeg')pipeline=pipeline.jpeg({quality:95,chromaSubsampling:'4:4:4'});
 else if(before.format==='png')pipeline=pipeline.png({compressionLevel:9});
 else pipeline=pipeline.webp({lossless:true});
 const buffer=await pipeline.toBuffer();assert.ok(buffer.length>0&&buffer.length<=8*1024*1024);
 const after=await sharp(buffer).metadata();assert.equal(after.format,before.format);
 for(const key of ['exif','xmp','iptc','orientation'])assert.equal(after[key],undefined);
 const swapped=[5,6,7,8].includes(before.orientation);assert.equal(after.width,swapped?before.height:before.width);assert.equal(after.height,swapped?before.width:before.height);
 // Compare decoded, normalized pixels, sampling across every row. JPEG is
 // re-encoded at high quality; reject a visibly different output for review.
 const raw=async b=>sharp(b,{limitInputPixels:40000000}).rotate().toColourspace('srgb').ensureAlpha().raw().toBuffer();
 const a=await raw(input),b=await raw(buffer);assert.equal(a.length,b.length);let error=0,n=0;
 for(let i=0;i<a.length;i+=16)for(let c=0;c<4;c++){const d=a[i+c]-b[i+c];error+=d*d;n++;}
 const psnr=error===0?Infinity:10*Math.log10(255*255/(error/n));assert.ok(psnr>=38,'Pixel comparison requires review');
 return {buffer,width:after.width,height:after.height,format:after.format,pixelPsnr:Number.isFinite(psnr)?Number(psnr.toFixed(2)):'lossless',orientationCorrected:swapped||Boolean(before.orientation&&before.orientation!==1)};
}
function root(){const r=path.resolve(process.env.LOCALAPPDATA,'Appicel','ImageMetadataBackups');assert.ok(!/[\\/]OneDrive(?:[\\/]|$)/i.test(r));return r;}
function privateAcl(dir,create){
 const literal="'"+dir.replaceAll("'","''")+"'";
 const setup=create?"$a.SetAccessRuleProtection($true,$false);foreach($r in @($a.Access)){[void]$a.RemoveAccessRuleSpecific($r)};$a.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($s,'FullControl','ContainerInherit,ObjectInherit','None','Allow'));Set-Acl -LiteralPath $p -AclObject $a;":'';
 const code="$ErrorActionPreference='Stop';$p="+literal+";$a=Get-Acl -LiteralPath $p;$s=[Security.Principal.WindowsIdentity]::GetCurrent().User;"+setup+"$a=Get-Acl -LiteralPath $p;$rules=@($a.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]));if(-not $a.AreAccessRulesProtected -or $rules.Count -ne 1 -or $rules[0].IdentityReference.Value -ne $s.Value){throw 'Private ACL required'}";
 const r=cp.spawnSync('powershell.exe',['-NoProfile','-Command',code],{stdio:'ignore',windowsHide:true,env:{...process.env,PSModulePath:path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/Modules')}});assert.equal(r.status,0,'Private recovery directory ACL failed');
}
function client(){
 const e=require('node:util').parseEnv(fs.readFileSync(path.join(process.env.USERPROFILE,'OneDrive/Desktop/appicel/.env.local'),'utf8'));assert.equal(e.NEXT_PUBLIC_SUPABASE_URL,URL);
 const claims=JSON.parse(Buffer.from(e.SUPABASE_SERVICE_ROLE_KEY.split('.')[1],'base64url'));assert.equal(claims.ref,REF);assert.equal(claims.role,'service_role');
 return require('@supabase/supabase-js').createClient(URL,e.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
}
async function download(admin,p){assert.ok(typeof p==='string'&&p.length<=1024&&!/[\r\n\0]/.test(p));const r=await admin.storage.from(BUCKET).download(p);assert.equal(r.error,null);return Buffer.from(await r.data.arrayBuffer());}
async function prepare(){
 const admin=client(),flags=JSON.parse(fs.readFileSync('review-artifacts/security-hardening-production/existing-image-metadata-flags.json','utf8')).flags;assert.ok(flags.length>0&&flags.length<=100);
 const dir=path.join(root(),new Date().toISOString().replace(/[:.]/g,'-')+'-'+crypto.randomBytes(4).toString('hex'));fs.mkdirSync(dir,{recursive:true});privateAcl(dir,true);
 const records=[];for(const item of flags){
  const input=await download(admin,item.path),clean=await sanitize(input),name=String(records.length).padStart(3,'0');
  fs.writeFileSync(path.join(dir,name+'.original.bin'),input);fs.writeFileSync(path.join(dir,name+'.clean.bin'),clean.buffer);
  const record={path:item.path,originalFile:name+'.original.bin',cleanFile:name+'.clean.bin',originalSha256:sha(input),cleanSha256:sha(clean.buffer),originalBytes:input.length,cleanBytes:clean.buffer.length,width:clean.width,height:clean.height,format:clean.format,pixelPsnr:clean.pixelPsnr,orientationCorrected:clean.orientationCorrected};
  assert.equal(sha(fs.readFileSync(path.join(dir,record.originalFile))),record.originalSha256);assert.equal(sha(fs.readFileSync(path.join(dir,record.cleanFile))),record.cleanSha256);records.push(record);
  if(records.length%5===0)console.log(JSON.stringify({prepared:records.length,total:flags.length,storageObjectsChanged:false}));
 }
 const manifest={project:REF,bucket:BUCKET,preparedAt:new Date().toISOString(),storageObjectsChanged:false,records};fs.writeFileSync(path.join(dir,'PREPARED.json'),JSON.stringify(manifest,null,2));
 const report={project:REF,recoveryDirectory:dir,preparedFiles:records.length,orientationCorrections:records.filter(r=>r.orientationCorrected).length,allPrivateBackupsVerified:true,allMetadataRemoved:true,pixelComparisonsPassed:true,storageObjectsChanged:false};
 fs.writeFileSync('review-artifacts/security-hardening-production/existing-image-cleaning-prepared.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));return dir;
}
async function apply(dir){
 dir=path.resolve(dir);assert.ok(dir.startsWith(root()+path.sep)&&path.basename(dir)!=='');privateAcl(dir,false);
 const manifest=JSON.parse(fs.readFileSync(path.join(dir,'PREPARED.json'),'utf8'));assert.equal(manifest.project,REF);assert.equal(manifest.bucket,BUCKET);assert.ok(manifest.records.length>0&&manifest.records.length<=100);
 const admin=client(),journal=[];for(const item of manifest.records){
  assert.match(item.originalFile,/^\d{3}\.original\.bin$/);assert.match(item.cleanFile,/^\d{3}\.clean\.bin$/);
  const original=fs.readFileSync(path.join(dir,item.originalFile)),clean=fs.readFileSync(path.join(dir,item.cleanFile));assert.equal(sha(original),item.originalSha256);assert.equal(sha(clean),item.cleanSha256);
  const current=await download(admin,item.path);assert.equal(sha(current),item.originalSha256,'Source changed; do not overwrite');
  const r=await admin.storage.from(BUCKET).update(item.path,clean,{contentType:'image/'+item.format,cacheControl:'3600',upsert:false});assert.equal(r.error,null);
  // Persist a journal immediately, including if later verification fails.
  journal.push({path:item.path,updatedAt:new Date().toISOString(),verified:false});fs.writeFileSync(path.join(dir,'APPLIED.json'),JSON.stringify(journal,null,2));
  const saved=await download(admin,item.path);assert.equal(sha(saved),item.cleanSha256);const meta=await sharp(saved).metadata();for(const key of ['exif','xmp','iptc','orientation'])assert.equal(meta[key],undefined);
  const publicUrl=admin.storage.from(BUCKET).getPublicUrl(item.path).data.publicUrl;
  const response=await fetch(publicUrl,{signal:AbortSignal.timeout(30000)});assert.equal(response.status,200);const visible=Buffer.from(await response.arrayBuffer());
  journal.at(-1).publicUrlCurrent=sha(visible)===item.cleanSha256;journal.at(-1).verified=true;fs.writeFileSync(path.join(dir,'APPLIED.json'),JSON.stringify(journal,null,2));
  if(journal.length%5===0)console.log(JSON.stringify({cleaned:journal.length,total:manifest.records.length}));
 }
 const report={project:REF,completedAt:new Date().toISOString(),recoveryDirectory:dir,cleanedFiles:journal.length,allStoredOutputsVerified:journal.every(r=>r.verified),publicUrlsCurrent:journal.filter(r=>r.publicUrlCurrent).length,orientationCorrections:manifest.records.filter(r=>r.orientationCorrected).length,privateOriginalsPreserved:true,objectPathsChanged:false,postsOrdersOrPaymentsChanged:false};
 fs.writeFileSync(path.join(dir,'COMPLETED.json'),JSON.stringify(report,null,2));fs.writeFileSync('review-artifacts/security-hardening-production/existing-image-cleaning-completed.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}
module.exports={sanitize};
if(require.main===module){const args=process.argv.slice(2);(async()=>{if(args.length===1&&args[0]==='--prepare')await prepare();else if(args.length===2&&args[0]==='--apply')await apply(args[1]);else throw Error('Use --prepare, then --apply DIRECTORY');})().catch(()=>{console.error('Legacy image cleaning stopped. Values suppressed; preserve recovery files and inspect journal before retrying.');process.exitCode=1;});}
