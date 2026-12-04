export const VIDEO_BUCKET = "cell-videos";
export const VIDEO_MAX_BYTES = 20_000_000;
export const VIDEO_MAX_SECONDS = 60;
export const VIDEO_ACCEPT = "video/mp4,.mp4";
export const VIDEO_HELP = "MP4（H.264・AACまたは音声なし）、20MB以下・60秒以内・1本。盤面には添付画像1枚目を表示します。";
export const isVideoId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
export function videoFileError(file: { size: number; type: string; name: string }) {
  if ((file.type !== "video/mp4" && file.type !== "") || typeof file.name !== "string" || !/\.mp4$/i.test(file.name)) return "現在はMP4形式のみ投稿できます。H.264のMP4を選んでください。";
  if (!Number.isSafeInteger(file.size) || file.size <= 0 || file.size > VIDEO_MAX_BYTES) return "動画は20MB以下にしてください。";
  return null;
}
