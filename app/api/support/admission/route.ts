import {NextResponse} from "next/server";
import {sameOrigin} from "../../../../lib/checkout-owner";
import {authorizedSupportSession,supportAdmin,SUPPORT_HEADERS} from "../../../../lib/support-auth";
import {boundedJson,BodyError} from "../../../../lib/bounded-json";
import {admissionState} from "../../../../lib/site-admission";
import {maintenanceMode} from "../../../../lib/maintenance";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:SUPPORT_HEADERS});
function view(value:unknown){const state=admissionState(value),environmentMode=maintenanceMode();return{...state,environmentMode,effectivePaused:state.paused||environmentMode!=="normal"};}
export async function GET(request:Request){
 if(!await authorizedSupportSession(request))return reply({error:"管理者ログインが必要です。"},401);
 try{const result=await supportAdmin().rpc("site_admission_admin");if(result.error)throw Error();return reply(view(result.data));}
 catch{return reply({error:"受付状態を取得できません。接続と追加SQLを確認してください。"},503);}
}
export async function POST(request:Request){
 if(!sameOrigin(request))return reply({error:"送信元を確認できません。"},403);
 if(!await authorizedSupportSession(request))return reply({error:"管理者ログインが必要です。"},401);
 try{
  const body=await boundedJson(request,1024);
  if(typeof body.paused!=="boolean"||typeof body.version!=="number"||!Number.isInteger(body.version)||body.version<0||body.version>2147483647)return reply({error:"最新の受付状態を読み直してください。"},400);
  if(maintenanceMode()!=="normal")return reply({error:"サーバー設定による停止が優先されています。サーバー設定を通常運用に戻すまで、この画面からは変更できません。",code:"environment_override"},409);
  const result=await supportAdmin().rpc("save_site_admission",{p_expected_version:body.version,p_paused:body.paused});
  if(result.error)throw Error();
  if(result.data?.status==="conflict")return reply({error:"別の画面で変更されています。最新の受付状態を読み直してください。",code:"conflict"},409);
  if(result.data?.status!=="saved")throw Error();
  return reply(view(result.data.state));
 }catch(error){return error instanceof BodyError?reply({error:"入力内容または容量を確認してください。"},error.status):reply({error:"保存結果を確認できません。再操作の前に最新の受付状態を読み直してください。"},503);}
}
