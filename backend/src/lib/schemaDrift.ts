/**
 * Detects "the database is missing a column/table that this build of the API expects".
 *
 * This happens when code is deployed before its manual SQL migration (backend/prisma/manual-migrations)
 * has been applied to the database. Prisma then fails the query (P2022 column missing, P2021 table
 * missing) and, without this check, the caller only sees a generic "something failed" message.
 */
export const SCHEMA_DRIFT_CODES = ['P2021', 'P2022'] as const;

export const PENDING_MIGRATION_NAME = '2026-12-04_independent_extra_work_packages.sql';

export const SCHEMA_DRIFT_MESSAGE =
  `The database schema is behind this version of the application. The manual migration ` +
  `${PENDING_MIGRATION_NAME} has not been applied. An administrator must apply it ` +
  `(see backend/prisma/manual-migrations/README.md).`;

export function isSchemaDriftError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (typeof code === 'string' && (SCHEMA_DRIFT_CODES as readonly string[]).includes(code)) return true;
  // Fallback for Prisma driver-adapter errors that surface only the message text.
  return typeof message === 'string' && /does not exist in the current database/i.test(message);
}
