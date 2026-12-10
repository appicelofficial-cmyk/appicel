import {NextResponse} from "next/server";
import {sameOrigin} from "../../../../lib/checkout-owner";
import {supportSession,supportCookie,supportAdmin,supportIpHash,supportKey,validSupportKey,SUPPORT_HEADERS} from "../../../../lib/support-auth";
export const runtime="nodejs";
const reply=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:SUPPORT_HEADERS});
export async function GET(request:Request){return reply({authenticated:supportSession(request),configured:Boolean(supportKey())});}
export async function POST(request:Request){
 if(!sameOrigin(request))return reply({error:"送信元を確認できません。"},403);
 try{
  if(!supportKey())return reply({error:"管理者用の設定が必要です。"},503);
  const raw=await request.text();if(raw.length>2048)return reply({error:"入力が長すぎます。"},413);
  const body=JSON.parse(raw),admin=supportAdmin();
  const attempt=await admin.rpc("consume_support_login_attempt",{p_ip_hash:supportIpHash(request)});
  if(attempt.error||!attempt.data||typeof attempt.data.allowed!=="boolean")throw Error();
  if(!attempt.data.allowed)return reply({error:"認証試行の上限です。15分ほど待って再度お試しください。"},429);
  if(!validSupportKey(body.password))return reply({error:"管理者パスワードが違います。"},401);
  const response=reply({authenticated:true});response.cookies.set(supportCookie(request));return response;
 }catch{return reply({error:"管理者用の接続・SQL設定を確認してください。"},503);}
}
export async function DELETE(request:Request){
 if(!sameOrigin(request))return reply({error:"送信元を確認できません。"},403);
 const response=reply({authenticated:false});response.cookies.set(supportCookie(request,true));return response;
}
