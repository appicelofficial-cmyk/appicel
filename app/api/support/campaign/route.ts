import {NextResponse} from "next/server";
import {sameOrigin} from "../../../../lib/checkout-owner";
import {authorizedSupportSession,supportAdmin,SUPPORT_HEADERS} from "../../../../lib/support-auth";
import {boundedJson,BodyError} from "../../../../lib/bounded-json";
import {campaignAdminState,validCampaignVersion} from "../../../../lib/release-campaign";
export const runtime="nodejs";export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:SUPPORT_HEADERS});
export async function GET(request:Request){
 if(!await authorizedSupportSession(request))return reply({error:"管理者ログインが必要です。"},401);
 try{const r=await supportAdmin().rpc("release_campaign_admin");if(r.error)throw Error();return reply(campaignAdminState(r.data));}catch{return reply({error:"キャンペーンを取得できません。接続と追加SQLを確認してください。"},503);}
}
export async function POST(request:Request){
 if(!sameOrigin(request))return reply({error:"送信元を確認できません。"},403);
 if(!await authorizedSupportSession(request))return reply({error:"管理者ログインが必要です。"},401);
 try{const body=await boundedJson(request,1024);if(typeof body.enabled!=="boolean"||!validCampaignVersion(body.version))return reply({error:"最新のキャンペーン状態を読み直してください。"},400);
  const r=await supportAdmin().rpc("save_release_campaign",{p_expected_version:body.version,p_enabled:body.enabled});if(r.error)throw Error();
  if(r.data?.status==="conflict")return reply({code:"conflict",error:"別の画面で変更されています。最新のキャンペーン状態を読み直してください。"},409);
  if(r.data?.status!=="saved")throw Error();return reply(campaignAdminState(r.data.state));
 }catch(e){return e instanceof BodyError?reply({error:"入力内容または容量を確認してください。"},e.status):reply({error:"保存結果を確認できません。再操作の前に最新のキャンペーン状態を読み直してください。"},503);}
}
