import { VIDEO_MAX_BYTES, VIDEO_MAX_SECONDS } from "./video-policy";

// Inspect bounded metadata ranges only. Never download/forward the movie body through an API.
const MAX_METADATA = 512 * 1024;
type Box = { type: string; start: number; end: number; body: number };
function boxes(b: Buffer, start = 0, end = b.length): Box[] {
  const result: Box[] = [];
  while (start < end) {
    if (start + 8 > end || result.length >= 1024) throw new Error("Invalid MP4 boxes");
    const size = b.readUInt32BE(start);
    if (size < 8 || start + size > end) throw new Error("Unsupported MP4 box");
    result.push({ type: b.toString("ascii", start + 4, start + 8), start, end: start + size, body: start + 8 });
    start += size;
  }
  return result;
}
function child(b: Buffer, parent: Box, name: string) {
  const found = boxes(b, parent.body, parent.end).filter(x => x.type === name);
  if (found.length !== 1) throw new Error("Missing MP4 metadata");
  return found[0];
}
function duration(b: Buffer, box: Box) {
  const version = b[box.body];
  if (version !== 0 && version !== 1) throw new Error("Unsupported MP4 version");
  const offset = box.body + (version === 1 ? 20 : 12);
  if (offset + (version === 1 ? 12 : 8) > box.end) throw new Error("Truncated MP4 duration");
  const scale = b.readUInt32BE(offset);
  const ticks = version === 1 ? Number(b.readBigUInt64BE(offset + 4)) : b.readUInt32BE(offset + 4);
  const seconds = ticks / scale;
  if (!scale || !Number.isFinite(seconds) || seconds <= 0 || seconds > VIDEO_MAX_SECONDS) throw new Error("動画は60秒以内にしてください。");
  return { seconds, scale };
}
function aacConfiguration(b: Buffer, esds: Box) {
  const descriptor = (offset: number, end: number, expected: number) => {
    if (offset >= end || b[offset++] !== expected) throw new Error("Invalid audio descriptor");
    let size = 0, count = 0, byte: number;
    do {
      if (offset >= end || ++count > 4) throw new Error("Invalid audio length");
      byte = b[offset++]; size = size * 128 + (byte & 127);
    } while (byte & 128);
    if (offset + size > end) throw new Error("Truncated audio descriptor");
    return { body: offset, end: offset + size };
  };
  const es = descriptor(esds.body + 4, esds.end, 3);
  if (es.body + 3 > es.end) throw new Error("Truncated audio stream");
  const flags = b[es.body + 2]; let offset = es.body + 3;
  if (flags & 128) offset += 2;
  if (flags & 64) { if (offset >= es.end) throw new Error(); offset += 1 + b[offset]; }
  if (flags & 32) offset += 2;
  const decoder = descriptor(offset, es.end, 4);
  if (decoder.body + 13 > decoder.end || b[decoder.body] !== 0x40 || (b[decoder.body + 1] >> 2) !== 5) throw new Error("AAC音声のMP4を選んでください。");
  const config = descriptor(decoder.body + 13, decoder.end, 5);
  if (config.body + 2 > config.end || (b[config.body] >> 3) !== 2) throw new Error("AAC-LC音声のMP4を選んでください。");
}
export function inspectMovie(b: Buffer) {
  const root = boxes(b);
  if (root.length !== 1 || root[0].type !== "moov") throw new Error("Invalid movie metadata");
  const moov = root[0], children = boxes(b, moov.body, moov.end);
  if (children.some(x => x.type === "mvex")) throw new Error("分割MP4は使用できません。通常のMP4に書き出してください。");
  const movie = duration(b, child(b, moov, "mvhd"));
  let videos = 0, audios = 0;
  for (const track of children.filter(x => x.type === "trak")) {
    const mdia = child(b, track, "mdia"), handler = child(b, mdia, "hdlr");
    if (handler.body + 12 > handler.end) throw new Error("Invalid handler");
    const kind = b.toString("ascii", handler.body + 8, handler.body + 12);
    if (kind === "meta") {
      const descriptions = child(b, child(b, child(b, mdia, "minf"), "stbl"), "stsd");
      if (descriptions.body + 8 <= descriptions.end && b.readUInt32BE(descriptions.body + 4) === 1) {
        const samples = boxes(b, descriptions.body + 8, descriptions.end);
        if (samples.length === 1 && samples[0].type === "mett") continue;
      }
    }
    if (kind !== "vide" && kind !== "soun") throw new Error("Unsupported track");
    const time = duration(b, child(b, mdia, "mdhd"));
    const stbl = child(b, child(b, mdia, "minf"), "stbl");
    const stsd = child(b, stbl, "stsd");
    if (stsd.body + 8 > stsd.end || b.readUInt32BE(stsd.body + 4) !== 1) throw new Error("Unsupported sample descriptions");
    const samples = boxes(b, stsd.body + 8, stsd.end);
    if (samples.length !== 1 || samples[0].type !== (kind === "vide" ? "avc1" : "mp4a")) throw new Error("H.264映像・AAC音声のMP4を選んでください。");
    const sample = samples[0];
    if (kind === "vide") {
      if (sample.body + 78 > sample.end) throw new Error("Invalid H.264 sample");
      const config = boxes(b, sample.body + 78, sample.end).find(x => x.type === "avcC");
      if (!config || config.body + 7 > config.end || b[config.body] !== 1 || ![66, 77, 100].includes(b[config.body + 1])) throw new Error("H.264 Baseline/Main/HighのMP4を選んでください。");
      videos++;
    } else {
      if (sample.body + 28 > sample.end) throw new Error("Invalid audio sample");
      const config = boxes(b, sample.body + 28, sample.end).find(x => x.type === "esds");
      if (!config) throw new Error("Invalid AAC configuration");
      aacConfiguration(b, config);
      audios++;
    }
    const stts = child(b, stbl, "stts");
    if (stts.body + 8 > stts.end) throw new Error("Invalid sample times");
    const count = b.readUInt32BE(stts.body + 4);
    if (!count || count > 60000 || stts.body + 8 + count * 8 !== stts.end) throw new Error("Invalid sample table");
    let ticks = 0;
    for (let i = 0; i < count; i++) ticks += b.readUInt32BE(stts.body + 8 + i * 8) * b.readUInt32BE(stts.body + 12 + i * 8);
    if (!ticks || ticks / time.scale > VIDEO_MAX_SECONDS || !Number.isSafeInteger(ticks)) throw new Error("動画は60秒以内にしてください。");
  }
  if (videos !== 1 || audios > 1) throw new Error("動画は映像1トラック・音声最大1トラックにしてください。");
  return { duration: movie.seconds, codec: "h264" as const };
}

