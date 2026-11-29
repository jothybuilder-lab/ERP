/**
 * Business-day helpers. Jothy Builder works in India (Asia/Kolkata, UTC+05:30, no DST) while the
 * Render server runs in UTC, so "today" / "same day" must never be derived from server-local time.
 */
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** YYYY-MM-DD of the Indian calendar day that contains the instant `d`. */
export function istDateString(d: Date): string {
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Calendar year (India) of the instant `d`. */
export function istYear(d: Date = new Date()): number {
  return Number(istDateString(d).slice(0, 4));
}

/** [start, end) UTC instants of the Indian calendar day containing `d`. */
export function istDayRange(d: Date): { start: Date; end: Date } {
  const start = new Date(Date.parse(`${istDateString(d)}T00:00:00.000Z`) - IST_OFFSET_MS);
  return { start, end: new Date(start.getTime() + DAY_MS) };
}
