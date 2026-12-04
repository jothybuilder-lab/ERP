-- =============================================================================
-- Jothy Builder ERP — 2026-12-04 Independent Extra Work Packages
--
-- Every Extra Work Package (WorkPackage row) becomes an independent financial
-- workspace under its parent project / client. This script adds the two missing
-- workspace links and hardens the existing ones.
--
--   1. ClientPayment.workPackageId  (nullable, FK, index)   NULL = main project
--   2. ProjectUpdate.workPackageId  (nullable, FK, index)   NULL = main project
--   3. Every *.workPackageId FK (Expense, LabourRecord, MaterialRecord, Quotation,
--      ClientPayment, ProjectUpdate) uses ON DELETE NO ACTION instead of SET NULL.
--      Previously, deleting a package silently moved its records into the main
--      project (workPackageId -> NULL), which would mix the two ledgers.
--      Now the database refuses to delete a package that still has records.
--
-- SAFETY:
--   * No DROP COLUMN / DROP TABLE / RENAME / TRUNCATE / DELETE / UPDATE of data.
--   * The only DROP is "DROP CONSTRAINT" on the 4 existing package FKs, immediately
--     re-created with the stricter ON DELETE rule (same columns, same target).
--   * No historical record is reassigned: existing payments and progress updates
--     keep workPackageId = NULL (main project). Ambiguous history is LISTED by
--     2026-12-04_independent_extra_work_packages_AUDIT.sql for an Admin to decide.
--   * Idempotent: every statement is guarded; running it twice is harmless.
--   * Single transaction: either everything applies or nothing does.
--
-- APPLY (from backend/, with DATABASE_URL/DIRECT_URL pointing at the target DB,
-- AFTER taking a Neon branch/backup):
--   npx prisma db execute --file prisma/manual-migrations/2026-12-04_independent_extra_work_packages.sql --schema prisma/schema.prisma
-- ROLLBACK: 2026-12-04_independent_extra_work_packages_ROLLBACK.sql
-- =============================================================================

BEGIN;

-- 1. Client collections belong to a workspace
ALTER TABLE "ClientPayment" ADD COLUMN IF NOT EXISTS "workPackageId" TEXT;
CREATE INDEX IF NOT EXISTS "ClientPayment_workPackageId_idx" ON "ClientPayment"("workPackageId");

-- 2. Daily progress updates belong to a workspace
ALTER TABLE "ProjectUpdate" ADD COLUMN IF NOT EXISTS "workPackageId" TEXT;
CREATE INDEX IF NOT EXISTS "ProjectUpdate_workPackageId_idx" ON "ProjectUpdate"("workPackageId");

-- 3. (Re)create every package FK with ON DELETE NO ACTION.
--    confdeltype: 'a' = NO ACTION, 'n' = SET NULL, 'r' = RESTRICT, 'c' = CASCADE.
DO $$
DECLARE
  t TEXT;
  cname TEXT;
  deltype "char";
BEGIN
  FOREACH t IN ARRAY ARRAY['Expense', 'LabourRecord', 'MaterialRecord', 'Quotation', 'ClientPayment', 'ProjectUpdate']
  LOOP
    cname := t || '_workPackageId_fkey';
    SELECT c.confdeltype INTO deltype FROM pg_constraint c WHERE c.conname = cname;
    IF deltype IS NULL OR deltype <> 'a' THEN
      IF deltype IS NOT NULL THEN
        EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', t, cname);
      END IF;
      EXECUTE format(
        'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY ("workPackageId") REFERENCES "WorkPackage"("id") ON DELETE NO ACTION ON UPDATE CASCADE',
        t, cname
      );
    END IF;
  END LOOP;
END $$;

COMMIT;
