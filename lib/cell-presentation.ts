import { cellExpiryTime } from "./cell-expiry";
const HOUR = 3600000;
export function cellPostingTime(cell: { created_at?: unknown; expires_at?: unknown; rental_days?: unknown }) {
 const created = cellExpiryTime(cell.created_at);
 if (Number.isFinite(created)) return created;
 // Older rows may not have created_at. Paid/free writes set expiry at publication.
 const days = Number(cell.rental_days), end = cellExpiryTime(cell.expires_at);
 return days > 0 && Number.isFinite(end) ? end - days * 24 * HOUR : 0;
}
export function cellPresentation(cell: { expires_at?: unknown; rental_days?: unknown }, now: number) {
 const end = cellExpiryTime(cell.expires_at);
 // Published writes set expiry to the posting instant plus elapsed 24-hour days.
 const days = Number(cell.rental_days);
 const start = end - days * 24 * HOUR;
 const ending = end > now && end - now <= HOUR;
 const fresh = !ending && days > 0 && now >= start && now - start < HOUR;
 return { ending, fresh, minutes: Math.max(0, Math.ceil((end - now) / 60000)) };
}
