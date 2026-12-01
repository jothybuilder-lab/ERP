# Jothy Builder Construction ERP — Handover Document

Audience: the business owner (Managing Director / Admin) and any future developer or IT contractor.
Scope: what the system is, how it is deployed, how to operate it safely, and what is still open.

> Statements below are based on the repository contents. Anything that depends on your Vercel, Render or Neon
> account settings is marked **[verify in dashboard]** because it cannot be confirmed from the code.

---

## 1. Architecture

```
                         HTTPS                                  HTTPS (JSON + Bearer token)
 ┌──────────────┐   ┌────────────────────────┐        ┌───────────────────────────┐        TLS         ┌────────────────────┐
 │  Browser /   │──▶│  Vercel                │───────▶│  Render web service       │──────────────────▶│  Neon PostgreSQL   │
 │  Phone (PWA) │   │  React + Vite SPA      │  fetch │  Node.js + Express API    │  Prisma + pg      │  (managed, hosted) │
 └──────────────┘   │  static files only     │  /api  │  JWT auth, RBAC, Excel/PDF│  (pooled URL)     └────────────────────┘
                    └────────────────────────┘        └───────────────────────────┘
                       VITE_API_URL ───────────────────▶ CORS_ORIGIN allowlist (API trusts only listed frontends)
```

| Layer | Technology | Hosting | Source folder |
|---|---|---|---|
| Frontend | React 18, Vite 6, Tailwind, TanStack Query, PWA service worker | Vercel (static SPA, `frontend/vercel.json` rewrites all paths to `index.html`) | `frontend/` |
| Backend API | Node.js, Express 4, TypeScript, Zod, helmet, express-rate-limit | Render web service | `backend/` |
| Database | PostgreSQL | Neon | `backend/prisma/schema.prisma` |
| ORM | Prisma 5 with the `pg` driver adapter | — | `backend/src/lib/prisma.ts` |
| Excel / PDF | ExcelJS, PDFKit | inside the API | `backend/src/services/` |
| Source control | GitHub repository **[verify the repository URL and owner]** | — | repo root |

**Request flow.** The browser loads the SPA from Vercel. After sign-in (`POST /api/auth/login`) the API returns a signed
token; the SPA stores it in `localStorage` (`jb_token`) and sends it as `Authorization: Bearer <token>` on every call to
`VITE_API_URL`. The API also sets an HTTP-only cookie. Every protected route runs `authenticate` (verifies the token and
re-reads the user from the database, so deactivated users and revoked sessions are rejected immediately) and, for
Admin-only routes, `requireAdmin`.

The repository root also holds a small dev launcher (`scripts/dev.js`).

---

## 2. Environment variables

Real values are set **only** in the Render and Vercel dashboards (and in git-ignored local `.env` files). The templates are
`backend/.env.production.example` and `frontend/.env.production.example`. Never commit real values.

### Backend (Render)

| Variable | Required | Sensitive | Purpose |
|---|---|---|---|
| `DATABASE_URL` | **Yes** | **Yes** | Neon *pooled* connection string used by the running API. |
| `DIRECT_URL` | **Yes** (for Prisma CLI / migrations; referenced by `schema.prisma`) | **Yes** | Neon *direct* connection string. |
| `JWT_SECRET` | **Yes** — API refuses to start without it (min. 32 chars) | **Yes** | Signs login tokens. No default exists. |
| `CORS_ORIGIN` | **Yes** in production | No | Comma-separated list of allowed frontend origins (exact match). |
| `NODE_ENV` | Yes (`production`) | No | Enables secure cookies, disables dev-only origins. |
| `PORT` | No (Render injects it) | No | Listen port, default 5000 locally. |
| `TRUST_PROXY_HOPS` | No (default `1`) | No | Proxy hops trusted for client-IP detection. |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX_REQUESTS` | No (15 min / 300) | No | Global API limiter. |
| `LOGIN_MAX_FAILURES_PER_IP`, `LOGIN_MAX_FAILURES_PER_ACCOUNT`, `LOGIN_LOCKOUT_WINDOW_MS` | No (40 / 8 / 15 min) | No | Login brute-force protection. |
| `PASSWORD_CHANGE_MAX_ATTEMPTS`, `PASSWORD_RESET_MAX_PER_HOUR`, `EXPORT_ALL_MAX_PER_HOUR`, `EXPORT_BATCH_SIZE` | No | No | Limits for password and export endpoints. |

### Frontend (Vercel)

| Variable | Required | Sensitive | Purpose |
|---|---|---|---|
| `VITE_API_URL` | **Yes** | No — it is public, baked into the JS bundle | Base URL of the Render API (no trailing slash, no `/api`). |

Google Drive OAuth (Stage 1) and backup variables (`BACKUP_ENVIRONMENT`, `BACKUP_EXPECTED_DB_IDENTITY`, `BACKUP_AUTOMATION_TOKEN`) are documented in `docs/backup/OPERATIONS.md` and `backend/.env.production.example`. There is no AWS, SMTP or `SESSION_SECRET` configuration.
(The previous `.env.production.example` described AWS-style infrastructure and backup settings that do not exist; it has been replaced.)

---

## 3. Deployment

### Local setup
```bash
# from the repository root
npm run install:all                 # installs backend + frontend dependencies
cp backend/.env.production.example backend/.env   # then edit: use a LOCAL Postgres, never production
npm run dev                         # backend :5000 and frontend :5173  (scripts/dev.js)
# or separately:  npm run dev:backend   /   npm run dev:frontend
```
Local `.env` must point at a **disposable local Postgres** (see §4 and §9). Local CORS already allows `http://localhost:5173`
and `:3000` when `NODE_ENV` is not `production`.

