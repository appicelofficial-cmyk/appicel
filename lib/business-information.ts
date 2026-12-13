// Populate only with information supplied and approved by the operator.
export const businessInformation={
 seller:"",operator:"",address:"",phone:"",email:"",supportHours:"",effectiveDate:"",
 overseasDataHandling:"",retentionDetails:"",
};
export function businessField(marker:string){
 if(marker.includes("外国への提供"))return businessInformation.overseasDataHandling;
 if(marker.includes("保存期間または決定基準"))return businessInformation.retentionDetails;
 if(marker.includes("メールアドレス"))return businessInformation.email;
 if(marker.includes("電話番号"))return businessInformation.phone;
 if(marker.includes("住所"))return businessInformation.address;
 if(marker.includes("曜日・時間"))return businessInformation.supportHours;
 if(marker.includes("公開日"))return businessInformation.effectiveDate;
 if(marker==="【氏名】")return businessInformation.operator;
 if(marker.includes("氏名")||marker.includes("運営者名"))return businessInformation.seller;
 return "";
}
