/**
 * Formatting helpers shared by every PDF. Deterministic (no dependency on server locale / timezone):
 * Render runs in UTC, but the business operates in India, so dates are shown in Asia/Kolkata.
 */

const TZ = 'Asia/Kolkata';

/** Groups an integer string the Indian way: 1234567 -> 12,34,567 */
function indianGroup(intPart: string): string {
  if (intPart.length <= 3) return intPart;
  const last3 = intPart.slice(-3);
  const rest = intPart.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last3}`;
}

function toNumber(value: unknown): number {
  const n = typeof value === 'string' ? parseFloat(value) : Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** "Rs. 12,34,567.89". The built-in PDF fonts have no ₹ glyph, so "Rs." is used consistently. */
export function formatINR(value: unknown, withSymbol = true): string {
  const n = toNumber(value);
  const [intPart, dec] = Math.abs(n).toFixed(2).split('.');
  const body = `${indianGroup(intPart)}.${dec}`;
  return `${n < 0 ? '-' : ''}${withSymbol ? 'Rs. ' : ''}${body}`;
}

/** Quantities / counts: Indian grouping, up to 2 decimals, no trailing zeros. */
export function formatQty(value: unknown): string {
  const n = toNumber(value);
  const fixed = Math.abs(n).toFixed(2).replace(/\.?0+$/, '');
  const [intPart, dec] = fixed.split('.');
  return `${n < 0 ? '-' : ''}${indianGroup(intPart)}${dec ? `.${dec}` : ''}`;
}

const dateFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** "05 Jan 2026"; "—" when missing/invalid. */
export function formatDate(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  const d = value instanceof Date ? value : new Date(value as any);
  if (Number.isNaN(d.getTime())) return '—';
  return dateFmt.format(d);
}

/** "05 Jan 2026, 14:05 IST" */
export function formatDateTime(value: unknown): string {
  const d = value instanceof Date ? value : new Date(value as any);
  if (Number.isNaN(d.getTime())) return '—';
  return `${dateTimeFmt.format(d)} IST`;
}

export function formatPercent(value: unknown): string {
  return `${toNumber(value).toFixed(1).replace(/\.0$/, '')}%`;
}

// Characters (beyond Latin-1) that the standard PDF fonts can encode (WinAnsiEncoding).
const WIN_ANSI_EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');

/**
 * Makes arbitrary user text safe for the built-in Helvetica fonts: ₹ -> "Rs.", control characters removed,
 * characters the font cannot encode replaced with "?" instead of printing garbage glyphs.
 */
export function pdfText(value: unknown, fallback = '—'): string {
  if (value === null || value === undefined) return fallback;
  let s = String(value);
  if (s.trim() === '') return fallback;
  s = s
    .replace(/₹\s?/g, 'Rs. ')
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '    ')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  let out = '';
  for (const ch of s) {
    const code = ch.codePointAt(0)!;
    out += code <= 0xff || WIN_ANSI_EXTRA.has(ch) ? ch : '?';
  }
  return out;
}

const ACRONYMS = new Set(['upi', 'neft', 'rtgs', 'imps', 'gst', 'dd', 'emi']);

/** Title-case a SCREAMING_SNAKE enum value: "BANK_TRANSFER" -> "Bank Transfer". */
export function humanize(value: unknown, fallback = '—'): string {
  if (value === null || value === undefined || value === '') return fallback;
  return String(value)
    .toLowerCase()
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((w) => (ACRONYMS.has(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}
