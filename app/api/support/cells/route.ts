import {NextResponse} from "next/server";
import {sameOrigin} from "../../../../lib/checkout-owner";
import {supportAdmin,authorizedSupportSession,SUPPORT_HEADERS} from "../../../../lib/support-auth";
import {CELL_PREVIEW_COLUMNS,cellPreviewToken,publicCell,validCellId} from "../../../../lib/admin-cell-preview";
import {POST as deleteCell} from "../../admin-delete-cell/route";
export const runtime="nodejs";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:SUPPORT_HEADERS});
export async function POST(request:Request){
 if(!sameOrigin(request))return reply({error:"送信元を確認できません。"},403);
 if(!await authorizedSupportSession(request))return reply({error:"管理者ログインが必要です。",code:"session_required"},401);
 try{
  const raw=await request.text();if(raw.length>65536)return reply({error:"入力が長すぎます。"},413);
  const body=JSON.parse(raw);if(!body||typeof body!=="object"||Array.isArray(body))return reply({error:"操作を確認してください。"},400);
  if(body.action==="delete"){
   if(!validCellId(body.cellId)||typeof body.previewToken!=="string"||!body.previewToken||typeof body.adminKey!=="string")return reply({error:"対象を再確認して、削除用パスワードを入力してください。"},400);
   // Preserve the separate deletion password, rate limiter and maintenance gate.
   const response=await deleteCell(new Request(request.url,{method:"POST",headers:request.headers,body:JSON.stringify({cellId:body.cellId,previewToken:body.previewToken,adminKey:body.adminKey})}));
   const result=NextResponse.json(await response.json(),{status:response.status,headers:SUPPORT_HEADERS});const retry=response.headers.get("Retry-After");if(retry)result.headers.set("Retry-After",retry);return result;
  }
  if(body.action!=="list"&&body.action!=="preview")return reply({error:"操作を確認してください。"},400);
  const admin=supportAdmin();
  if(body.action==="list"){
   const r=await admin.from("cells").select("id,x,y,title,created_at,expires_at").order("created_at",{ascending:false,nullsFirst:false}).limit(1025);
   if(r.error||!Array.isArray(r.data)||r.data.length>1024)throw Error();
   return reply({cells:r.data.map(row=>{const c=publicCell(row);return {id:c.id,x:c.x,y:c.y,title:c.title,created_at:c.created_at,expires_at:c.expires_at};}),server_now:new Date().toISOString()});
  }
  if(!validCellId(body.cellId))return reply({error:"セルの番号を確認してください。"},400);
  const r=await admin.from("cells").select(CELL_PREVIEW_COLUMNS).eq("id",body.cellId).maybeSingle();if(r.error)throw Error();if(!r.data)return reply({error:"対象は削除済みか、掲載期限後に整理されています。一覧を更新してください。"},404);
  const cell=publicCell(r.data);return reply({cell,previewToken:cellPreviewToken(cell,process.env.SUPABASE_SERVICE_ROLE_KEY||"")});
 }catch{return reply({error:"取得・操作できませんでした。削除を試した場合は、再操作の前に一覧を更新して結果を確認してください。"},503);}
}
