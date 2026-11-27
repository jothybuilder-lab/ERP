/**
 * SAFETY GUARD — every test suite in this folder starts by deleting ALL rows from every table.
 *
 * `backend/.env` points at the live production database, so running `npm test` with the default
 * environment would wipe real business data. This guard aborts the run unless DATABASE_URL points
 * at a local database (localhost / 127.0.0.1 / ::1). Set ALLOW_DESTRUCTIVE_TESTS=1 only for a
 * disposable remote database that you are certain can be erased.
 */
const url = process.env.DATABASE_URL || '';
let host = '';
try {
  host = new URL(url).hostname;
} catch {
  host = '';
}

const isLocal = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host);

if (!isLocal && process.env.ALLOW_DESTRUCTIVE_TESTS !== '1') {
  throw new Error(
    `Refusing to run destructive test suites against non-local database host "${host || 'unknown'}". ` +
      'Point DATABASE_URL and DIRECT_URL at a disposable local Postgres (see README / deployment notes).'
  );
}
