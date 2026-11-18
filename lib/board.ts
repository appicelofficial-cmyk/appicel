export type CoordinateExpiry = { x: number; y: number; expires_at: string };
export type Availability = { server_now: string; cells: CoordinateExpiry[]; holds: CoordinateExpiry[]; receivedAt: number; editors?: CoordinateExpiry[]; slots?: { slot_id: string; x: number; y: number }[] };
export function validCoordinate(x: unknown, y: unknown) {
  return Number.isInteger(x) && Number.isInteger(y) && Number(x) >= 0 && Number(x) < 32 && Number(y) >= 0 && Number(y) < 32;
}
export function parseAvailability(value: unknown, receivedAt: number): Availability {
  const v = value as Availability;
  if (!v || !Number.isFinite(Date.parse(v.server_now)) || !Array.isArray(v.cells) || !Array.isArray(v.holds) ||
    (v.editors !== undefined && !Array.isArray(v.editors)) || (v.slots !== undefined && !Array.isArray(v.slots)) ||
    (v.slots || []).some(r => !r || !validCoordinate(r.x,r.y) || typeof r.slot_id !== "string" || !/^[0-9a-f-]{36}$/i.test(r.slot_id)) ||
    [...v.cells, ...v.holds, ...(v.editors || [])].some(r => !r || !validCoordinate(r.x, r.y) || !Number.isFinite(Date.parse(r.expires_at)))) throw new Error("Invalid availability");
  return { server_now: v.server_now, cells: v.cells, holds: v.holds, receivedAt, editors: v.editors || [], slots: v.slots || [] };
}
export function liveCoordinates(rows: CoordinateExpiry[], now: number) {
  return rows.filter(r => validCoordinate(r.x, r.y) && Date.parse(r.expires_at) > now);
}
export function boardCounts(snapshot: Availability, now: number) {
  const dbNow = Date.parse(snapshot.server_now) + Math.max(0, now - snapshot.receivedAt);
  const used = new Set(liveCoordinates(snapshot.cells, dbNow).map(r => `${r.x},${r.y}`));
  const holds = new Set(liveCoordinates(snapshot.holds, dbNow).map(r => `${r.x},${r.y}`).filter(k => !used.has(k)));
  return { remaining: 1024 - used.size - holds.size, held: holds.size, dbNow };
}
export function clampBoardPosition(x: number, y: number, scale: number, width: number, height: number, boardSize: number) {
  const maxX = Math.max((boardSize * scale - width) / 2, 0);
  const maxY = Math.max((boardSize * scale - height) / 2, 0);
  return { x: Math.max(-maxX, Math.min(maxX, x)), y: Math.max(-maxY, Math.min(maxY, y)) };
}

export function initialBoardView(width: number, height: number, boardSize: number) {
  if (width <= 0 || height <= 0 || boardSize <= 0) return null;
  // Match origin/main's fitBoard formula; no added padding or native-size cap.
  return { scale: Math.min(width / boardSize, height / boardSize) * 0.96,
    position: { x: 0, y: 0 } };
}

// One initial fit, independent of data fetching. Subsequent resizes only clamp panning.
export function observeBoardViewport(
  container: HTMLElement,
  boardSize: number,
  onFit: (view: NonNullable<ReturnType<typeof initialBoardView>>) => void,
  onResize: () => void,
) {
  let disposed = false, fitted = false, assetsReady = false, frame = 0;
  let lastWidth = 0, lastHeight = 0, stableFrames = 0;
  const schedule = () => { if (!disposed && !fitted && assetsReady && !frame) frame = requestAnimationFrame(measure); };
  const measure = () => {
    frame = 0;
    if (disposed || fitted || !assetsReady) return;
    const style = getComputedStyle(container);
    const width = container.clientWidth, height = container.clientHeight;
    // Do not accept an unstyled or collapsed viewport while CSS is loading/rebuilding.
    if (style.display !== "flex" || style.overflow !== "hidden" || width <= 0 || height <= 0) {
      stableFrames = 0; schedule(); return;
    }
    stableFrames = width === lastWidth && height === lastHeight ? stableFrames + 1 : 1;
    lastWidth = width; lastHeight = height;
    if (stableFrames < 2) { schedule(); return; }
    const view = initialBoardView(width, height, boardSize);
    if (view) { fitted = true; onFit(view); }
  };
  const resize = () => {
    if (disposed) return;
    if (fitted) onResize();
    else { stableFrames = 0; schedule(); }
  };
  const ready = () => {
    Promise.resolve(document.fonts?.ready).then(() => {
      if (disposed) return;
      assetsReady = true; schedule();
    });
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  window.addEventListener("resize", resize);
  if (document.readyState === "complete") ready();
  else window.addEventListener("load", ready, { once: true });
  return () => {
    disposed = true; observer.disconnect();
    if (frame) cancelAnimationFrame(frame);
    window.removeEventListener("resize", resize);
    window.removeEventListener("load", ready);
  };
}
