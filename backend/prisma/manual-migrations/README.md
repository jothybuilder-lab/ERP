# Manual production migrations

Production (Neon) was created with `prisma db push`, so there is no `prisma/migrations` history.
Schema changes are shipped here as **additive, idempotent SQL** and applied once, before deploying
the backend that needs them.

## 2026-11-27_extra_packages_rbac_rejections.sql

Adds (no drops, no renames, no data deletion):

| Table | Columns | Purpose |
|---|---|---|
| `Expense` | `customCategory` | Custom name when category = OTHER |
| `WorkPackage` | `isArchived`, `archivedAt` | Extra Package archive instead of destructive delete |
| `Quotation` | `workPackageId` (+FK, index) | Link a quotation to an Extra Package |
| `LabourRecord` | `approvalStatus`, `reviewedById` (+FK), `reviewedAt`, `rejectionReason`, `disbursedAt` | Approval separated from wage disbursement; persisted rejection reason |

Backfill: legacy `DISBURSED` labour → `APPROVED`, legacy `REJECTED` → `REJECTED` (reason recovered from
the `"Rejected: …"` text previously appended to `notes`).

### Apply (run once, from `backend/`)

1. Take a Neon backup / branch first (Neon console → Branches → create branch from `main`).
2. With `DATABASE_URL` and `DIRECT_URL` pointing at production:

   ```bash
   npx prisma db execute --file prisma/manual-migrations/2026-11-27_extra_packages_rbac_rejections.sql --schema prisma/schema.prisma
   ```

3. Verify there is no remaining drift (must print "This is an empty migration."):

   ```bash
   npx prisma migrate diff --from-url "$DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --script
   ```

The script runs in a single transaction and every statement is guarded (`IF NOT EXISTS`), so running it
twice is harmless. It was verified on a local copy of the previous schema: applied twice, zero drift,
backfill correct.

## Tests

`backend/tests/*` delete every row in every table. `tests/setup.ts` now refuses to run unless
`DATABASE_URL` points at `localhost`. Never run `npm test` against Neon.

## 2026-11-29_payment_confirmation_details.sql

Two-stage workflow (approve, then separately **Mark as Paid**). Adds nullable payment-detail columns only
(no drops, no renames, no data changes; existing PAID / DISBURSED rows keep their status and get NULL details):

| Table | Columns |
|---|---|
| `Expense` | `paidAmount`, `paymentDate`, `paymentMethod`, `paymentReference`, `paymentRemarks` (confirmer/time reuse `paymentVerifiedById` / `paymentVerifiedAt`) |
| `MaterialRecord` | `paidAmount`, `paymentDate`, `paymentMethod`, `paymentReference`, `paymentRemarks`, `paymentConfirmedById`, `paymentConfirmedByName` (time reuses `paidAt`) |
| `LabourRecord` | same as `MaterialRecord` (time reuses `disbursedAt`) |

Apply once, before deploying the backend (take a Neon branch first):

```bash
npx prisma db execute --file prisma/manual-migrations/2026-11-29_payment_confirmation_details.sql --schema prisma/schema.prisma
npx prisma migrate diff --from-url "$DIRECT_URL" --to-schema-datamodel prisma/schema.prisma   # must print "No difference detected."
```

Verified on a database built from the previous schema containing an APPROVED + PAID expense: applied twice
(idempotent), the row was unchanged, and the diff above was empty.

## 2026-11-29_sequences_username_package_unique.sql

Production-readiness hardening. Additive and idempotent; never drops or rewrites business data.

| Change | Why |
|---|---|
| `SequenceCounter` table | Atomic, never-reused numbering for client receipts (`RCP-YYYY-NNNN`), quotation numbers/versions and Extra Package codes (`EP-NN`). Replaces `count() + 1`. Counters start after the highest existing number, so existing records keep their numbering. |
| `User.username` (nullable, unique) | Login is now exact-match on e-mail OR username. Existing users are back-filled with the lower-cased part of their e-mail before `@` **only when that handle is unique** (e.g. `admin`, `rajesh.site`); ambiguous ones stay NULL and use their e-mail. |
| Unique `(projectId, packageCode)` on `WorkPackage` | Prevents duplicate `EP-01`-style codes. **Created only if no duplicates exist**; otherwise a NOTICE is printed - rename the duplicates and run the script again. |

