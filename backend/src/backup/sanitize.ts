/**
 * Privacy rules for backup artifacts.
 *  - ERP users: strict allowlist (id, fullName, role, isActive, createdAt, updatedAt).
 *  - Everything else: recursive key denylist for authentication material and request metadata.
 *  - Audit entries: JSON strings are parsed and sanitized; e-mail addresses in free text are masked; for
 *    user/account-related audit entities the contact keys (email, phone, username) are removed and e-mail addresses,
 *    phone-like numbers and usernames are removed (replaced by "[removed]") from every free-text field.
 *  - Client business data (name, phone, email, GSTIN, address) is preserved.
 *  - After serialization the artifact is scanned for credential patterns; any hit fails the run closed.
 */

export const USER_ALLOWED_FIELDS = ['id', 'fullName', 'role', 'isActive', 'createdAt', 'updatedAt'] as const;

const DENY_EXACT = new Set([
  'session', 'sessions', 'ipaddress', 'useragent', 'useremail', 'statehash', 'passwordchangedat',
  'googleemail', 'loginhint', 'scope',
]);
const DENY_CONTAINS = ['password', 'secret', 'token', 'jwt', 'cookie', 'credential', 'apikey', 'authorization',
  'privatekey', 'encrypted'];

/** Keys removed from audit payloads whose subject is an ERP account rather than business data. */
const ACCOUNT_AUDIT_ENTITY_TYPES = new Set(['USER', 'GOOGLE_DRIVE', 'EXPORT', 'AUTH', 'SESSION']);
/**
 * Account-activity audit events that are NEVER exported: sign-in/out, password changes/resets, Google Drive connection
 * events and data exports. (Business audit events — project, quotation, expense, payment, material, labour … — are
 * exported after sanitising.) Matched on the action name and on the entity type so a renamed action is still caught.
 */
const EXCLUDED_AUDIT_ENTITY_TYPES = new Set(['AUTH', 'SESSION', 'GOOGLE_DRIVE', 'EXPORT']);
const EXCLUDED_AUDIT_ACTION_RE = /(^|_)(LOGIN|LOGOUT|SIGN_?IN|SIGN_?OUT|PASSWORD|GOOGLE_DRIVE|EXPORT)(_|$)/i;

export function isExcludedAuditEvent(row: Record<string, unknown> | null | undefined): boolean {
  if (!row) return false;
  return EXCLUDED_AUDIT_ENTITY_TYPES.has(String(row.entityType || '').toUpperCase()) || EXCLUDED_AUDIT_ACTION_RE.test(String(row.action || ''));
}

/**
 * Events about an ERP account whose subject is not business data even when the entity type is not listed above
 * (e.g. an engineer-account provisioning event). Their free text is fully redacted of contact details.
 */
const ACCOUNT_AUDIT_ACTION_RE = /^(USER|ENGINEER)_(CREATE|UPDATE|STATUS_TOGGLE|DELETE|DEACTIVATE|ACTIVATE|PROFILE)/i;

export interface AccountRedactionContext {
  /** Exact account usernames (current users and deleted users from tombstones) to scrub from free text. */
  usernames?: Iterable<string>;
}

const REMOVED = '[removed]';
/** 8+ digits with optional + / spaces / dots / dashes / brackets between them. */
const PHONE_RE = /(?<![\w.])\+?\d(?:[\s().-]?\d){7,}(?![\w])/g;
/** "username priya01", "username: priya01", "login id=priya01", "login: priya01", "user id \"priya01\"" */
const USERNAME_LABEL_RE = /\b(user\s?name|login\s?(?:name|id)|login(?=\s*[:=])|user\s?id)(\s*[:=]?\s*)["'“]?[^\s"'”,;)(]+["'”]?/gi;

function escapeRe(v: string): string {
  return v.replace(/[.*+?^${}()|[\\\]]/g, '\\$&');
}

/** Everyday words that are never removed as an unlabelled username match (labelled "username x" forms still are). */
const COMMON_WORD_HANDLES = new Set(['admin', 'administrator', 'user', 'users', 'engineer', 'site', 'owner', 'manager', 'test', 'demo',
  'account', 'project', 'client', 'login', 'staff', 'office', 'support', 'accounts', 'supervisor', 'guest']);

