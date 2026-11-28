/**
 * Per-ACCOUNT failed-login throttle (complements the per-IP limiter in app.ts).
 *
 * Keyed on the resolved user id, so varying the typed alias/username cannot dodge it, and a
 * shared site-office IP is not locked out because one engineer mistyped their own password.
 * In-memory: correct for the single Render instance this app runs on; resets on restart.
 * If the API is ever scaled horizontally, move this state to Postgres/Redis.
 */
const MAX_FAILURES = Number(process.env.LOGIN_MAX_FAILURES_PER_ACCOUNT) || 8;
const WINDOW_MS = Number(process.env.LOGIN_LOCKOUT_WINDOW_MS) || 15 * 60 * 1000;

const failures = new Map<string, number[]>();

function recent(userId: string, now: number): number[] {
  const list = (failures.get(userId) || []).filter((t) => now - t < WINDOW_MS);
  if (list.length) failures.set(userId, list);
  else failures.delete(userId);
  return list;
}

/** Seconds until the account may try again, or 0 when not locked. */
export function lockoutRemainingSeconds(userId: string, now = Date.now()): number {
  const list = recent(userId, now);
  if (list.length < MAX_FAILURES) return 0;
  return Math.max(1, Math.ceil((list[0] + WINDOW_MS - now) / 1000));
}

export function recordLoginFailure(userId: string, now = Date.now()): void {
  const list = recent(userId, now);
  list.push(now);
  failures.set(userId, list);
}

export function clearLoginFailures(userId: string): void {
  failures.delete(userId);
}

export function resetLoginThrottleForTests(): void {
  failures.clear();
}
