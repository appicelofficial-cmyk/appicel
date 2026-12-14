// Shared browser/server limits. Counts are extended grapheme clusters, not UTF-16 units.
export const POST_TEXT_LIMITS = { author: 40, title: 60, normalBody: 1000, premiumBody: 2500, normalBytes: 8000, premiumBytes: 20000 } as const;
type Fields = { title: string; author: string; description: string };
type Input = { title?: unknown; author?: unknown; description?: unknown };
const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("en", {granularity:"grapheme"}) : null;
export function postTextBytes(value: string) {
  let size = 0;
  for (const char of value) { const point = char.codePointAt(0)!; size += point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4; }
  return size;
}
export function countPostCharacters(value: string): number | null {
  if (!segmenter) return null;
  return Array.from(segmenter.segment(value)).length;
}
export function analyzePostText(input: Input, premium: boolean) {
  const limits = {title:POST_TEXT_LIMITS.title, author:POST_TEXT_LIMITS.author, description:premium ? POST_TEXT_LIMITS.premiumBody : POST_TEXT_LIMITS.normalBody, bytes:premium ? POST_TEXT_LIMITS.premiumBytes : POST_TEXT_LIMITS.normalBytes};
  const fields: Fields = {title:"",author:"",description:""};
  let error = "";
  for (const key of ["title","author","description"] as const) {
    const raw = input[key];
    if (raw != null && typeof raw !== "string") { error = "入力内容を確認してください。"; continue; }
    fields[key] = (raw as string | null | undefined ?? "").replace(/\r\n?/g,"\n").normalize("NFC");
    // PostgreSQL text rejects NUL and unpaired UTF-16 surrogates.
    if (/\u0000|[\uD800-\uDFFF]/u.test(fields[key])) error = "入力内容を確認してください。";
  }
  const values = {title:fields.title.trim(),author:fields.author.trim() || "名無し",description:fields.description.trim()};
  const bytes = Math.max(Object.values(fields).reduce((n,s)=>n+postTextBytes(s),0),Object.values(values).reduce((n,s)=>n+postTextBytes(s),0));
  const counts: Record<keyof Fields, number | null> = {title:null,author:null,description:null};
  if (!error && !segmenter) error = "文字数を確認できません。ブラウザを更新して再度お試しください。";
  // Show useful counts for ordinary over-limit drafts too. Avoid segmenting
  // arbitrarily large rejected input; the independent byte cap still applies.
  if (!error && bytes <= 64000) {
    for (const key of ["title","author","description"] as const) counts[key] = countPostCharacters(fields[key]);
    if (counts.title! > limits.title) error = "タイトルは60文字以内で入力してください。";
    else if (counts.author! > limits.author) error = "投稿者名は40文字以内で入力してください。";
    else if (counts.description! > limits.description) error = "本文は" + limits.description + "文字以内で入力してください。";
  }
  if (!error && bytes > limits.bytes) error = "文字データの容量が上限を超えています。文章や絵文字を減らしてください。";
  return {limits,counts,bytes,values,error};
}
export function validatePostText(input: Input, premium: boolean) {
  const state = analyzePostText(input,premium);
  const error = state.error || (!state.values.title ? "タイトルを入力してください" : "");
  return {...state,error,ok:!error};
}
