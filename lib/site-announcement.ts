import {countPostCharacters,postTextBytes} from "./post-text";
export const ANNOUNCEMENT_MAX_CHARACTERS=300;
export type AnnouncementRecord={message:string;enabled:boolean;version:number;saved_at:string};
export type AnnouncementState={message:string;enabled:boolean;version:number;updated_at:string;history:AnnouncementRecord[]};
export function validateAnnouncement(message:unknown,enabled:unknown){
 if(typeof message!=="string"||typeof enabled!=="boolean")return {ok:false,message:"",count:null,error:"入力内容を確認してください。"};
 const text=message.replace(/\r\n?/g,"\n").normalize("NFC").trim();
 let error="";let count:number|null=null;
 if(/\u0000|[\uD800-\uDFFF]/u.test(text))error="入力内容を確認してください。";
 else if(postTextBytes(text)>4000)error="お知らせの容量が大きすぎます。文章や絵文字を減らしてください。";
 else {count=countPostCharacters(text);if(count===null)error="文字数を確認できません。ブラウザを更新してください。";else if(count>ANNOUNCEMENT_MAX_CHARACTERS)error="お知らせは300文字以内で入力してください。";else if(enabled&&!text)error="表示するお知らせを入力してください。";}
 return {ok:!error,message:text,count,error};
}
export function isAnnouncementState(value:unknown):value is AnnouncementState{
 if(!value||typeof value!=="object")return false;const v=value as AnnouncementState;
 return typeof v.message==="string"&&typeof v.enabled==="boolean"&&Number.isInteger(v.version)&&v.version>=0&&typeof v.updated_at==="string"&&Array.isArray(v.history)&&v.history.length<=10&&v.history.every(h=>typeof h.message==="string"&&typeof h.enabled==="boolean"&&Number.isInteger(h.version)&&typeof h.saved_at==="string");
}
