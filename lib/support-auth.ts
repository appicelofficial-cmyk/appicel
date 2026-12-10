import {createHash,createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import {isIP} from "node:net";
import {createClient} from "@supabase/supabase-js";
const TTL=3600;
export function supportKey(){const key=process.env.SUPPORT_ADMIN_KEY||process.env.ADMIN_DELETE_KEY||"";return key.length>=16&&key.length<=1024&&!/[\r\n\0]/.test(key)?key:"";}
function cookieName(request:Request){return new URL(request.url).protocol==="https:"?"__Host-appicel_support":"appicel_support";}
function signature(value:string){const secret=process.env.SUPPORT_SESSION_SECRET||process.env.SUPABASE_SERVICE_ROLE_KEY;if(!secret||!supportKey())throw Error("Support unavailable");return createHmac("sha256",secret).update("support-v1:"+supportKey()+":"+value).digest("hex");}
function equal(a:string,b:string){return timingSafeEqual(createHash("sha256").update(a).digest(),createHash("sha256").update(b).digest());}
export function validSupportKey(value:unknown){return typeof value==="string"&&value.length<=1024&&Boolean(supportKey())&&equal(value,supportKey());}
export function supportSession(request:Request,now=Date.now()){
 try{
  const raw=request.headers.get("cookie")?.split(";").map(s=>s.trim()).find(s=>s.startsWith(cookieName(request)+"="))?.slice(cookieName(request).length+1)||"";
  const [expiry,nonce,mac,...extra]=raw.split(".");
  if(extra.length||!/^\d{10}$/.test(expiry)||!/^\w{48}$/.test(nonce)||!/^\w{64}$/.test(mac))return false;
  const expires=Number(expiry);return expires>now/1000&&expires<=now/1000+TTL+60&&equal(mac,signature(expiry+"."+nonce));
 }catch{return false;}
}
export function supportCookie(request:Request,clear=false){
 const value=clear?"":String(Math.floor(Date.now()/1000)+TTL)+"."+randomBytes(24).toString("hex");
 return {name:cookieName(request),value:clear?"":value+"."+signature(value),httpOnly:true,secure:new URL(request.url).protocol==="https:",sameSite:"strict" as const,path:"/",maxAge:clear?0:TTL};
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
