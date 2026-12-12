import {NextResponse} from "next/server";
import {sameOrigin} from "../../../../lib/checkout-owner";
import {authorizedSupportSession,SUPPORT_HEADERS} from "../../../../lib/support-auth";
import {searchSupportCases} from "../../../../lib/support-cases";
export const runtime="nodejs";
export const maxDuration=60;
export async function POST(request:Request){
 if(!sameOrigin(request))return NextResponse.json({error:"送信元を確認できません。"},{status:403,headers:SUPPORT_HEADERS});
 if(!await authorizedSupportSession(request))return NextResponse.json({error:"管理者ログインが必要です。"},{status:401,headers:SUPPORT_HEADERS});
 try{const raw=await request.text();if(raw.length>2048)return NextResponse.json({error:"入力が長すぎます。"},{status:413,headers:SUPPORT_HEADERS});
  const input=JSON.parse(raw);if(!input||typeof input!=="object"||Array.isArray(input))throw Error();
  return NextResponse.json(await searchSupportCases(input),{headers:SUPPORT_HEADERS});
 }catch{return NextResponse.json({error:"入力内容、Stripe接続、照合用SQLの設定を確認してください。"},{status:503,headers:SUPPORT_HEADERS});}
}
