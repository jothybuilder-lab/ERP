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
