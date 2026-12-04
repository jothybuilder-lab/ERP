-- =============================================================================
-- ROLLBACK for 2026-12-04_independent_extra_work_packages.sql
--
-- Only use together with redeploying the previous backend build.
--
-- * Restores ON DELETE SET NULL on the four pre-existing package FKs.
-- * Drops the two new FKs + indexes. The two new COLUMNS are intentionally KEPT
--   (dropping them would destroy the workspace assignment of any payment / update
--   recorded after the upgrade). The previous backend simply ignores them.
--   If they must be removed, first export them:
--     SELECT id, "workPackageId" FROM "ClientPayment" WHERE "workPackageId" IS NOT NULL;
--     SELECT id, "workPackageId" FROM "ProjectUpdate" WHERE "workPackageId" IS NOT NULL;
-- =============================================================================

BEGIN;

ALTER TABLE "ClientPayment" DROP CONSTRAINT IF EXISTS "ClientPayment_workPackageId_fkey";
ALTER TABLE "ProjectUpdate" DROP CONSTRAINT IF EXISTS "ProjectUpdate_workPackageId_fkey";
DROP INDEX IF EXISTS "ClientPayment_workPackageId_idx";
DROP INDEX IF EXISTS "ProjectUpdate_workPackageId_idx";

DO $$
DECLARE
  t TEXT;
  cname TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['Expense', 'LabourRecord', 'MaterialRecord', 'Quotation']
  LOOP
    cname := t || '_workPackageId_fkey';
    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I', t, cname);
    EXECUTE format(
      'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY ("workPackageId") REFERENCES "WorkPackage"("id") ON DELETE SET NULL ON UPDATE CASCADE',
      t, cname
    );
  END LOOP;
END $$;

COMMIT;