### Scripts that exist
| Where | Script | What it does |
|---|---|---|
| root | `npm run build` | Builds backend then frontend |
| `backend` | `npm run build` | `prisma generate && tsc` → `backend/dist` |
| `backend` | `npm start` | `node dist/server.js` |
| `backend` | `npm run dev` | `tsx watch src/server.ts` |
| `backend` | `npm test` | `vitest run` — **wipes tables; local database only** |
| `backend` | `npm run admin:provision` | Interactive Admin account creation (§5) |
| `backend` | `npm run db:seed` | Demo data seed — **deletes all rows; refuses non-local databases** |
| `frontend` | `npm run build` | `tsc && vite build` → `frontend/dist` |

### Vercel (frontend) **[verify in dashboard]**
Root directory `frontend`, framework Vite, build `npm run build`, output `dist`. Set `VITE_API_URL`. Redeploys run on each push to the
connected branch (check the Git integration settings). After changing `VITE_API_URL` you must redeploy, because it is compiled in.

### Render (backend) **[verify in dashboard]**
Root directory `backend`, build command `npm install && npm run build`, start command `npm start`. Set all variables from §2.
Health check path: `/api/health`.

### Verification after any deployment
1. `GET https://<render-url>/api/health` returns `{"status":"ok"}`.
2. Sign in as Admin at the Vercel URL; the dashboard loads without CORS errors in the browser console.
3. Sign in as a Site Engineer; confirm no quotation/profit/budget values are visible.
4. Reports → generate one existing PDF and Excel report.
5. Reports → **Export All Data** downloads a workbook.

---

## 4. Database management

* **Schema source of truth:** `backend/prisma/schema.prisma`.
* **There is no Prisma migration history.** Production was created with `prisma db push`; the `backend/prisma/migrations` folder does not exist.
  Do **not** run `prisma migrate dev` or `prisma migrate reset` against production.
* **Schema changes ship as hand-written, additive, idempotent SQL** in `backend/prisma/manual-migrations/` (see its `README.md`):
  * `2026-11-27_extra_packages_rbac_rejections.sql`
  * `2026-11-28_user_password_changed_at.sql` — adds `User.passwordChangedAt` (nullable). **Required by this release:** the API reads this
    column on every authenticated request, so apply it to Neon **before** deploying the new backend.
* **Applying a migration safely**
  1. In the Neon console create a **branch** (or other restore point) from the production branch.
  2. From `backend/`, with `DATABASE_URL`/`DIRECT_URL` set for the target:
     `npx prisma db execute --file prisma/manual-migrations/<file>.sql --schema prisma/schema.prisma`
  3. Check for drift (should report an empty migration):
     `npx prisma migrate diff --from-url "$DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --script`
  4. Deploy the backend.
* **Avoiding destructive operations:** never use `prisma db push --accept-data-loss`, `migrate reset`, or SQL containing `DROP`/`TRUNCATE`/unfiltered `DELETE`
  on production. Test and seed scripts include guards that refuse to run unless `DATABASE_URL` host is `localhost`/`127.0.0.1`.

---

## 5. Security

### Roles
* **ADMIN** — Managing Director: all financial/commercial data, approvals, disbursements, reports, exports, engineer management.
* **SITE_ENGINEER** — field staff: only projects assigned to them; never sees quoted values, allocated budgets, profit or client financials; cannot approve, disburse, report, export or manage users. Enforced in the API, not only the UI.

