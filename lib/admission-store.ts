import {createClient} from "@supabase/supabase-js";

// No process/local cache: an acknowledged admin change applies to new requests
// on every deployment instance. Only a boolean can leave the private RPC.
export async function admissionPaused():Promise<boolean>{
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)throw Error("Admission state unavailable");
 const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(input,init)=>fetch(input,{...init,cache:"no-store",signal:AbortSignal.timeout(5000)})}});
 const result=await admin.rpc("site_admission_paused");
 if(result.error||typeof result.data!=="boolean")throw Error("Admission state unavailable");
 return result.data;
}
