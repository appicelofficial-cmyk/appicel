import {NextResponse} from "next/server";
import {supportAdmin} from "../../../lib/support-auth";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(){
 const headers={"Cache-Control":"no-store"};
 try{const result=await supportAdmin().rpc("site_announcement_public");if(result.error||!result.data||typeof result.data.message!=="string")throw Error();return NextResponse.json({message:result.data.message},{headers});}
 catch{return NextResponse.json({error:"お知らせを取得できません。"},{status:503,headers});}
}
