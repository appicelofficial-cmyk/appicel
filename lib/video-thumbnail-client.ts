// Local File only: never request a remote video just to display its thumbnail.
export async function extractFirstVideoFrame(file: Blob): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video"), source = URL.createObjectURL(file);
    let finished = false;
    const finish = (image?: Blob, error?: string) => {
      if (finished) return; finished = true;
      clearTimeout(timer); video.onloadeddata = null; video.onerror = null;
      video.removeAttribute("src"); video.load(); URL.revokeObjectURL(source);
      if (image) resolve(image); else reject(new Error(error || "動画の先頭フレームを取得できません。"));
    };
    const timer = setTimeout(() => finish(undefined, "動画の先頭フレームを読み込めません。別のMP4を選んでください。"), 20000);
    video.muted = true; video.playsInline = true; video.preload = "auto";
    video.onloadeddata = () => {
      try {
        if (!video.videoWidth || !video.videoHeight || video.readyState < 2) throw new Error();
        const ratio = Math.min(1, 640 / video.videoWidth, 640 / video.videoHeight);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(video.videoWidth * ratio));
        canvas.height = Math.max(1, Math.round(video.videoHeight * ratio));
        const context = canvas.getContext("2d"); if (!context) throw new Error();
        // loadeddata at the initial currentTime=0 is the first displayable decoded frame.
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(blob => {
          if (blob && blob.size > 0 && blob.size <= 256 * 1024) finish(blob);
          else finish(undefined, "先頭フレームの画像を作成できません。");
        }, "image/jpeg", 0.75);
      } catch { finish(); }
    };
    video.onerror = () => finish();
    video.src = source;
  });
}
