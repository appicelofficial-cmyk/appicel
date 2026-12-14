import {NextResponse} from "next/server";
import {sameOrigin} from "../../../../lib/checkout-owner";
import {authorizedSupportSession,supportAdmin,SUPPORT_HEADERS} from "../../../../lib/support-auth";
import {boundedJson,BodyError} from "../../../../lib/bounded-json";
import {isAnnouncementState,validateAnnouncement} from "../../../../lib/site-announcement";
export const runtime="nodejs";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:SUPPORT_HEADERS});
export async function GET(request:Request){
 if(!await authorizedSupportSession(request))return reply({error:"管理者ログインが必要です。"},401);
 try{const result=await supportAdmin().rpc("site_announcement_admin");if(result.error||!isAnnouncementState(result.data))throw Error();return reply(result.data);}catch{return reply({error:"お知らせを取得できません。接続と追加SQLを確認してください。"},503);}
}
export async function POST(request:Request){
 if(!sameOrigin(request))return reply({error:"送信元を確認できません。"},403);
 if(!await authorizedSupportSession(request))return reply({error:"管理者ログインが必要です。"},401);
 try{
  const body=await boundedJson(request,16384);const checked=validateAnnouncement(body.message,body.enabled);
  if(!checked.ok)return reply({error:checked.error},400);
  if(typeof body.version!=="number"||!Number.isInteger(body.version)||body.version<0||body.version>2147483647)return reply({error:"最新の内容を読み直してください。"},400);
  const result=await supportAdmin().rpc("save_site_announcement",{p_expected_version:body.version,p_message:checked.message,p_enabled:body.enabled});
  if(result.error)throw Error();
  if(result.data?.status==="conflict")return reply({error:"別の画面で変更されています。最新の内容を読み直してから保存してください。",code:"conflict"},409);
  if(result.data?.status!=="saved"||!isAnnouncementState(result.data.state))throw Error();
  return reply(result.data.state);
 }catch(error){return error instanceof BodyError?reply({error:"入力内容または容量を確認してください。"},error.status):reply({error:"保存結果を確認できません。再操作の前に最新の内容を読み直してください。"},503);}
}
