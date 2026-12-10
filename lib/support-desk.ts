import {supportAdmin} from "./support-auth";
type Input=Record<string,any>;
const uuid=(value:unknown)=>typeof value==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
function key(v:unknown){if(!uuid(v))throw new Error("invalid");return v;}
function id(v:unknown,optional=false){if(optional&&(v===null||v===undefined))return null;return key(v);}
function cursor(v:unknown){if(v===null||v===undefined)return null;if(typeof v!=="object"||!v||!uuid((v as Input).id)||typeof (v as Input).time!=="string"||!Number.isFinite(Date.parse((v as Input).time)))throw Error("invalid");return v;}
export class DeskError extends Error{constructor(public status:number,message:string){super(message);}}
export async function supportDesk(input:Input,admin=supportAdmin()){
 let name:string,args:Input;
 switch(input.action){
  case "incidents":name="support_incidents_list";args={p_cursor:cursor(input.cursor),p_limit:40};break;
  case "failures":name="support_monitor_failures";args={p_limit:40};break;
  case "incident_save":name="support_incident_save";args={p_id:id(input.id,true),p_version:input.version,p_data:input.data,p_key:key(input.key)};break;
  case "targets":name="support_incident_targets";args={p_id:id(input.id),p_after:input.cursor||null,p_limit:50,p_status:input.status||"all",p_as_of:input.as_of||null};if(input.cursor&&typeof input.cursor!=="string")throw Error("invalid");break;
  case "requests":name="support_requests_list";args={p_filter:input.filter||{},p_cursor:cursor(input.cursor),p_limit:50};break;
  case "request":name="support_request_detail";args={p_id:id(input.id)};break;
  case "request_save":name="support_request_save";args={p_id:id(input.id,true),p_version:input.version,p_data:input.data,p_key:key(input.key)};break;
  case "bulk":name="support_request_bulk";args={p_items:input.items,p_status:input.status,p_note:input.note||"",p_key:key(input.key)};if(!Array.isArray(input.items)||input.items.length<1||input.items.length>100)throw Error("invalid");break;
  case "start_review":name="support_start_incident_review";args={p_id:id(input.id),p_order_ids:input.order_ids,p_key:key(input.key)};if(!Array.isArray(input.order_ids)||input.order_ids.length<1||input.order_ids.length>100)throw Error("invalid");break;
  default:throw new DeskError(400,"操作を確認してください。");
 }
 const r=await admin.rpc(name,args);
 if(r.error){if(r.error.code==="40001"||r.error.code==="23505")throw new DeskError(409,"別の画面で更新されたか、同じ案件が登録されています。入力を控えて最新の一覧を確認してください。");throw new DeskError(503,"保存・取得できませんでした。入力内容と追加SQLの設定を確認してください。同じ内容での再試行は重複登録されません。");}
 return r.data;
}
