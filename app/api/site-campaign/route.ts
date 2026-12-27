import {NextResponse} from "next/server";
import {releaseCampaign} from "../../../lib/campaign-store";
import {CAMPAIGN_UNAVAILABLE} from "../../../lib/release-campaign";
export const dynamic="force-dynamic";
export async function GET(){try{return NextResponse.json(await releaseCampaign(),{headers:{"Cache-Control":"no-store"}});}catch{return NextResponse.json({error:CAMPAIGN_UNAVAILABLE},{status:503,headers:{"Cache-Control":"no-store"}});}}
