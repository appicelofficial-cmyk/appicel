import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { checkoutOwner, sameOrigin } from "../../../lib/checkout-owner";
import { maintenanceResponse } from "../../../lib/maintenance";
export async function POST(request: Request) {
 const maintenance = await maintenanceResponse("public"); if (maintenance) return maintenance;
 if (!sameOrigin(request)) return NextResponse.json({error:"編集状態を確認できません。"},{status:403});
 try {
  const owner = checkoutOwner(request); const body = await request.json();
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!owner || !uuid.test(body.slotId) || !uuid.test(body.token)) return NextResponse.json({error:"編集状態を確認できません。"},{status:400});
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false}});
  const {data,error} = await admin.rpc("edit_cell",{p_slot_id:body.slotId,p_owner_hash:owner,p_token:body.token,p_release:body.release===true});
  if(error) throw error;
  return NextResponse.json(data,{headers:{"Cache-Control":"no-store"}});
 } catch { return NextResponse.json({error:"編集状態を確認できません。"},{status:503}); }
}
