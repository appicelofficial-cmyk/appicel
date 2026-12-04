import sharp from "sharp";
export const THUMBNAIL_MAX_BYTES = 256 * 1024;
export function videoThumbnailPath(videoPath: string) {
  if (!/^[0-9a-f-]{36}\/video\.mp4$/i.test(videoPath)) throw new Error("Invalid video path");
  return videoPath.replace(/video\.mp4$/, "thumbnail.jpg");
}
export async function normalizeVideoThumbnail(bytes: Buffer) {
  if (!bytes.length || bytes.length > THUMBNAIL_MAX_BYTES) throw new Error("Invalid thumbnail size");
  const image = sharp(bytes, { limitInputPixels: 640 * 640 });
  const metadata = await image.metadata();
  if (metadata.format !== "jpeg" || !metadata.width || !metadata.height || metadata.width > 640 || metadata.height > 640) throw new Error("Invalid thumbnail format");
  const result = await image.rotate().resize(640, 640, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 75 }).toBuffer();
  if (result.length > THUMBNAIL_MAX_BYTES) throw new Error("Invalid thumbnail size");
  return result;
}
