import {NextResponse} from "next/server";
import {sameOrigin} from "../../../../lib/checkout-owner";
import {authorizedSupportSession,SUPPORT_HEADERS} from "../../../../lib/support-auth";
import {supportCase} from "../../../../lib/support-cases";
export const runtime="nodejs";
export const maxDuration=60;
export async function POST(request:Request){
 if(!sameOrigin(request))return NextResponse.json({error:"送信元を確認できません。"},{status:403,headers:SUPPORT_HEADERS});
 if(!await authorizedSupportSession(request))return NextResponse.json({error:"管理者ログインが必要です。"},{status:401,headers:SUPPORT_HEADERS});
 try{const raw=await request.text();if(raw.length>512)throw Error();const input=JSON.parse(raw);
  if(typeof input?.sessionId!=="string")throw Error();return NextResponse.json(await supportCase(input.sessionId),{headers:SUPPORT_HEADERS});
 }catch{return NextResponse.json({error:"この決済の照合情報を取得できませんでした。"},{status:503,headers:SUPPORT_HEADERS});}
}