```bash
npx prisma db execute --file prisma/manual-migrations/2026-11-29_sequences_username_package_unique.sql --schema prisma/schema.prisma
npx prisma migrate diff --from-url "$DIRECT_URL" --to-schema-datamodel prisma/schema.prisma   # must print an empty migration
```

Verified on a database built from the previous schema (users, a project and two Extra Packages sharing one code):
applied twice with no error, back-fill gave `admin` / `rajesh.site` and left an ambiguous handle NULL, the unique
index was skipped while duplicates existed and created after they were renamed, and `migrate diff` was empty.

## 2026-11-29_google_drive_oauth.sql

Adds Stage 1 Google Drive OAuth tables (`GoogleDriveConnection` and `GoogleOAuthState`) for storing AES-256-GCM encrypted refresh tokens, connection metadata, and single-use OAuth state across Render restarts.

```bash
npx prisma db execute --file prisma/manual-migrations/2026-11-29_google_drive_oauth.sql --schema prisma/schema.prisma
```

## 2026-11-30_backup_foundation.sql

Google Drive backup system foundation (design: `docs/backup/DESIGN.md`, rollout: `docs/backup/OPERATIONS.md` §5).
Additive and idempotent: 13 new tables, functions and 70 triggers; seeds one `BackupState` row and the first
`BackupIncarnation`. No existing row is changed. **Behaviour changes:** every DELETE on Project, Client, WorkPackage, Quotation,
QuotationItem, Budget, BudgetRevision, Expense, ExpenseHistory, LabourRecord, MaterialRecord, MaterialHistory, ClientPayment,
ProjectUpdate, ProjectAssignment, User and AuditLog writes a tombstone in the same transaction (the delete fails if it cannot);
TRUNCATE on those tables and the backup tables is refused. Requires PostgreSQL 13+.

```bash
npx prisma db execute --file prisma/manual-migrations/2026-11-30_backup_foundation.sql --schema prisma/schema.prisma
npx prisma migrate diff --from-url "$DIRECT_URL" --to-schema-datamodel prisma/schema.prisma   # must print an empty migration
```

Verified locally on a database built from the previous schema: applied twice, empty diff; rollback
(`2026-11-30_backup_foundation_ROLLBACK.sql`, drops triggers/functions only and keeps all data) and re-apply round trip
verified; the full existing test suite gives identical results with and without the triggers.

## 2026-12-04_independent_extra_work_packages.sql

Client requirement: every Extra Work Package is an **independent financial workspace** under its parent
project / client. Main project and package figures (quotation, budget, spend, collections, profit) are never
added together. Schema changes (no column drops, no data changes):

| Table | Change | Purpose |
|---|---|---|
| `ClientPayment` | `workPackageId` (nullable, FK, index) | Collections belong to a workspace (NULL = main project) |
| `ProjectUpdate` | `workPackageId` (nullable, FK, index) | Daily progress updates belong to a workspace |
| `Expense`, `LabourRecord`, `MaterialRecord`, `Quotation` | `workPackageId` FK: `ON DELETE SET NULL` → `NO ACTION` | Deleting a package can no longer silently move its records into the main project |

Behaviour change after deploying the matching backend: project-level figures everywhere (dashboard, project
list, financial overview, profitability, reports) are the **main project only**. Before, they were
main + all packages.

**No historical record is reassigned.** Existing payments and progress updates stay with the main project.
Before/after deploying, run the read-only audit and let an Admin review the listed rows:

```bash
psql "$DIRECT_URL" -f prisma/manual-migrations/2026-12-04_independent_extra_work_packages_AUDIT.sql
```

It lists (A) payments linked to a package / additional-work quotation, (B) projects whose main-project
collections exceed the main quotation (probably include extra-work money), (C) unlinked "-ADD-" quotations,
(D) packages whose quotation value differs from their accepted quotation documents, (E) how much each project's
headline figures shrink, (F) progress updates now attributed to the main project.

Apply (Neon branch/backup first), then verify zero drift:

```bash
npx prisma db execute --file prisma/manual-migrations/2026-12-04_independent_extra_work_packages.sql --schema prisma/schema.prisma
npx prisma migrate diff --from-url "$DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --script   # "This is an empty migration."
```

Rollback (with the previous backend build): `2026-12-04_independent_extra_work_packages_ROLLBACK.sql`.
Verified on a local copy of the previous schema: applied twice (idempotent), zero drift, rollback + re-apply.
