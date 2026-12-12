import { catalogRows } from "./i18n-catalog";
export const LANGUAGES = [
 {code:"ja",label:"日本語",target:"JA"}, {code:"en",label:"English",target:"EN-US"},
 {code:"zh-Hans",label:"简体中文",target:"ZH-HANS"}, {code:"zh-Hant",label:"繁體中文",target:"ZH-HANT"},
 {code:"ko",label:"한국어",target:"KO"}, {code:"es",label:"Español",target:"ES"},
 {code:"fr",label:"Français",target:"FR"}, {code:"de",label:"Deutsch",target:"DE"}, {code:"pt",label:"Português",target:"PT-BR"},
 {code:"id",label:"Bahasa Indonesia",target:"ID"}, {code:"ru",label:"Русский",target:"RU"},
 {code:"vi",label:"Tiếng Việt",target:"VI"}, {code:"th",label:"ไทย",target:"TH"},
 {code:"it",label:"Italiano",target:"IT"}, {code:"ar",label:"العربية",target:"AR"},
 {code:"el",label:"Ελληνικά",target:"EL"}, {code:"pl",label:"Polski",target:"PL"}, {code:"fa",label:"فارسی",target:"FA"},
] as const;
export type Locale = typeof LANGUAGES[number]["code"];
export function localeDirection(locale:Locale):"rtl"|"ltr" { return locale==="ar"||locale==="fa"?"rtl":"ltr"; }
export function isLocale(value: unknown): value is Locale { return LANGUAGES.some(l=>l.code===value); }
export type Values = Record<string,string|number>;
const rows = new Map(catalogRows.map(row=>[row[0],row]));
const aliases = new Map<string,string>();
function alias(key:string,source:string) { for(const text of source.split("\n").map(s=>s.trim()).filter(Boolean)) aliases.set(text,key); }
alias("決済が完了し、投稿が反映されました。","決済が完了しました。セルを反映しました。");
alias("このセルは投稿済み、または決済手続き中です。","決済手続き中です。");
alias("コメント欄はオフです","このセルはコメント欄がオフです\nこのセルはコメント欄がオフです。");
alias("コメントは最大100件までです","コメントは最大100件までです。");
alias("入力内容を保持しています。別の空きセルを選んでください。","ほかのユーザーが編集中です。入力を保持して別の空きセルを選べます。");
alias("本文を入力してください","本文を入力してください。");
alias("無料通常1日セルは1人1日3回までです","無料通常1日セルは1人1日3回までです。");
alias("動画はプレミアム投稿限定です。","動画はプレミアム限定・アップロード済みの1本だけ添付できます。");
alias("パスワードが正しくありません。","管理者パスワードが違います。\n削除用パスワードが違います");
alias("入力内容を確認してください。",`送信データを読み取れませんでした。
送信データが正しくありません。
セル情報または管理者パスワードの入力が正しくありません。
投稿が正しくありません。
送信元を確認できません。
操作が正しくありません。
セルの座標が正しくありません。
プランが正しくありません
削除用パスワードは12〜128文字にしてください
viewer_id がありません
セルまたは決済リクエストが正しくありません。
無料プランは決済不要です
投稿データを読み取れませんでした。
投稿データが正しくありません。
投稿者またはセルの情報が正しくありません。再読み込みしてください。
名前と本文を正しい文字列で入力してください。
名前は10文字、本文は150文字以内で入力してください。
決済情報が正しくありません。
署名を確認できません。
許可されていない送信元です
このセルには削除用パスワードが設定されていません`);
alias("現在この操作を受け付けられません。時間をおいて再度お試しください。",`時間をおいて
有料プランはStripe決済実装後に利用できます
現在削除できません。時間をおいてお試しください。
現在コメントを投稿できません。時間をおいてお試しください。
このセルは削除されたか、存在しません。
再生できる動画がありません。
掲載が終了しました。
同じ接続元で決済中のセルが多くなっています。しばらくお待ちください。
決済中のセルがあります。先に再開またはキャンセルしてください。
この決済は終了しています。決済状況を確認してください。`);
alias("このMP4はそのまま投稿できません。H.264・AACまたは音声なし、20MB以下・60秒以内のMP4を選んでください。",`動画は60秒以内にしてください。
AAC音声のMP4を選んでください。
AAC-LC音声のMP4を選んでください。
分割MP4は使用できません。通常のMP4に書き出してください。
H.264映像・AAC音声のMP4を選んでください。
H.264 Baseline/Main/HighのMP4を選んでください。
動画は映像1トラック・音声最大1トラックにしてください。
動画は約20MB以下にしてください。
MP4メタデータが大きすぎます。
通常のMP4形式を選んでください。
MP4を確認できません。
現在はMP4形式のみ投稿できます。H.264のMP4を選んでください。
動画は20MB以下にしてください。
動画の先頭フレームを取得できません。
動画の先頭フレームを読み込めません。別のMP4を選んでください。
先頭フレームの画像を作成できません。
動画情報を確認できません。別のMP4を選んでください。
このブラウザで読み込めるMP4を選んでください。
現在はMP4形式のみ投稿できます。
動画情報が正しくありません。
動画の形式・容量を確認できません。選び直してください。
サムネイルが大きすぎます。
サムネイルの形式・容量が正しくありません。
正しいJPEGサムネイルを作成できません。`);
alias("画像は8MB以下にしてください",`画像ファイルがありません
正しい画像ファイルではありません
JPEG・PNG・WebPのみ投稿できます
画像サイズを確認できません
画像の解像度が大きすぎます
対応していない画像形式です`);
alias("操作を完了できません。接続を確認して再度お試しください。",`動画を確認できません。
決済結果の確認に失敗しました。ページを更新して確認してください。
決済状況を確認できません。
まだ解除できません。Stripeの決済状態を確認してから再度お試しください。
削除できませんでした。時間をおいてお試しください。
削除結果を確認できませんでした。接続を確認し、画面を再読み込みしてください。
削除できませんでした
投稿に失敗しました。時間をおいてお試しください。
通信に失敗しました。接続を確認して再度お試しください。
空き状況を確認できません。再読み込みしてください。
投稿情報を読み込み中です。少し待ってから再確認してください。
画像アップロードに失敗しました
編集の準備を確認できません。再度お試しください。
前の決済を確認・キャンセルしてから別のセルを選択してください。
動画を送信できません。
投稿に失敗しました
決済ページを開けませんでした
投稿処理に失敗しました
残りセル数を取得できません。再読み込みしてください。
決済状況を取得できません。再確認してください。
編集状態を確認できません
動画を読み込めません。
動画を読み込めません。再生ボタンから再試行してください。
動画の準備を中止しました。
動画の準備に失敗しました。
サムネイルを保存できません。
動画の準備を確認できません。入力を保持しています。
削除に失敗しました。時間をおいてお試しください。
セルの空き状況を取得できません。
動画を読み込めません。再度お試しください。
投稿フォームを開き直してください。
この動画のサムネイルは変更できません。
サムネイルを保存できません。入力を保持して再度お試しください。
動画の準備を完了できません。入力を保持して再度お試しください。
決済状況を確認できません。時間をおいて再確認してください。
決済の準備をやり直してください。
動画とサムネイルの準備完了後に再試行してください。
動画を再準備してください。入力内容は保持しています。
決済状況を確認中です。決済中セルの確認から再開してください。
接続情報を確認できません。時間をおいてお試しください。
通信に失敗しました。時間をおいてお試しください。
編集状態を確認できません。
決済状況の確認を再試行してください。
決済の反映を再試行します。
Supabase管理者キーが設定されていません
削除に失敗しました`);
const escape = (value:string)=>value.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
const patterns = catalogRows.filter(row=>row[0].includes("{")).map(row=>{
 const names:string[]=[];
 const parts=row[0].split(/(\{\w+\})/g).map(part=>/^\{\w+\}$/.test(part)?(names.push(part.slice(1,-1)),"([\\s\\S]+?)"):escape(part));
 return {row,names,pattern:new RegExp("^"+parts.join("")+"$")};
});
export function translateUi(locale:Locale,value:unknown,values:Values={}):string {
 if(value===null||value===undefined||value===false) return "";
 const source=String(value), interpolate=(text:string,args:Values)=>text.replace(/\{(\w+)\}/g,(all,key)=>key in args?String(args[key]):all);
 if(locale==="ja")return interpolate(source,values);
 const price=/^([\d,]+)円$/.exec(interpolate(source,values));
 if(price)return new Intl.NumberFormat(locale,{style:"currency",currency:"JPY",currencyDisplay:"code",maximumFractionDigits:0}).format(Number(price[1].replaceAll(",","")));
 const column=LANGUAGES.findIndex(l=>l.code===locale);
 const row=rows.get(aliases.get(source)||source);
 if(row)return interpolate(row[column]||row[1],values);
 for(const item of patterns){const match=item.pattern.exec(source);if(match)return interpolate(item.row[column]||item.row[1],Object.fromEntries(item.names.map((name,i)=>[name,name==="name"&&match[i+1]==="名無し"?translateUi(locale,"名無し"):match[i+1]])));}
 // Keep numeric limits in server throttling responses visible in every language.
 const retry=source.match(/(\d+)秒後/);
 if(retry)return translateUi(locale,"現在この操作を受け付けられません。時間をおいて再度お試しください。")+` (${retry[1]}s)`;
 return source;
}
