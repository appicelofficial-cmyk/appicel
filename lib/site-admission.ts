export type AdmissionHistory={paused:boolean;version:number;changed_at:string};
export type AdmissionState={paused:boolean;version:number;updated_at:string;history:AdmissionHistory[]};
export type MaintenanceMode="normal"|"orders"|"all"|"invalid";
export type AdmissionView=AdmissionState&{environmentMode:MaintenanceMode;effectivePaused:boolean};
const version=(n:unknown):n is number=>Number.isInteger(n)&&Number(n)>=0&&Number(n)<=2147483647;
const date=(s:unknown):s is string=>typeof s==="string"&&s.length<64&&Number.isFinite(Date.parse(s));
export function admissionState(value:unknown):AdmissionState{
 const s=value as AdmissionState;
 if(!s||typeof s.paused!=="boolean"||!version(s.version)||!date(s.updated_at)||!Array.isArray(s.history)||s.history.length>10)throw Error("Invalid admission state");
 const history=s.history.map(h=>{if(!h||typeof h.paused!=="boolean"||!version(h.version)||h.version<1||!date(h.changed_at))throw Error("Invalid admission history");return{paused:h.paused,version:h.version,changed_at:h.changed_at};});
 return{paused:s.paused,version:s.version,updated_at:s.updated_at,history};
}
export function admissionView(value:unknown):AdmissionView{
 const s=value as AdmissionView,state=admissionState(value);
 if(!["normal","orders","all","invalid"].includes(s.environmentMode)||typeof s.effectivePaused!=="boolean"||s.effectivePaused!==(state.paused||s.environmentMode!=="normal"))throw Error("Invalid effective state");
 return{...state,environmentMode:s.environmentMode,effectivePaused:s.effectivePaused};
}
