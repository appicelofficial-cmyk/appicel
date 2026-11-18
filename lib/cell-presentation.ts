import { cellExpiryTime } from "./cell-expiry";
const HOUR = 3600000;
export function cellPresentation(cell: { expires_at?: unknown; rental_days?: unknown }, now: number) {
 const end = cellExpiryTime(cell.expires_at);
 // Published writes set expiry to the posting instant plus elapsed 24-hour days.
 const days = Number(cell.rental_days);
 const start = end - days * 24 * HOUR;
 const ending = end > now && end - now <= HOUR;
 const fresh = !ending && days > 0 && now >= start && now - start < HOUR;
 return { ending, fresh, minutes: Math.max(0, Math.ceil((end - now) / 60000)) };
}
