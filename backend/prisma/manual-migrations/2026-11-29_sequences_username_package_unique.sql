-- Production-readiness migration (additive + idempotent; safe to run more than once, never drops data).
--   1. "SequenceCounter"  : monotonic counters for receipt / quotation / extra-package numbers
--   2. "User"."username"  : optional exact-match login handle (backfilled from the e-mail local part where unambiguous)
--   3. WorkPackage unique (projectId, packageCode) : created only if no duplicate codes exist today
--
-- Run against Neon AFTER taking a branch backup, BEFORE deploying the new backend:
--   psql "$DIRECT_URL" -f backend/prisma/manual-migrations/2026-11-29_sequences_username_package_unique.sql

-- 1. Counters ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "SequenceCounter" (
  "key"       TEXT         NOT NULL,
  "value"     INTEGER      NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SequenceCounter_pkey" PRIMARY KEY ("key")
);

-- 2. Username ---------------------------------------------------------------
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "username" TEXT;

-- Existing users keep a working login handle: the lower-cased part of the e-mail before "@",
-- but ONLY when that handle is unique among all users (ambiguous handles are left NULL; use the e-mail).
UPDATE "User" u
SET "username" = lower(split_part(u."email", '@', 1))
WHERE u."username" IS NULL
  AND length(split_part(u."email", '@', 1)) > 0
  AND (
    SELECT count(*) FROM "User" o
    WHERE lower(split_part(o."email", '@', 1)) = lower(split_part(u."email", '@', 1))
  ) = 1
  AND NOT EXISTS (
    SELECT 1 FROM "User" o2 WHERE lower(o2."username") = lower(split_part(u."email", '@', 1))
  );

CREATE UNIQUE INDEX IF NOT EXISTS "User_username_key" ON "User"("username");

-- 3. Extra Package code uniqueness (only if the existing data allows it) ------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "WorkPackage"
    WHERE "packageCode" IS NOT NULL
    GROUP BY "projectId", "packageCode"
    HAVING count(*) > 1
  ) THEN
    RAISE NOTICE 'WorkPackage has duplicate (projectId, packageCode) rows - unique index NOT created. Rename the duplicates, then re-run this script.';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS "WorkPackage_projectId_packageCode_key" ON "WorkPackage"("projectId", "packageCode");
  END IF;
END $$;
