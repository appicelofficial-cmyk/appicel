"use client";
import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../../lib/language-client";
export default function CellVideo({ cellId }: { cellId: string }) {
  const { t } = useLanguage();
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [thumbnail, setThumbnail] = useState(true);
  const [ready, setReady] = useState(false);
  const started = useRef(false);
  const player = useRef<HTMLVideoElement>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => { request.current?.abort(); }, []);
  useEffect(() => {
    const element = player.current;
    return () => { if (element) { element.pause(); element.removeAttribute("src"); element.load(); } };
  }, [url]);
  async function play() {
    if (busy || url) return;
    setBusy(true); setError("");
    request.current = new AbortController();
    try {
      const response = await fetch("/api/cell-video", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cellId }), signal: request.current.signal });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "動画を読み込めません。");
      setUrl(result.url);
    } catch (e) { if (!request.current.signal.aborted) setError(e instanceof Error ? e.message : "動画を読み込めません。"); }
    finally { setBusy(false); }
  }
  return (
    <section className="pointer-events-none absolute inset-0 z-10 grid place-items-center overflow-hidden rounded-lg" aria-label={t("投稿動画")}>
      {url && (
        <video
          ref={player}
          src={url}
          controls={ready}
          playsInline
          preload="auto"
          className={`pointer-events-auto absolute inset-0 h-full w-full bg-black object-contain ${ready ? "" : "invisible"}`}
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onLoadedMetadata={() => {
            if (!started.current) {
              started.current = true;
              void player.current?.play().catch(() => setError("プレーヤーの再生ボタンを押してください。"));
            }
          }}
          onCanPlay={() => setReady(true)}
          onError={() => {
            setUrl(null);
            setReady(false); started.current = false;
            setError("動画を読み込めません。再生ボタンから再試行してください。");
          }}
        />
      )}
      {!ready && <>
        {thumbnail && <img
          src={`/api/cell-video-thumbnail?cellId=${encodeURIComponent(cellId)}`}
          alt={t("動画の先頭フレーム")}
          draggable={false}
          onError={() => setThumbnail(false)}
          className="absolute inset-0 h-full w-full bg-black object-contain"
        />}
        <button
          type="button"
          aria-label={t("動画を再生")}
          disabled={busy || Boolean(url)}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={play}
          style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%, -50%)", width: 56, height: 56 }}
          className="pointer-events-auto grid place-items-center rounded-full bg-black/75 text-xl text-white hover:bg-black focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white disabled:opacity-75"
        >
          <span aria-hidden="true">{busy || url ? "…" : "▶"}</span>
        </button>
        <div
          data-testid="video-initial-controls"
          dir="ltr"
          aria-label={t("動画の操作バー")}
          style={{ position: "absolute", left: 0, right: 0, bottom: 0, zIndex: 2, display: "flex", alignItems: "center", gap: 12, padding: "32px 12px 12px", background: "linear-gradient(to top, rgba(0,0,0,.95), rgba(0,0,0,.7) 60%, transparent)" }}
          className="pointer-events-auto absolute inset-x-0 bottom-0 flex items-center gap-3 bg-gradient-to-t from-black via-black/85 to-transparent px-3 pb-3 pt-8 text-white"
          onPointerDown={event => event.stopPropagation()}
          onClick={event => event.stopPropagation()}
        >
          <button type="button" aria-label={t("操作バーから動画を再生")} disabled={busy || Boolean(url)} onClick={play} className="rounded px-1 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-50">▶</button>
          <span className="whitespace-nowrap text-xs tabular-nums" aria-label={t("再生時間は準備後に表示")}>0:00 / --:--</span>
          <input type="range" aria-label={t("再生位置（準備中）")} disabled min="0" max="100" value="0" readOnly className="min-w-0 flex-1 accent-white opacity-40" />
          <button type="button" disabled aria-label={t("音量（準備中）")} className="opacity-40">♪</button>
          <button type="button" disabled aria-label={t("全画面（準備中）")} className="opacity-40">⛶</button>
        </div>
      </>}
      {error && <p role="alert" className="absolute top-2 mx-2 rounded bg-black/85 px-2 py-1 text-sm text-white">{t(error)}</p>}
    </section>
  );
}
