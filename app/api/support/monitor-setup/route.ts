import {createHash,randomBytes} from "node:crypto";
import {NextResponse} from "next/server";
import {sameOrigin} from "../../../../lib/checkout-owner";
import {supportAdmin,authorizedSupportSession,SUPPORT_HEADERS} from "../../../../lib/support-auth";
export const runtime="nodejs";
const reply=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:SUPPORT_HEADERS});
export async function GET(request:Request){
 if(!await authorizedSupportSession(request))return reply({error:"管理者ログインが必要です。"},401);
 try{const r=await supportAdmin().rpc("support_monitor_settings");if(r.error||!r.data)throw Error();const host=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL||"").hostname;return reply({...r.data,environment:host==="vrtykwkzihmrqfgucewr.supabase.co"?"production":host==="axvkqoehexqjfwapnfwt.supabase.co"?"test":"unknown"});}catch{return reply({error:"監視用SQLの設定を確認してください。"},503);}
}
export async function POST(request:Request){
 if(!sameOrigin(request))return reply({error:"送信元を確認できません。"},403);
 if(!await authorizedSupportSession(request))return reply({error:"管理者ログインが必要です。"},401);
 try{const raw=await request.text();if(raw.length>128)throw Error();const body=JSON.parse(raw);if(body.replace!==true&&body.replace!==false)throw Error();
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL,anon=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;if(!url||!anon)throw Error();
  const token=randomBytes(32).toString("base64url"),hash=createHash("sha256").update(token).digest("hex");
  const r=await supportAdmin().rpc("support_configure_monitor",{p_token_hash:hash,p_replace:body.replace});if(r.error||r.data!==true)throw Error();
  return reply({APPICEL_MONITOR_SUPABASE_URL:url,APPICEL_MONITOR_ANON_KEY:anon,APPICEL_MONITOR_WRITE_TOKEN:token});
 }catch{return reply({error:"発行できませんでした。SQL設定、既存の接続設定を確認してください。"},503);}
}
