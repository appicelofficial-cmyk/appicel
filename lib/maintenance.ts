/** Server-only admission control. Unset preserves published behavior. */
export function maintenanceResponse(kind: "public" | "orders" = "public") {
  const mode = process.env.APPICEL_MAINTENANCE_MODE || "normal";
  if (mode === "normal" || (mode === "orders" && kind === "orders")) return null;
  return Response.json({ error: "メンテナンス中です。しばらくしてから再試行してください。", code: "maintenance" }, {
    status: 503, headers: { "Retry-After": "60", "Cache-Control": "no-store" },
  });
}
