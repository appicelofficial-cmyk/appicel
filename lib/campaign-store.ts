import {createClient} from "@supabase/supabase-js";
import {campaignState} from "./release-campaign";
export async function releaseCampaign(){
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!url||!key)throw Error("Campaign unavailable");
 const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(input,init)=>fetch(input,{...init,cache:"no-store",signal:AbortSignal.timeout(5000)})}});
 const result=await admin.rpc("release_campaign_state");if(result.error)throw Error("Campaign unavailable");return campaignState(result.data);
}
