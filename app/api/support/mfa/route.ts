import {randomUUID} from "node:crypto";
import {NextResponse} from "next/server";
import {sameOrigin} from "../../../../lib/checkout-owner";
import {supportAdmin,supportCookie,supportIpHash,supportKey,validSupportKey,supportSessionClaims,sessionMatchesMfa,supportSessionActive,SUPPORT_HEADERS,type SupportClaims} from "../../../../lib/support-auth";
import {loadMfaState,mfaRpc,mfaGate,claimMfa,newMfaSetup,sealMfaSecret,openMfaSecret,verifyMfaCode,newRecoveryCodes,MfaError,type MfaState} from "../../../../lib/support-mfa";
export const runtime="nodejs";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:SUPPORT_HEADERS});
const fresh=(claims:SupportClaims)=>claims.assurance!=="password"&&Date.now()/1000-claims.verifiedAt<300;
async function context(request:Request){
 const claims=supportSessionClaims(request);if(!claims)throw new MfaError(401,"管理者ログインが必要です。");
 const admin=supportAdmin(),state=await loadMfaState(admin);if(!sessionMatchesMfa(claims,state)||!await supportSessionActive(request,admin))throw new MfaError(401,"管理者ログインが必要です。");return {admin,state,claims};
}
export async function GET(request:Request){try{const {state,claims}=await context(request);return reply({enabled:state.enabled,recoveryRemaining:state.recovery_remaining,reauthRequired:state.enabled&&!fresh(claims)});}catch(e){return failure(e);}}
function failure(e:unknown){return e instanceof MfaError?reply({error:e.message},e.status):reply({error:"二段階認証の処理が完了しませんでした。状態を再確認してください。"},503);}
async function reauthenticate(request:Request,body:Record<string,unknown>,ctx:Awaited<ReturnType<typeof context>>){
 const attempt=await mfaRpc(ctx.admin,"consume_support_login_attempt",{p_ip_hash:supportIpHash(request)});
 if(!attempt||typeof attempt.allowed!=="boolean")throw new MfaError(503,"認証を確認できません。");if(!attempt.allowed)throw new MfaError(429,"認証試行の上限です。15分ほど待って再度お試しください。");
 if(!supportKey()||!validSupportKey(body.password))throw new MfaError(401,"管理者パスワードが違います。");
 if(ctx.state.enabled&&!fresh(ctx.claims)){const assurance=await claimMfa(ctx.admin,ctx.state,body);ctx.claims={epoch:ctx.state.version,assurance,verifiedAt:Math.floor(Date.now()/1000)};}
}
export async function POST(request:Request){
 if(!sameOrigin(request))return reply({error:"送信元を確認できません。"},403);
 try{
  const ctx=await context(request),raw=await request.text();if(raw.length>4096)return reply({error:"入力が長すぎます。"},413);
  const body=JSON.parse(raw);if(!body||typeof body!=="object"||Array.isArray(body))return reply({error:"操作を確認してください。"},400);
  if(body.action==="begin"){
   await reauthenticate(request,body,ctx);const id=randomUUID(),setup=await newMfaSetup();
   if(await mfaRpc(ctx.admin,"support_mfa_begin",{p_expected:ctx.state.version,p_pending:id,p_secret:sealMfaSecret(setup.secret,id)})!==true)throw new MfaError(409,"別の画面で設定が変更されています。状態を更新してください。");
   return reply({pendingId:id,secret:setup.secret,qr:setup.qr,expiresIn:600});
  }
  if(body.action==="enable"){
   if(typeof body.pendingId!=="string"||body.pendingId!==ctx.state.pending_id||!ctx.state.pending_secret||!ctx.state.pending_expires||Date.parse(ctx.state.pending_expires)<=Date.now())throw new MfaError(409,"設定の有効期限が切れたか、別の画面で変更されています。最初から設定してください。");
   await mfaGate(ctx.admin);const counter=verifyMfaCode(openMfaSecret(ctx.state.pending_secret,body.pendingId),body.code);if(counter===null)throw new MfaError(401,"新しく登録した認証アプリの6桁コードを確認してください。");
   const recovery=newRecoveryCodes(),version=await mfaRpc(ctx.admin,"support_mfa_enable",{p_expected:ctx.state.version,p_pending:body.pendingId,p_counter:counter,p_codes:recovery.hashes});if(typeof version!=="string")throw new MfaError(409,"別の画面で設定が変更されています。状態を確認してください。");
   const r=reply({enabled:true,recoveryCodes:recovery.codes});r.cookies.set(supportCookie(request,false,{epoch:version,assurance:"mfa"}));return r;
  }
  if(body.action==="codes"){
   if(!ctx.state.enabled)throw new MfaError(409,"先に認証アプリを設定してください。");await reauthenticate(request,body,ctx);const recovery=newRecoveryCodes(),version=await mfaRpc(ctx.admin,"support_mfa_codes",{p_expected:ctx.state.version,p_codes:recovery.hashes});if(typeof version!=="string")throw new MfaError(409,"別の画面で設定が変更されています。状態を確認してください。");
   const r=reply({enabled:true,recoveryCodes:recovery.codes});r.cookies.set(supportCookie(request,false,{...ctx.claims,epoch:version}));return r;
  }
  if(body.action==="cancel"){
   if(typeof body.pendingId!=="string"||body.pendingId!==ctx.state.pending_id)throw new MfaError(409,"設定状態を確認してください。");await mfaRpc(ctx.admin,"support_mfa_cancel",{p_expected:ctx.state.version,p_pending:body.pendingId});return reply({cancelled:true});
  }
  return reply({error:"操作を確認してください。"},400);
 }catch(e){return failure(e);}
}
