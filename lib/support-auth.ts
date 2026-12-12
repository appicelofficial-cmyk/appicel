import {createHash,createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import {isIP} from "node:net";
import {createClient} from "@supabase/supabase-js";
import {loadMfaState,type MfaState} from "./support-mfa";
const TTL=3600;
export function supportKey(){const key=process.env.SUPPORT_ADMIN_KEY||process.env.ADMIN_DELETE_KEY||"";return key.length>=16&&key.length<=1024&&!/[\r\n\0]/.test(key)?key:"";}
function cookieName(request:Request){return new URL(request.url).protocol==="https:"?"__Host-appicel_support":"appicel_support";}
function signature(value:string,version=1){const secret=process.env.SUPPORT_SESSION_SECRET||process.env.SUPABASE_SERVICE_ROLE_KEY;if(!secret||!supportKey())throw Error("Support unavailable");return createHmac("sha256",secret).update(`support-v${version}:`+supportKey()+":"+value).digest("hex");}
function equal(a:string,b:string){return timingSafeEqual(createHash("sha256").update(a).digest(),createHash("sha256").update(b).digest());}
export function validSupportKey(value:unknown){return typeof value==="string"&&value.length<=1024&&Boolean(supportKey())&&equal(value,supportKey());}
export type SupportClaims={epoch:string;assurance:"password"|"mfa"|"recovery";verifiedAt:number};
export function supportSessionClaims(request:Request,now=Date.now()):SupportClaims|null{
 try{
  const raw=request.headers.get("cookie")?.split(";").map(s=>s.trim()).find(s=>s.startsWith(cookieName(request)+"="))?.slice(cookieName(request).length+1)||"";
  const parts=raw.split("."),legacy=parts.length===3;if(!legacy&&parts.length!==6)return null;
  const [expiry,nonce]=parts,epoch=legacy?"0":parts[2],assurance=legacy?"password":parts[3],verifiedAt=legacy?Number(expiry)-TTL:Number(parts[4]),mac=parts[parts.length-1];
  if(!/^\d{10}$/.test(expiry)||!/^\w{48}$/.test(nonce)||!/^\w{64}$/.test(mac)||! /^(?:0|[0-9a-f-]{36})$/.test(epoch)||!["password","mfa","recovery"].includes(assurance))return null;
  const expires=Number(expiry);if(!Number.isInteger(verifiedAt)||verifiedAt>now/1000+60||expires>verifiedAt+TTL||expires<=now/1000||expires>now/1000+TTL+60||!equal(mac,signature(parts.slice(0,-1).join("."),legacy?1:2)))return null;
  return {epoch,assurance:assurance as SupportClaims["assurance"],verifiedAt};
 }catch{return null;}
}
export function supportSession(request:Request,now=Date.now()){return supportSessionClaims(request,now)!==null;}
export function sessionMatchesMfa(claims:SupportClaims|null,state:MfaState){return Boolean(claims&&(state.enabled?claims.epoch===state.version&&claims.assurance!=="password":claims.epoch==="0"&&claims.assurance==="password"));}
// Store only a digest of the signed cookie, never the bearer credential itself.
function sessionHash(request:Request){const raw=request.headers.get("cookie")?.split(";").map(s=>s.trim()).find(s=>s.startsWith(cookieName(request)+"="))?.slice(cookieName(request).length+1)||"";return createHash("sha256").update(raw).digest("hex");}
export async function supportSessionActive(request:Request,admin= supportAdmin()){
 if(!supportSessionClaims(request))return false;
 const result=await admin.rpc("support_session_active",{p_hash:sessionHash(request)});
 if(result.error||typeof result.data!=="boolean")throw Error("Session check unavailable");return result.data;
}
export async function revokeSupportSession(request:Request){
 if(!supportSessionClaims(request))return;
 const result=await supportAdmin().rpc("support_session_revoke",{p_hash:sessionHash(request)});
 if(result.error||result.data!==true)throw Error("Session revocation unavailable");
}
export async function authorizedSupportSession(request:Request){const claims=supportSessionClaims(request);if(!claims)return false;try{const admin=supportAdmin();return sessionMatchesMfa(claims,await loadMfaState(admin))&&await supportSessionActive(request,admin);}catch{return false;}}
export function supportCookie(request:Request,clear=false,claims:Partial<SupportClaims>={}){
 const verifiedAt=claims.verifiedAt??Math.floor(Date.now()/1000),expires=verifiedAt+TTL;
 const value=clear?"":[expires,randomBytes(24).toString("hex"),claims.epoch||"0",claims.assurance||"password",verifiedAt].join(".");
 return {name:cookieName(request),value:clear?"":value+"."+signature(value,2),httpOnly:true,secure:new URL(request.url).protocol==="https:",sameSite:"strict" as const,path:"/",maxAge:clear?0:Math.max(0,expires-Math.floor(Date.now()/1000))};
}
export function supportAdmin(){
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)throw Error("Support unavailable");
 return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
}
export function supportIpHash(request:Request){
 const header=process.env.VERCEL==="1"?"x-vercel-forwarded-for":process.env.SUPPORT_TRUSTED_IP_HEADER;
 let ip=header?request.headers.get(header)?.split(",")[0]?.trim():undefined;
 if(!ip&&process.env.NODE_ENV==="development")ip="127.0.0.1";
 if(!ip||!isIP(ip))throw Error("Support unavailable");
 if(isIP(ip)===6)ip=new URL(`http://[${ip}]/`).hostname.slice(1,-1).toLowerCase();
 return createHmac("sha256",process.env.SUPABASE_SERVICE_ROLE_KEY!).update("support-login:"+ip).digest("hex");
}
export const SUPPORT_HEADERS={"Cache-Control":"no-store, private","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow","Vary":"Cookie"};
