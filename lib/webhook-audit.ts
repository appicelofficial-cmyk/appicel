// Only fixed labels and Stripe event IDs may enter this sandbox-only log.
export function settlementOutcome(result: Record<string, unknown>): string {
  if (result.already_processed === true) return "already_processed";
  if (result.status === "paid" && result.cell_id != null) return "finalized_now";
  if (result.status === "paid") return "paid_origin_unknown";
  if (result.status === "cell_taken_refunded") return "refunded_origin_unknown";
  return "outcome_unknown";
}

export function webhookAudit(eventId: string, outcome: string, httpStatus: number) {
  if (process.env.APPICEL_ISOLATED_SANDBOX !== "1") return;
  if (!/^evt_[A-Za-z0-9]{1,200}$/.test(eventId)) return;
  if (!["already_processed", "finalized_now", "paid_origin_unknown", "refunded_origin_unknown",
    "outcome_unknown", "release_requested", "no_action", "retry_required"].includes(outcome)) return;
  if (![200, 503].includes(httpStatus)) return;
  try { console.info(JSON.stringify({ source: "sandbox_webhook", event_id: eventId, outcome, http_status: httpStatus })); }
  catch { /* Logging must never change payment handling. */ }
}
