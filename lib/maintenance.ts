/** Server-only admission control. public = new submissions/mutations; view = existing content. */
export function maintenanceResponse(kind: "public" | "orders" | "view" = "public") {
  const mode = process.env.APPICEL_MAINTENANCE_MODE || "normal";
  if (mode === "normal" || (mode === "orders" && (kind === "orders" || kind === "view"))) return null;
  return Response.json({ error: "メンテナンス中です。しばらくしてから再試行してください。", code: "maintenance" }, {
    status: 503, headers: { "Retry-After": "60", "Cache-Control": "no-store" },
  });
}
