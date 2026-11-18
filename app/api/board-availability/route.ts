import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error();
    const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await admin.rpc("board_availability");
    if (error || !data || !Array.isArray(data.cells) || !Array.isArray(data.holds)) throw new Error();
    // Explicit allowlist: never forward order IDs, hashes, or payloads.
    const coordinates = (rows: Record<string, unknown>[]) => rows.map(r => ({ x: r.x, y: r.y, expires_at: r.expires_at }));
    return NextResponse.json({ server_now: data.server_now, cells: coordinates(data.cells), holds: coordinates(data.holds), editors: coordinates(data.editors || []), slots: (data.slots || []).map((r: Record<string, unknown>) => ({ slot_id: r.slot_id, x: r.x, y: r.y })) }, { headers });
  } catch {
    return NextResponse.json({ error: "セルの空き状況を取得できません。" }, { status: 503, headers });
  }
}
