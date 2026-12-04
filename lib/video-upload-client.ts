import { supabase } from "./supabase";
import { VIDEO_BUCKET, VIDEO_MAX_SECONDS, videoFileError } from "./video-policy";
import { extractFirstVideoFrame } from "./video-thumbnail-client";
export async function inspectLocalVideo(file: File) {
  const error = videoFileError(file); if (error) throw new Error(error);
  return new Promise<void>((resolve, reject) => {
    const video = document.createElement("video"), url = URL.createObjectURL(file);
    let finished = false;
    const finish = (error?: string) => {
      if (finished) return; finished = true; video.onloadedmetadata = null; video.onerror = null;
      clearTimeout(timer); video.removeAttribute("src"); video.load(); URL.revokeObjectURL(url);
      if (error) reject(new Error(error)); else resolve();
    };
    const timer = setTimeout(() => finish("動画情報を確認できません。別のMP4を選んでください。"), 15000);
    video.preload = "metadata";
    video.onloadedmetadata = () => finish(!Number.isFinite(video.duration) || video.duration <= 0 || video.duration > VIDEO_MAX_SECONDS ? "動画は60秒以内にしてください。" : undefined);
    video.onerror = () => finish("このブラウザで読み込めるMP4を選んでください。");
    video.src = url;
  });
}
export type VideoUploadDraft = { file: File; requestId: string; id?: string; path?: string; token?: string; uploaded?: boolean; ready?: boolean; thumbnail?: Blob; thumbnailUploaded?: boolean; cancelled?: boolean; uploadUncertain?: boolean };
export async function uploadPostVideo(draft: VideoUploadDraft, planId: string, progress: (status: string) => void = () => {}) {
  const fileError = videoFileError(draft.file);
  if (fileError) throw new Error(fileError);
  const send = async (body: object) => {
    if (draft.cancelled) throw new Error("動画の準備を中止しました。");
    const r = await fetch("/api/cell-video-upload", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, planId }) });
    const data = await r.json(); if (!r.ok) throw new Error(data.error || "動画の準備に失敗しました。"); return data;
  };
  if (!draft.id) {
    const result = await send({ action: "issue", requestId: draft.requestId, name: draft.file.name, type: draft.file.type, size: draft.file.size });
    Object.assign(draft, { id: result.id, path: result.path, token: result.token });
  }
  try {
  if (!draft.uploaded) {
    progress("動画を送信中…");
    const { error } = await supabase.storage.from(VIDEO_BUCKET).uploadToSignedUrl(draft.path!, draft.token!, draft.file, { contentType: "video/mp4", upsert: false });
    if (error) {
      // Verify even after a lost upload response; never overwrite the immutable object.
      draft.uploadUncertain = true;
    }
    draft.uploaded = true;
  }
  if (!draft.thumbnailUploaded) {
    progress("先頭フレームの画像を生成・保存中…");
    draft.thumbnail ||= await extractFirstVideoFrame(draft.file);
    const form = new FormData(); form.append("id", draft.id!); form.append("file", draft.thumbnail, "thumbnail.jpg");
    const response = await fetch("/api/cell-video-thumbnail", { method: "POST", body: form });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "サムネイルを保存できません。");
    draft.thumbnailUploaded = true;
  }
  if (!draft.ready) {
    const result = await send({ action: "complete", id: draft.id });
    if (result.ready !== true) throw new Error("動画の準備を確認できません。入力を保持しています。");
    draft.ready = true;
  }
  draft.uploadUncertain = false;
  progress("動画とサムネイルの準備ができました。");
  return draft.id!;
  } catch (error) {
    if (draft.uploadUncertain && !draft.ready) draft.uploaded = false;
    throw error;
  }
}