const isTitleCase = (w: string) => w.length > 1 && w[0] !== w[0].toLowerCase() && w.slice(1) === w.slice(1).toLowerCase();

/**
 * Removes a known account username from free text. Whole token only (a handle inside a longer word, e-mail or dotted
 * name is left alone), case-insensitive. A handle made only of letters is a plain word as well, so it is not removed
 * when it appears Title-case (looks like a person's name) or when it is an everyday word such as "admin".
 */
function removeKnownUsername(text: string, name: string): string {
  const plainLetters = /^[A-Za-z]+$/.test(name);
  if (plainLetters && COMMON_WORD_HANDLES.has(name.toLowerCase())) return text;
  const re = new RegExp(`(?<![A-Za-z0-9._@-])${escapeRe(name)}(?![A-Za-z0-9_@-]|\\.[A-Za-z0-9])`, 'gi');
  return text.replace(re, (m) => (plainLetters && isTitleCase(m) ? m : REMOVED));
}

/** Removes (not masks) e-mail addresses, phone-like numbers and usernames from account-event free text. */
export function redactAccountText(text: string, ctx: AccountRedactionContext = {}): string {
  let out = text.replace(EMAIL_RE, REMOVED).replace(PHONE_RE, REMOVED);
  out = out.replace(USERNAME_LABEL_RE, (_m, label: string, sep: string) => `${label}${sep}${REMOVED}`);
  for (const u of ctx.usernames || []) {
    const name = String(u || '').trim();
    if (name.length >= 3) out = removeKnownUsername(out, name);
  }
  return out;
}

function redactStrings(value: unknown, ctx: AccountRedactionContext, depth = 0): unknown {
  if (depth > 40) return value;
  if (typeof value === 'string') return redactAccountText(value, ctx);
  if (Array.isArray(value)) return value.map((v) => redactStrings(v, ctx, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = redactStrings(v, ctx, depth + 1);
    return out;
  }
  return value;
}

const ACCOUNT_CONTACT_KEYS = new Set(['email', 'phone', 'username', 'alternatephone', 'mobile']);

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

function normKey(k: string): string {
  return k.toLowerCase().replace(/[_\-\s]/g, '');
}

export function isDeniedKey(key: string): boolean {
  const k = normKey(key);
  if (DENY_EXACT.has(k)) return true;
  return DENY_CONTAINS.some((frag) => k.includes(frag));
}

export function maskEmails(text: string): string {
  return text.replace(EMAIL_RE, (m) => {
    const [local, domain] = m.split('@');
    return `${local.slice(0, 1)}***@${domain}`;
  });
}

export function sanitizeDeep(value: unknown, opts: { dropKeys?: Set<string> } = {}, depth = 0): unknown {
  if (depth > 40) return '[truncated: nesting too deep]';
  if (Array.isArray(value)) return value.map((v) => sanitizeDeep(v, opts, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (isDeniedKey(k)) continue;
      if (opts.dropKeys && opts.dropKeys.has(normKey(k))) continue;
      out[k] = sanitizeDeep(v, opts, depth + 1);
    }
    return out;
  }
  return value;
}

export function sanitizeUser(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of USER_ALLOWED_FIELDS) out[f] = row[f] ?? null;
  return out;
}

/** Parses a JSON-in-a-string column when possible; otherwise keeps the text. */
function parseMaybeJson(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  const t = v.trim();
  if (!(t.startsWith('{') || t.startsWith('['))) return v;
  try {
    return JSON.parse(t);
  } catch {
    return v;
  }
}

