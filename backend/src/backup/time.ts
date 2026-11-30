import { BACKUP_TIMEZONE } from './config';

const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: BACKUP_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const hourFmt = new Intl.DateTimeFormat('en-GB', { timeZone: BACKUP_TIMEZONE, hour: '2-digit', minute: '2-digit', hour12: false });

/** Calendar date in Asia/Kolkata as YYYY-MM-DD. */
export function istDate(d: Date = new Date()): string {
  return dateFmt.format(d);
}

/** Minutes since midnight in Asia/Kolkata. */
export function istMinutes(d: Date = new Date()): number {
  const [h, m] = hourFmt.format(d).split(':').map(Number);
  return (h % 24) * 60 + m;
}

/** Next 02:00 IST (= 20:30 UTC) strictly after `from`. */
export function nextScheduledRun(from: Date = new Date()): Date {
  const next = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate(), 20, 30, 0, 0));
  if (next.getTime() <= from.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const SCHEDULED_MINUTE_IST = 2 * 60;
