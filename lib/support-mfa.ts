import {createCipheriv,createDecipheriv,createHmac,hkdfSync,randomBytes} from "node:crypto";
import {Secret,TOTP} from "otpauth";
import QRCode from "qrcode";

type Admin={rpc:(name:string,args?:Record<string,unknown>)=>any};
export type MfaState={enabled:boolean;version:string;active_id:string|null;active_secret:string|null;last_counter:number;recovery_remaining:number;pending_id:string|null;pending_secret:string|null;pending_expires:string|null};
export class MfaError extends Error{constructor(public status:number,message:string){super(message);}}
export async function mfaRpc(admin:Admin,name:string,args:Record<string,unknown>={}){const r=await admin.rpc(name,args);if(r.error)throw new MfaError(503,"認証用の接続・追加SQLを確認してください。");return r.data;}
export async function loadMfaState(admin:Admin):Promise<MfaState>{const s=await mfaRpc(admin,"support_mfa_state");if(!s||typeof s.enabled!=="boolean"||typeof s.version!=="string"||!Number.isInteger(s.recovery_remaining))throw new MfaError(503,"二段階認証の設定を取得できません。");return s;}
function key(context:string){
 const source=process.env.SUPABASE_SERVICE_ROLE_KEY,url=process.env.NEXT_PUBLIC_SUPABASE_URL;
 if(!source||!url)throw new MfaError(503,"認証用の接続設定が必要です。");
 return Buffer.from(hkdfSync("sha256",Buffer.from(source),Buffer.from(url),Buffer.from("appicel-support-mfa:"+context),32));
}
// Project-bound authenticated encryption. The key never leaves this server.
export function sealMfaSecret(secret:string,id:string){const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key("encryption"),iv);cipher.setAAD(Buffer.from(id));const data=Buffer.concat([cipher.update(secret,"utf8"),cipher.final()]);return ["v1",iv.toString("base64url"),cipher.getAuthTag().toString("base64url"),data.toString("base64url")].join(".");}
export function openMfaSecret(value:string,id:string){try{const [version,iv,tag,data,...extra]=value.split(".");if(version!=="v1"||extra.length)throw Error();const cipher=createDecipheriv("aes-256-gcm",key("encryption"),Buffer.from(iv,"base64url"));cipher.setAAD(Buffer.from(id));cipher.setAuthTag(Buffer.from(tag,"base64url"));const secret=Buffer.concat([cipher.update(Buffer.from(data,"base64url")),cipher.final()]).toString("utf8");if(!/^[A-Z2-7]{32}$/.test(secret))throw Error();return secret;}catch{throw new MfaError(503,"認証用の暗号鍵と接続先を確認してください。");}}
function totp(secret:string){return new TOTP({issuer:"Appicel管理",label:"管理者",algorithm:"SHA1",digits:6,period:30,secret:Secret.fromBase32(secret)});}
export function verifyMfaCode(secret:string,code:unknown,now=Date.now()){
 if(typeof code!=="string"||!/^\d{6}$/.test(code.trim()))return null;
 const delta=totp(secret).validate({token:code.trim(),timestamp:now,window:1});return delta===null?null:Math.floor(now/30000)+delta;
}
export async function newMfaSetup(){const secret=new Secret({size:20}).base32,uri=totp(secret).toString();return {secret,qr:await QRCode.toDataURL(uri,{width:256,margin:3,errorCorrectionLevel:"M"})};}
export function recoveryHash(code:unknown){if(typeof code!=="string")return null;const normalized=code.replace(/[\s-]/g,"").toUpperCase();return /^[A-F0-9]{20}$/.test(normalized)?createHmac("sha256",key("recovery")).update(normalized).digest("hex"):null;}
export function newRecoveryCodes(){const codes=Array.from({length:10},()=>randomBytes(10).toString("hex").toUpperCase().match(/.{1,5}/g)!.join("-"));return {codes,hashes:codes.map(c=>recoveryHash(c)!)};}
export async function mfaGate(admin:Admin){const r=await mfaRpc(admin,"support_mfa_gate");if(!r||typeof r.allowed!=="boolean")throw new MfaError(503,"認証の回数制限を確認できません。");if(!r.allowed)throw new MfaError(429,"確認コードの試行上限です。15分ほど待って再度お試しください。");}
export async function claimMfa(admin:Admin,state:MfaState,input:{code?:unknown;recovery?:unknown}){
 await mfaGate(admin);let counter:number|null=null,hash:string|null=null;const usingRecovery=typeof input.recovery==="string"&&Boolean(input.recovery.trim());
 if(usingRecovery)hash=recoveryHash(input.recovery);else if(state.active_secret&&state.active_id)counter=verifyMfaCode(openMfaSecret(state.active_secret,state.active_id),input.code);
 if((usingRecovery&&!hash)||(!usingRecovery&&counter===null))throw new MfaError(401,"確認コードが正しくないか、すでに使用されています。");
 const ok=await mfaRpc(admin,"support_mfa_claim",{p_expected:state.version,p_counter:counter,p_recovery_hash:hash});if(ok!==true)throw new MfaError(401,"確認コードが正しくないか、すでに使用されています。");
 return usingRecovery?"recovery" as const:"mfa" as const;
}
