import {maintenanceResponse} from "../../../lib/maintenance";
import {sameOrigin} from "../../../lib/checkout-owner";
import {connectionHash, POSTING_UNAVAILABLE} from "../../../lib/posting-rate-limit";
import {MAX_DELETE_PASSWORD, verifyDeletePassword} from "../../../lib/delete-password";
import {BodyError, boundedJson} from "../../../lib/bounded-json";
import {NextResponse} from "next/server";
import {createClient} from "@supabase/supabase-js";

export const runtime = "nodejs";
const reply = (body: unknown, status = 200, headers = {}) => NextResponse.json(body,
  {status, headers: {"Cache-Control": "no-store", ...headers}});
const invalid = () => reply({error: "パスワードが正しくありません。"}, 401);

export async function POST(request: Request) {
  const maintenance = await maintenanceResponse("public");
  if (maintenance) return maintenance;
  if (!sameOrigin(request)) return reply({error: "送信元を確認できません。"}, 403);
  try {
    const {cellId, deletePassword} = await boundedJson(request);
    if (typeof cellId !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(cellId) ||
        typeof deletePassword !== "string" || !deletePassword.length || deletePassword.length > MAX_DELETE_PASSWORD) {
      return reply({error: "入力内容を確認してください。"}, 400);
    }
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw Error();
    const admin = createClient(url, key, {auth: {persistSession: false, autoRefreshToken: false}});
    const {ipHash} = connectionHash(request, key);
    const attempt = await admin.rpc("consume_user_delete_attempt", {p_ip_hash: ipHash, p_cell_id: cellId});
    const gate = attempt.data;
    if (attempt.error || !gate || typeof gate.allowed !== "boolean" || !Number.isInteger(gate.retry_after) ||
        (gate.allowed ? gate.retry_after !== 0 : gate.retry_after < 1 || gate.retry_after > 900)) throw Error();
    if (!gate.allowed) return reply({error: "現在この操作を受け付けられません。時間をおいて再度お試しください。"},
      429, {"Retry-After": String(gate.retry_after)});
    const saved = await admin.from("cell_delete_passwords").select("password_hash,salt").eq("cell_id", cellId).maybeSingle();
    if (saved.error) throw Error();
    if (!saved.data || !await verifyDeletePassword(deletePassword, saved.data.password_hash, saved.data.salt)) return invalid();
    const deleted = await admin.from("cells").delete().eq("id", cellId);
    if (deleted.error) throw Error();
    return reply({ok: true});
  } catch (error) {
    return error instanceof BodyError ? reply({error: "入力内容を確認してください。"}, error.status)
      : reply({error: POSTING_UNAVAILABLE}, 503);
  }
}