export async function inspectStoredVideo(url: string, size: number, fetcher = fetch) {
  if (!Number.isSafeInteger(size) || size <= 0 || size > VIDEO_MAX_BYTES) throw new Error("動画は約20MB以下にしてください。");
  let budget = MAX_METADATA + 2048;
  const read = async (start: number, length: number) => {
    if (length <= 0 || length > budget || start + length > size) throw new Error("MP4メタデータが大きすぎます。");
    budget -= length;
    const response = await fetcher(url, { headers: { Range: `bytes=${start}-${start + length - 1}` }, cache: "no-store", signal: AbortSignal.timeout(10000) });
    const reader = response.body?.getReader();
    if (!reader) throw new Error("動画を確認できません。");
    try {
      if (response.status !== 206 || response.headers.get("content-range") !== `bytes ${start}-${start + length - 1}/${size}`) throw new Error("Range access required");
      const chunks: Uint8Array[] = []; let total = 0;
      while (true) {
        const part = await reader.read(); if (part.done) break;
        total += part.value.length;
        if (total > length) throw new Error("Unexpected response size");
        chunks.push(part.value);
      }
      if (total !== length) throw new Error("Truncated response");
      return Buffer.concat(chunks);
    } finally { await reader.cancel().catch(() => {}); }
  };
  let offset = 0, movie: Buffer | null = null, ftyp = false;
  for (let i = 0; offset < size && i < 64; i++) {
    const header = await read(offset, 8);
    const type = header.toString("ascii", 4, 8);
    let length = header.readUInt32BE(0);
    if (type === "mdat" && length === 1) {
      // Some phone cameras use a 64-bit length even for small recordings.
      const extendedLength = (await read(offset + 8, 8)).readBigUInt64BE(0);
      if (extendedLength < BigInt(16) || extendedLength > BigInt(size - offset)) {
        throw new Error("通常のMP4形式を選んでください。");
      }
      length = Number(extendedLength);
    }
    if (length < 8 || offset + length > size) throw new Error("通常のMP4形式を選んでください。");
    if (type === "ftyp") {
      if (offset !== 0 || length > 256 || length < 16) throw new Error("Invalid MP4 header");
      const brands = (await read(offset + 8, length - 8)).toString("ascii");
      if (!/isom|iso2|mp41|mp42|avc1/.test(brands)) throw new Error("Unsupported MP4 brand");
      ftyp = true;
    } else if (type === "moov") {
      if (movie || length > MAX_METADATA) throw new Error("MP4メタデータが大きすぎます。");
      movie = Buffer.concat([header, await read(offset + 8, length - 8)]);
    } else if (type === "uuid" && length >= 24) {
      // Skip optional vendor metadata without reading its payload.
    } else if (!["mdat", "free", "skip", "wide"].includes(type)) throw new Error("Unsupported MP4 layout");
    offset += length;
  }
  if (offset !== size || !ftyp || !movie) throw new Error("MP4を確認できません。");
  return inspectMovie(movie);
}