export function sanitizeAudit(row: Record<string, unknown>, ctx: AccountRedactionContext = {}): Record<string, unknown> {
  const entityType = String(row.entityType || '').toUpperCase();
  const accountScoped = ACCOUNT_AUDIT_ENTITY_TYPES.has(entityType) || ACCOUNT_AUDIT_ACTION_RE.test(String(row.action || ''));
  const dropKeys = accountScoped ? ACCOUNT_CONTACT_KEYS : undefined;
  const base: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (k === 'ipAddress' || k === 'userAgent' || k === 'userEmail') continue;
    base[k] = v;
  }
  base.previousValues = sanitizeDeep(parseMaybeJson(base.previousValues), { dropKeys });
  base.newValues = sanitizeDeep(parseMaybeJson(base.newValues), { dropKeys });
  if (accountScoped) {
    // Account events: contact details are removed outright (never masked) from every free-text field.
    base.previousValues = redactStrings(base.previousValues, ctx);
    base.newValues = redactStrings(base.newValues, ctx);
    if (typeof base.details === 'string') base.details = redactAccountText(base.details, ctx);
    if (typeof base.reason === 'string') base.reason = redactAccountText(base.reason, ctx);
  } else {
    // Business events keep client/business contact details (partially masked in free text, as before).
    if (typeof base.details === 'string') base.details = maskEmails(base.details);
    if (typeof base.reason === 'string') base.reason = maskEmails(base.reason);
  }
  return sanitizeDeep(base, { dropKeys }) as Record<string, unknown>;
}

/** History tables (ExpenseHistory / MaterialHistory) keep before/after JSON; parse and sanitize it. */
export function sanitizeHistory(row: Record<string, unknown>): Record<string, unknown> {
  const out = { ...row };
  out.previousValues = parseMaybeJson(out.previousValues);
  out.newValues = parseMaybeJson(out.newValues);
  return sanitizeDeep(out) as Record<string, unknown>;
}

export function sanitizeTombstone(row: Record<string, unknown>, ctx: AccountRedactionContext = {}): Record<string, unknown> {
  const out = { ...row };
  const table = String(out.tableName || '');
  if (out.rowData && typeof out.rowData === 'object') {
    if (table === 'User') out.rowData = sanitizeUser(out.rowData as Record<string, unknown>);
    else if (table === 'AuditLog') out.rowData = sanitizeAudit(out.rowData as Record<string, unknown>, ctx);
    else if (table === 'ExpenseHistory' || table === 'MaterialHistory') out.rowData = sanitizeHistory(out.rowData as Record<string, unknown>);
    else out.rowData = sanitizeDeep(out.rowData);
  }
  delete out.dbUser;
  delete out.applicationName;
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Secret scanning (fail closed)
// ---------------------------------------------------------------------------------------------------------------
const SECRET_PATTERNS: Array<[string, RegExp]> = [
  ['jwt', /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/],
  ['google-access-token', /ya29\.[A-Za-z0-9_-]{10,}/],
  ['google-refresh-token', /1\/\/0[A-Za-z0-9_-]{10,}/],
  ['google-client-secret', /GOCSPX-[A-Za-z0-9_-]{10,}/],
  ['argon2-hash', /\$argon2(?:id|i|d)\$/],
  ['bcrypt-hash', /\$2[aby]\$\d{2}\$/],
  ['private-key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['aes-token-envelope', /\bv1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{8,}/],
];

const LIVE_SECRET_ENV = ['JWT_SECRET', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_TOKEN_ENCRYPTION_KEY', 'BACKUP_AUTOMATION_TOKEN',
  'DATABASE_URL', 'DIRECT_URL', 'GOOGLE_PICKER_API_KEY'];

export class SecretDetectedError extends Error {
  readonly findings: string[];
  constructor(findings: string[], where: string) {
    super(`Secret scan blocked backup artifact ${where}: ${findings.join(', ')}`);
    this.name = 'SecretDetectedError';
    this.findings = findings;
  }
}

/** Returns pattern names only, never the matched text. */
export function scanForSecrets(serialized: string): string[] {
  const hits: string[] = [];
  for (const [name, re] of SECRET_PATTERNS) if (re.test(serialized)) hits.push(name);
  for (const envName of LIVE_SECRET_ENV) {
    const v = (process.env[envName] || '').trim();
    if (v.length >= 16 && serialized.includes(v)) hits.push(`env:${envName}`);
  }
  return hits;
}

export function assertNoSecrets(serialized: string, where: string): void {
  const hits = scanForSecrets(serialized);
  if (hits.length) throw new SecretDetectedError(hits, where);
}
