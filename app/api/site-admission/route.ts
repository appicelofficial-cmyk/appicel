import {NextResponse} from "next/server";
import {maintenanceResponse} from "../../../lib/maintenance";
export const runtime="nodejs";
export const dynamic="force-dynamic";

// Publish only the effective admission boolean, never admin history/configuration.
// This endpoint stays readable during a pause so visitors can see the notice.
export async function GET(){
 const paused=(await maintenanceResponse("public"))!==null;
 return NextResponse.json({paused},{headers:{"Cache-Control":"no-store"}});
}
