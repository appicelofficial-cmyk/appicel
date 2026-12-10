import {createHmac,timingSafeEqual} from "node:crypto";

// Only these fields are shown and checked atomically when deleting. No passwords,
// ownership keys, customer details, or storage credentials enter the browser.
export const CELL_PREVIEW_COLUMNS="id,x,y,title,description,image_url,created_at,expires_at";
export const CELL_MATCH_FIELDS=["x","y","title","description","image_url","created_at","expires_at"] as const;
export function validCellId(id:unknown){return typeof id==="number"?Number.isSafeInteger(id)&&id>0:typeof id==="string"&&id.length<=128&&/^(?:[1-9][0-9]*|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(id);}
export function publicCell(row:Record<string,unknown>){
 if(!validCellId(row.id)||!Number.isInteger(row.x)||!Number.isInteger(row.y)||Number(row.x)<0||Number(row.x)>31||Number(row.y)<0||Number(row.y)>31||typeof row.title!=="string"||typeof row.expires_at!=="string"||!Number.isFinite(Date.parse(row.expires_at)))throw Error("Invalid cell");
 const cell:Record<string,unknown>={id:row.id};
 for(const key of CELL_MATCH_FIELDS){const value=row[key]??null;if(!["x","y"].includes(key)&&value!==null&&typeof value!=="string")throw Error("Invalid cell");cell[key]=value;}
 return cell;
}
function mac(value:string,secret:string){if(!secret)throw Error("Unavailable");return createHmac("sha256",secret).update("admin-cell-preview-v1:"+value).digest("hex");}
export function cellPreviewToken(cell:Record<string,unknown>,secret:string,now=Date.now()){
 const payload=Buffer.from(JSON.stringify({cell:publicCell(cell),expires:now+10*60000})).toString("base64url");return payload+"."+mac(payload,secret);
}
export function verifiedCellPreview(token:unknown,id:unknown,secret:string,now=Date.now()){
 try{if(typeof token!=="string"||token.length>60000)throw Error();const [value,signature,...extra]=token.split(".");if(extra.length||!value||!/^[a-f0-9]{64}$/.test(signature)||!timingSafeEqual(Buffer.from(signature),Buffer.from(mac(value,secret))))throw Error();
  const data=JSON.parse(Buffer.from(value,"base64url").toString("utf8")),cell=publicCell(data.cell);if(String(cell.id)!==String(id)||!Number.isFinite(data.expires)||data.expires<=now||data.expires>now+10*60000)throw Error();return cell;
 }catch{return null;}
}
