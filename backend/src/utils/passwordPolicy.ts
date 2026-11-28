/**
 * Shared password policy for Admin self-service changes and Admin-initiated Site Engineer resets.
 * Server-side source of truth (the UI strength meter is advisory only).
 */
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;

const COMMON_PASSWORDS = new Set([
  'password1234', 'password12345', 'passw0rd1234', 'securepass123', 'securepass123!',
  'qwertyuiop12', 'qwerty123456', '123456789012', '111111111111', 'adminadmin12',
  'welcome12345', 'changeme1234', 'letmein12345', 'jothybuilder', 'jothybuilder1',
  'jothybuilder123', 'jothybuilders', 'iloveyou1234',
]);

export interface PasswordPolicyContext {
  email?: string;
  fullName?: string;
}

/** Returns a user-facing error message, or null when the password is acceptable. */
export function validatePasswordPolicy(password: unknown, ctx: PasswordPolicyContext = {}): string | null {
  if (typeof password !== 'string') return 'Password is required.';
  if (password.length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
  if (password.length > MAX_PASSWORD_LENGTH) return `Password must be at most ${MAX_PASSWORD_LENGTH} characters long.`;
  if (new Set(password).size < 5) return 'Password is too repetitive. Use a mix of different characters.';

  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) return 'Password is too common. Choose something less predictable.';

  const local = ctx.email?.split('@')[0]?.toLowerCase();
  if (local && local.length >= 4 && lower.includes(local)) return 'Password must not contain the account email name.';

  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);
  const classes = [hasLower, hasUpper, hasDigit, hasSymbol].filter(Boolean).length;
  // Length is the main control; also require some variety so "aaaaabbbbbcc"-style strings fail.
  if (classes < 2 && password.length < 20) return 'Use at least two kinds of characters (letters, numbers, symbols) or a longer passphrase.';
  return null;
}
