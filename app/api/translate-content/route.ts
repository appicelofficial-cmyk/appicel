import { NextResponse } from "next/server";
import { sameOrigin } from "../../../lib/checkout-owner";
import { isLocale } from "../../../lib/i18n";
import { translationConfigured,translatePublicContent,validTranslationItem } from "../../../lib/content-translation";
import { maintenanceResponse } from "../../../lib/maintenance";
export const runtime="nodejs";
export async function GET(){const stopped=await maintenanceResponse("view");if(stopped)return stopped;return NextResponse.json({available:translationConfigured()},{headers:{"Cache-Control":"no-store"}});}
export async function POST(request:Request){
 const stopped=await maintenanceResponse("view");if(stopped)return stopped;
 const headers={"Cache-Control":"no-store"};
 if(!sameOrigin(request))return NextResponse.json({error:"origin"},{status:403,headers});
 if(!translationConfigured())return NextResponse.json({error:"translation_not_configured"},{status:503,headers});
 try{
  const raw=await request.text();if(raw.length>12000)return NextResponse.json({error:"size"},{status:413,headers});
  const body=JSON.parse(raw);
  if(!isLocale(body.locale)||!Array.isArray(body.items)||body.items.length<1||body.items.length>40||!body.items.every(validTranslationItem))return NextResponse.json({error:"request"},{status:400,headers});
  return NextResponse.json({results:await translatePublicContent(body.items,body.locale)},{headers});
 }catch{return NextResponse.json({error:"translation_unavailable"},{status:503,headers});}
}
