import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

function cookieName(request: Request) {
  return new URL(request.url).protocol === "https:" ? "__Host-appicel_checkout_owner" : "appicel_checkout_owner";
}
function secret() {
  const key = process.env.CHECKOUT_OWNER_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Owner signing unavailable");
  return key;
}
function mac(value: string) {
  return createHmac("sha256", secret()).update(`appicel:checkout-owner:${value}`).digest("hex");
}
export function checkoutOwner(request: Request): string | null {
  const COOKIE = cookieName(request);
  const cookie = request.headers.get("cookie")?.split(";").map(v => v.trim()).find(v => v.startsWith(`${COOKIE}=`));
  const value = cookie?.slice(COOKIE.length + 1) || "";
  const [nonce, signature] = value.split(".");
  if (!/^[0-9a-f]{64}$/.test(nonce || "") || !/^[0-9a-f]{64}$/.test(signature || "")) return null;
  if (!timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(mac(nonce), "hex"))) return null;
  return mac(`hash:${nonce}`);
}
export function sameOrigin(request: Request) {
  return request.headers.get("origin") === new URL(request.url).origin;
}
export function initializeCheckoutOwner(request: Request) {
  const response = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  if (!checkoutOwner(request)) {
    const nonce = randomBytes(32).toString("hex");
    response.cookies.set(cookieName(request), `${nonce}.${mac(nonce)}`, {
      httpOnly: true, sameSite: "lax", secure: new URL(request.url).protocol === "https:",
      path: "/", maxAge: 30 * 24 * 60 * 60,
    });
  }
  return response;
}