### JWT
* HS256 tokens signed with `JWT_SECRET`, 24-hour expiry, `iat` included. There is **no fallback secret**; the API exits at startup if `JWT_SECRET` is missing or shorter than 32 characters.
* **Per-user session revocation:** changing a user's password stamps `User.passwordChangedAt`; any token issued earlier is rejected. Other users stay signed in.
* **JWT secret rotation (needs the owner's approval — it signs everyone out):**
  1. Generate: `openssl rand -hex 64`.
  2. Set the new `JWT_SECRET` in Render (and local `.env`), save → Render redeploys.
  3. Everyone signs in again. Nothing else changes; passwords are unaffected.
* ⚠ **Rotate now.** The previous hardcoded fallback secret exists in git history, and the `JWT_SECRET` in the developer's local `backend/.env` was identical to it.
  Confirm that the value in Render is different; if it is the same or unknown, rotate it as above. Treat tokens signed with the old value as forgeable until then.

### CORS
Strict allowlist from `CORS_ORIGIN` (exact origins, comma-separated). Unlisted origins receive `403`; wildcards are ignored; requests with no `Origin` header (health checks, curl) are allowed but still need a token. Localhost dev origins are added only when `NODE_ENV !== production`. Vercel **preview** URLs are not allowed unless listed.

### Rate limiting
| Control | Default |
|---|---|
| Global `/api` limiter | 300 requests / 15 min / IP |
| Login — per IP | 40 **failed** attempts / 15 min (high on purpose: site-office engineers share one IP) |
| Login — per account | 8 failed attempts → 15-minute lock (HTTP 429, `Retry-After`) |
| Admin changing own password | 5 attempts / 15 min |
| Admin resetting engineer passwords | 30 / hour |
| Export All Data | 10 / hour |

Client IP comes from Express `trust proxy` with exactly one hop; additional forwarded headers are ignored. The per-account lock is held in server memory (fine for the single Render instance; it resets on restart and would need a shared store if the API is ever scaled to several instances). A determined attacker can briefly lock a known account by failing logins — the lock expires after 15 minutes and only affects that account.

### Admin provisioning
The server **never creates users on startup**. To create an Admin: `cd backend && npm run admin:provision` (interactive). It shows only the target DB host, validates the email, refuses duplicates, hides password input, enforces the password policy, hashes with argon2, requires typing `yes`, and never prints or stores the plain password. It does not modify existing accounts.

### Password management (Admin → *Site Engineers & Field Staff Management*)
* **Change Password** on each engineer card → `POST /api/engineers/:id/password` (Admin only; target must be a Site Engineer; asks for confirmation; ends that engineer's sessions).
* **Change Admin Password** (page header) → `POST /api/auth/change-password` (Admin only; verifies the current password; changes only the signed-in account; signs the Admin out).
* Policy (server-enforced): 12–128 characters, not a common/repetitive password, not containing the email name, must differ from the current password.
* Audit log actions: `PASSWORD_CHANGE_SELF`, `PASSWORD_RESET_BY_ADMIN` (who, whom, when — never passwords or hashes).
* Creating or editing an engineer with a password now also requires 12+ characters.

### Credential management
Keep secrets only in Render/Vercel/Neon dashboards and a password manager. Rotate `DATABASE_URL` credentials in Neon (then update Render) if they may have been exposed. Never paste connection strings into chat, tickets or commits.

---

## 6. Excel export — "Export All Data"

* **Where:** Admin → **Reports & Exports** → *Export All Data* panel (Admin-only; the API returns 403 to Site Engineers).
* **How:** click **Export All Data (.xlsx)**; the browser downloads `JothyBuilder_Full_Data_Export_<date>.xlsx`. The file is streamed and never stored on the server or behind a public URL.
* **Worksheets:** Projects · Clients · Quotations · Quotation Items · Allocated Budgets · Budget Revisions · Extra Packages · Client Payments · Expenses · Labour Expenses · Material Expenses · Site Engineers · Daily Site Updates · Export Info (summary and row counts, last tab). Each sheet has Jothy Builder branding, frozen header, filters, INR formats and dd-mmm-yyyy dates.
* **Excluded:** passwords and password hashes, tokens/sessions, secrets, audit-log IPs and user agents, expense/material change-history tables.
* **Store it securely:** it contains confidential client and financial data. Keep it in access-controlled storage, do not email it to Site Engineers or share links publicly, delete copies you no longer need.
* **Not a backup.** This is a reporting snapshot. It cannot restore the system — see §7.

---

## 7. Backups — Google Drive (enabled in production; nightly automation see status)

* **Project-wise:** `ERP-Files/Projects/<CODE> - <NAME>/project-data.json`, one file per project, updated in place when data changes.
* **Daily complete:** `ERP-Files/Daily Complete Backups/YYYY/MM/YYYY-MM-DD.json`, captured at 02:00 IST, never overwritten.
* **Deleted projects:** `deleted-project-record.json` written once next to the preserved `project-data.json`, reconstructed from
  database tombstones (PostgreSQL triggers record every protected delete in the same transaction).
* Admin controls: sidebar → **Backup & Recovery** (`/backup-recovery`, Admin only; Google Drive connection + backup dashboard). Scheduler: `.github/workflows/nightly-backup.yml`.
* Design: `docs/backup/DESIGN.md`. Deployment, configuration, recovery and limitations: `docs/backup/OPERATIONS.md`.
* **Status (2026-12-01):** database foundation (13 tables, 13 functions, 70 triggers) applied; backups **enabled in production** (identity bound, `BACKUP_ENVIRONMENT=production`);
  first daily backup `2026-12-01.json` written and verified in `ERP-Files` (Google account `jothybuilder@gmail.com`). Privacy-fix commit `74b1d405` is deployed on Render.
  Nightly GitHub automation is gated by the repository variable `BACKUP_AUTOMATION_ENABLED` (must be `true`; secret `BACKUP_AUTOMATION_TOKEN` must equal the Render value).
  The 2026-12-01 daily file is immutable and predates the final privacy fix; the first scheduled run is the first file produced under the latest rules.
  Operations, troubleshooting, re-authorisation and ownership transfer: `docs/backup/OPERATIONS.md` §12.
* `backend/src/utils/databaseBackup.ts` and `scripts/runBackup.ts` are legacy SQLite code and remain unused.
* Neon's own point-in-time restore stays the first option for whole-database recovery **[verify plan history window]**.

## 8. Hosting limitations (free tiers) — verify against your plan

Exact quotas, prices and limits change and depend on your account; confirm each in the provider dashboards.

* **Render:** free/low-tier web services may **spin down when idle**, so the first request after inactivity is slow (cold start) and may time out the first login. The filesystem is **ephemeral** — anything written to disk (including uploads or generated files) is lost on redeploy/restart; the Export All Data feature streams to the browser and writes nothing to disk. Compute/memory limits can restart large exports. **[verify plan]**
* **Neon:** compute may **auto-suspend** when idle (first query after waking is slower; the app retries with back-off). Storage, compute-hours, connection counts and data-history/restore window are plan-limited. **[verify plan]**
* **Vercel:** static hosting is simple, but bandwidth/build quotas and commercial-use terms depend on the plan. **[verify plan, especially commercial use terms]**
* The in-memory login lock and rate limiters reset when Render restarts the service.
* If any free-tier limit is reached, the application may slow down, return errors or stop; monitor usage and upgrade as the business grows.

---

## 9. Testing notes

`backend/tests/*` **delete every row** from the database. `tests/setup.ts` aborts unless `DATABASE_URL` is `localhost`. Run tests only against a throw-away local Postgres:
```bash
# example (adapt credentials): create a local DB, push the schema, run tests
DATABASE_URL=postgresql://<user>:<pw>@localhost:5432/jb_test DIRECT_URL=<same> npx prisma db push
DATABASE_URL=... DIRECT_URL=... npm test
```
`JWT_SECRET` for tests is supplied by `vitest.config.ts` (test-only value). Known pre-existing failing tests (14, unrelated to security work) are listed in the release report.

---

## 10. Ownership & handover checklist

| Item | Owner action | Status |
|---|---|---|
| GitHub repository | Transfer/confirm ownership to the business account; enable 2FA; review collaborators | ☐ |
| Vercel project | Confirm team/account ownership; billing contact; domain; env vars | ☐ |
| Render service | Confirm account ownership; billing; env vars; deploy hooks | ☐ |
| Neon project | Confirm ownership; billing; note branches and restore window | ☐ |
| Environment variables | Verified present in Render & Vercel; stored in a password manager | ☐ |
| **JWT secret** | Rotate (see §5); confirm production value ≠ old fallback | ☐ |
| Admin account | Confirm the Admin login works; change the Admin password via the UI; provision a second Admin via `admin:provision` for continuity | ☐ |
| Default/demo accounts | Confirm none remain with known passwords (`admin@jothybuilder.com`, `rajesh.site@jothybuilder.com`); change/deactivate if present | ☐ |
| Deployment access | Who can push to the deploy branch and trigger deploys | ☐ |
| Apply pending SQL | `2026-11-28_user_password_changed_at.sql` applied to Neon before backend deploy | ☐ |
| Testing | Run §3 verification after each deploy; run tests locally before releases | ☐ |
| Backups | Approve and run the Google Drive backup rollout (docs/backup/OPERATIONS.md §5) | ☐ |
| Maintenance | Assign: dependency updates (`npm audit`), secret rotation schedule, free-tier usage review | ☐ |

Account ownership is **not** changed by this repository; every transfer above is a manual action by the account owners.
