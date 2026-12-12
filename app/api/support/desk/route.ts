import {NextResponse} from "next/server";
import {sameOrigin} from "../../../../lib/checkout-owner";
import {authorizedSupportSession,SUPPORT_HEADERS} from "../../../../lib/support-auth";
import {supportDesk,DeskError} from "../../../../lib/support-desk";
export const runtime="nodejs";
export const maxDuration=60;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:SUPPORT_HEADERS});
export async function POST(request:Request){
 if(!sameOrigin(request))return reply({error:"送信元を確認できません。"},403);
 if(!await authorizedSupportSession(request))return reply({error:"管理者ログインが必要です。"},401);
 try{const raw=await request.text();if(raw.length>32768)return reply({error:"入力が長すぎます。"},413);const body=JSON.parse(raw);if(!body||typeof body!=="object"||Array.isArray(body))return reply({error:"入力内容を確認してください。"},400);return reply(await supportDesk(body));}
 catch(e){return e instanceof DeskError?reply({error:e.message},e.status):reply({error:"入力内容・番号・日時を確認してください。"},400);}
}
