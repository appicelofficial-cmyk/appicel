// Browser-only image preparation. Keep multipart requests below the hosting
// limit; the server still decodes, validates and strips metadata independently.
export const IMAGE_UPLOAD_LIMIT = 3_500_000;
export const IMAGE_INPUT_LIMIT = 8 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
const IMAGE_SIZE_ERROR = "画像を送信できるサイズに調整できませんでした。小さい画像で再度お試しください。";

export async function prepareImageUpload(file: Blob): Promise<Blob> {
  if (!file.size || file.size > IMAGE_INPUT_LIMIT) throw new Error("画像は8MB以下にしてください");
  if (file.size <= IMAGE_UPLOAD_LIMIT) return file;
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("JPEG・PNG・WebPのみ投稿できます");
  const source = URL.createObjectURL(file);
  const canvas = document.createElement("canvas");
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("正しい画像ファイルではありません"));
      img.src = source;
    });
    const {naturalWidth: width, naturalHeight: height} = image;
    if (!width || !height || width * height > MAX_PIXELS) throw new Error("画像の解像度が大きすぎます");
    const context = canvas.getContext("2d");
    if (!context) throw new Error(IMAGE_SIZE_ERROR);
    // JPEG has no alpha. WebP preserves transparency for large PNG/WebP inputs.
    const type = file.type === "image/jpeg" ? "image/jpeg" : "image/webp";
    let scale = Math.min(1, 3072 / Math.max(width, height));
    for (let step = 0; step < 5; step++) {
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.92, 0.82, 0.72]) {
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality));
        if (!blob) throw new Error(IMAGE_SIZE_ERROR);
        if (blob.size > 0 && blob.size <= IMAGE_UPLOAD_LIMIT) return blob;
      }
      scale *= 0.75;
    }
    throw new Error(IMAGE_SIZE_ERROR);
  } finally {
    URL.revokeObjectURL(source);
    canvas.width = canvas.height = 0;
  }
}

// Proxies may return plain text or HTML, including a 413 before our route runs.
// Never display that untrusted response body or a JSON parser exception.
type PostingResponse = { error?: string; code?: string; status?: string; url?: string; [key: string]: unknown };
export async function readPostingResponse(response: Response, fallback: string): Promise<PostingResponse> {
  if (response.status === 413) throw new Error("送信データが大きすぎます。画像を小さくして再度お試しください。");
  let result: unknown;
  try { result = await response.json(); } catch { throw new Error(fallback); }
  if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error(fallback);
  for (const field of ["error", "code", "status", "url"]) {
    const value = (result as Record<string, unknown>)[field];
    if (value !== undefined && typeof value !== "string") throw new Error(fallback);
  }
  return result as PostingResponse;
}

export async function uploadCellImage(file: Blob, fileName: string) {
  const prepared = await prepareImageUpload(file);
  const form = new FormData();
  const extension = prepared.type === "image/webp" ? "webp" : prepared.type === "image/jpeg" ? "jpg" : "png";
  form.append("file", prepared, prepared === file ? fileName : "prepared." + extension);
  const response = await fetch("/api/upload-cell-image", {method: "POST", body: form});
  const fallback = "画像アップロードに失敗しました";
  const result = await readPostingResponse(response, fallback);
  if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : fallback);
  if (typeof result.url !== "string" || !result.url) throw new Error(fallback);
  return result.url;
}
