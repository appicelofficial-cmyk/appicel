export class BodyError extends Error {
  constructor(public status: number) {super("Invalid request body");}
}
// Bound bytes while reading, including chunked requests without Content-Length.
export async function boundedJson(request: Request, limit = 4096): Promise<Record<string, unknown>> {
  const declared = request.headers.get("content-length");
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > limit)) throw new BodyError(413);
  const reader = request.body?.getReader();
  if (!reader) throw new BodyError(400);
  const chunks: Uint8Array[] = []; let length = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {await reader.cancel(); throw new BodyError(413);}
      chunks.push(value);
    }
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new BodyError(400);
    return value;
  } catch (error) {throw error instanceof BodyError ? error : new BodyError(400);}
  finally {reader.releaseLock();}
}
