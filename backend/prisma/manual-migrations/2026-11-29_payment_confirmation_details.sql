-- Payment confirmation details for the two-stage workflow (Approve -> separately Mark as Paid).
-- Additive and idempotent: no drops, no renames, no data changes. Existing PAID/DISBURSED rows keep
-- their status; the new detail columns stay NULL for them (nothing is invented for historical rows).

ALTER TABLE "Expense"
  ADD COLUMN IF NOT EXISTS "paidAmount" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "paymentDate" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "paymentMethod" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentReference" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentRemarks" TEXT;

ALTER TABLE "MaterialRecord"
  ADD COLUMN IF NOT EXISTS "paymentDate" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "paidAmount" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "paymentMethod" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentReference" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentRemarks" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentConfirmedById" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentConfirmedByName" TEXT;

ALTER TABLE "LabourRecord"
  ADD COLUMN IF NOT EXISTS "paymentDate" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "paidAmount" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "paymentMethod" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentReference" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentRemarks" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentConfirmedById" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentConfirmedByName" TEXT;
