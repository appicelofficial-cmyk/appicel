import {admissionPaused} from "./admission-store";
import type {MaintenanceMode} from "./site-admission";

export function maintenanceMode():MaintenanceMode{
 const mode=process.env.APPICEL_MAINTENANCE_MODE||"normal";
 return mode==="normal"||mode==="orders"||mode==="all"?mode:"invalid";
}
const stopped=()=>Response.json({error:"メンテナンス中です。しばらくしてから再試行してください。",code:"maintenance"},{status:503,headers:{"Retry-After":"60","Cache-Control":"no-store"}});
/** public = new submissions/mutations; view/orders continue during an admin pause. */
export async function maintenanceResponse(kind:"public"|"orders"|"view"="public"){
 const mode=maintenanceMode();
 if(mode==="all"||mode==="invalid")return stopped();
 if(mode==="orders")return kind==="public"?stopped():null;
 if(kind!=="public")return null;
 try{if(!await admissionPaused())return null;}catch{/* Configuration errors close admission, not viewing or settlement. */}
 return stopped();
}
