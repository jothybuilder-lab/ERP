-- Adds User.passwordChangedAt (nullable, no default, no backfill).
-- Used for per-user session revocation: JWTs issued before this timestamp are rejected.
-- Additive and idempotent. Apply BEFORE deploying the backend that reads this column.
BEGIN;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "passwordChangedAt" TIMESTAMP(3);
COMMIT;
