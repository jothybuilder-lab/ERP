-- =============================================================================
-- Jothy Builder ERP — 2026-11-27 functional improvements
-- Extra Packages, custom expense categories, labour approval workflow,
-- package-linked quotations.
--
-- SAFETY:
--   * Purely ADDITIVE: only ADD COLUMN / CREATE INDEX / ADD CONSTRAINT.
--   * No DROP, no RENAME, no TRUNCATE, no data deletion.
--   * Idempotent: every statement is guarded, so running it twice is harmless.
--   * Wrapped in a single transaction: either everything applies or nothing does.
--
-- APPLY (from backend/, with DATABASE_URL/DIRECT_URL pointing at production):
--   npx prisma db execute --file prisma/manual-migrations/2026-11-27_extra_packages_rbac_rejections.sql --schema prisma/schema.prisma
-- =============================================================================

BEGIN;

-- 1. Custom expense category text (used when category = 'OTHER')
ALTER TABLE "Expense" ADD COLUMN IF NOT EXISTS "customCategory" TEXT;

-- 2. Extra Package lifecycle (archive instead of destructive delete)
ALTER TABLE "WorkPackage" ADD COLUMN IF NOT EXISTS "isArchived" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "WorkPackage" ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "WorkPackage_isArchived_idx" ON "WorkPackage"("isArchived");

-- 3. Quotation <-> Extra Package association
ALTER TABLE "Quotation" ADD COLUMN IF NOT EXISTS "workPackageId" TEXT;
CREATE INDEX IF NOT EXISTS "Quotation_workPackageId_idx" ON "Quotation"("workPackageId");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Quotation_workPackageId_fkey') THEN
    ALTER TABLE "Quotation"
      ADD CONSTRAINT "Quotation_workPackageId_fkey"
      FOREIGN KEY ("workPackageId") REFERENCES "WorkPackage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 4. Labour approval workflow (approval is now separate from wage disbursement)
ALTER TABLE "LabourRecord" ADD COLUMN IF NOT EXISTS "approvalStatus" TEXT NOT NULL DEFAULT 'PENDING';
ALTER TABLE "LabourRecord" ADD COLUMN IF NOT EXISTS "reviewedById" TEXT;
ALTER TABLE "LabourRecord" ADD COLUMN IF NOT EXISTS "reviewedAt" TIMESTAMP(3);
ALTER TABLE "LabourRecord" ADD COLUMN IF NOT EXISTS "rejectionReason" TEXT;
ALTER TABLE "LabourRecord" ADD COLUMN IF NOT EXISTS "disbursedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "LabourRecord_approvalStatus_idx" ON "LabourRecord"("approvalStatus");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LabourRecord_reviewedById_fkey') THEN
    ALTER TABLE "LabourRecord"
      ADD CONSTRAINT "LabourRecord_reviewedById_fkey"
      FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 4a. Backfill: legacy records were approved and disbursed in one step.
UPDATE "LabourRecord" SET "approvalStatus" = 'APPROVED'
 WHERE "paymentStatus" = 'DISBURSED' AND "approvalStatus" = 'PENDING';

-- 4b. Backfill: legacy rejections were stored in paymentStatus with the reason appended to notes.
UPDATE "LabourRecord" SET "approvalStatus" = 'REJECTED'
 WHERE "paymentStatus" = 'REJECTED' AND "approvalStatus" = 'PENDING';
UPDATE "LabourRecord"
   SET "rejectionReason" = NULLIF(btrim(substring("notes" from 'Rejected: (.*)$')), '')
 WHERE "approvalStatus" = 'REJECTED' AND "rejectionReason" IS NULL AND "notes" LIKE '%Rejected: %';

COMMIT;
