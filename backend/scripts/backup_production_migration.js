/**
 * Backup migration runner (restore-point branch rehearsal AND the approved production run).
 *   node scripts/backup_production_migration.js <url-file> [--dry] [--local-test] [--production [--apply=I-APPROVE-PRODUCTION-MIGRATION]]
 *        --ref-old=<url-file> --ref-new=<url-file> [--baseline-out=<json>]   (read docs/backup/PRODUCTION_MIGRATION_PLAN.md first)
 * Required env (identifiers of PRODUCTION, used to prove the target is a different branch):
 *   PROD_TENANT_ID, PROD_TIMELINE_ID, PROD_ENDPOINT   (endpoint id prefix, e.g. ep-frosty-moon-bi9zora7)
 * The connection string is read from the file and is never printed. --local-test is honoured ONLY for localhost hosts
 * (used to rehearse this script against a scratch database; it skips the Neon identity guards).
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const BACKEND = path.resolve(__dirname, '..');
const { Client } = require('pg');

const file = process.argv[2];
const PRODUCTION = process.argv.includes('--production');
const APPLY_TOKEN = '--apply=I-APPROVE-PRODUCTION-MIGRATION';
// Production safety: without the explicit approval token this run is ALWAYS read-only (pre-checks only).
const DRY = process.argv.includes('--dry') || (PRODUCTION && !process.argv.includes(APPLY_TOKEN));
const LOCAL = process.argv.includes('--local-test');
const MIGRATION = path.join(BACKEND, 'prisma/manual-migrations/2026-11-30_backup_foundation.sql');
let url = '';
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); return ok; };
const abort = (msg) => { console.log(`\nABORTED BEFORE ANY CHANGE: ${msg}`); process.exit(3); };
const redact = (t) => { let s = String(t); if (url) { s = s.split(url).join('[connection-string]'); try { const u = new URL(url); if (u.password) s = s.split(u.password).join('[secret]'); if (u.username) s = s.split(u.username).join('[user]'); } catch {} } return s; };

const PROTECTED = ['Project', 'Client', 'WorkPackage', 'Quotation', 'QuotationItem', 'Budget', 'BudgetRevision', 'Expense', 'ExpenseHistory', 'LabourRecord', 'MaterialRecord', 'MaterialHistory', 'ClientPayment', 'ProjectUpdate', 'ProjectAssignment', 'User', 'AuditLog'];
const BACKUP_TABLES = ['BackupState', 'BackupIncarnation', 'BackupRun', 'BackupSnapshot', 'BackupSnapshotChunk', 'BackupRunItem', 'BackupUploadIntent', 'BackupFileRecord', 'BackupDriveFolder', 'ProjectBackupState', 'DailyBackup', 'BackupTombstone', 'BackupAnomaly'];
const FUNCTIONS = ['jb_backup_tombstone_on_delete', 'jb_backup_reference_cleared', 'jb_backup_block_truncate', 'jb_backup_block_mutation', 'jb_backup_block_delete', 'jb_backup_state_guard', 'jb_backup_project_state_guard', 'jb_backup_daily_guard', 'jb_backup_chunk_delete_guard', 'jb_backup_ensure_trigger', 'jb_backup_insert_tombstone', 'jb_backup_parent_project', 'jb_backup_current_incarnation'];
const EXPECTED = (() => {
  const o = [];
  for (const t of PROTECTED) o.push(`${t}.jb_backup_tombstone`, `${t}.jb_backup_no_truncate`);
  for (const t of BACKUP_TABLES) o.push(`${t}.jb_backup_no_truncate`);
  for (const t of ['BackupTombstone', 'BackupIncarnation', 'BackupFileRecord']) o.push(`${t}.jb_backup_append_only`);
  for (const t of ['BackupState', 'BackupRun', 'BackupSnapshot', 'BackupRunItem', 'BackupUploadIntent', 'BackupDriveFolder', 'ProjectBackupState', 'DailyBackup', 'BackupAnomaly']) o.push(`${t}.jb_backup_no_delete`);
  for (const t of ['Quotation', 'Budget', 'Expense', 'LabourRecord', 'MaterialRecord', 'ClientPayment', 'AuditLog']) o.push(`${t}.jb_backup_ref_cleared`);
  o.push('BackupState.jb_backup_state_guard', 'ProjectBackupState.jb_backup_project_state_guard', 'DailyBackup.jb_backup_daily_guard', 'BackupSnapshotChunk.jb_backup_chunk_delete_guard');
  return o;
})();

const isBackupObj = (n) => n.startsWith('jb_backup');

/** Fingerprint of everything that must NOT change on pre-existing objects. */
async function fingerprint(c) {
  const tablesRes = await c.query(`SELECT c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                                    WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY 1`);
  const tables = tablesRes.rows.map((r) => r.t).filter((t) => !BACKUP_TABLES.includes(t));
  const data = {};
  for (const t of tables) {
    const r = await c.query(`SELECT count(*)::int AS n, md5(coalesce(string_agg(md5(x::text), ',' ORDER BY md5(x::text)), '')) AS h FROM "${t.replace(/"/g, '""')}" x`);
    data[t] = `${r.rows[0].n}:${r.rows[0].h}`;
  }
  const list = tables.map((t) => `'${t.replace(/'/g, "''")}'`).join(',') || "''";
  const one = async (sql) => (await c.query(sql)).rows[0].h;
  const columns = await one(`SELECT md5(coalesce(string_agg(table_name||'.'||column_name||':'||data_type||':'||is_nullable||':'||coalesce(column_default,''), '|' ORDER BY table_name, ordinal_position), '')) AS h
                               FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN (${list})`);
  const indexes = await one(`SELECT md5(coalesce(string_agg(indexdef, '|' ORDER BY indexname), '')) AS h FROM pg_indexes WHERE schemaname = 'public' AND tablename IN (${list})`);
  const constraints = (await c.query(`SELECT md5(coalesce(string_agg(r.relname||':'||k.conname||':'||pg_get_constraintdef(k.oid), '|' ORDER BY r.relname, k.conname), '')) AS h
                                          FROM pg_constraint k JOIN pg_class r ON r.oid = k.conrelid
                                         WHERE k.connamespace = 'public'::regnamespace AND r.relname = ANY ($1::text[])`, [tables])).rows[0].h;
  const otherTriggers = (await c.query(`SELECT c.relname||'.'||t.tgname AS n FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace ns ON ns.oid = c.relnamespace
                                         WHERE ns.nspname = 'public' AND NOT t.tgisinternal AND t.tgname NOT LIKE 'jb_backup%' ORDER BY 1`)).rows.map((r) => r.n);
  const otherFunctions = (await c.query(`SELECT p.proname AS n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname NOT LIKE 'jb_backup%' ORDER BY 1`)).rows.map((r) => r.n);
  const enums = (await c.query(`SELECT t.typname||':'||string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder) AS n FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid WHERE t.typnamespace = 'public'::regnamespace GROUP BY t.typname ORDER BY 1`)).rows.map((r) => r.n);
  return { tables, data, columns, indexes, constraints, otherTriggers, otherFunctions, enums };
}


/** Structure fingerprint of public tables (columns, indexes, constraints), independent of Prisma's engine. */
async function structure(c, tolerateKnown = false) {
  const tables = (await c.query(`SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' ORDER BY 1`)).rows.map((r) => r.relname);
  const h = async (sql, params = []) => (await c.query(sql, params)).rows[0].h;
  const per = {};
  for (const t of tables) {
    per[t] = [
      // The ONLY tolerated difference (user-approved): GoogleDriveConnection."updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP (created by the Stage 1 SQL; Prisma declares no DB default).
      await h(`SELECT md5(coalesce(string_agg(column_name||':'||data_type||':'||udt_name||':'||is_nullable||':'||
                 (CASE WHEN $2::boolean AND table_name = 'GoogleDriveConnection' AND column_name = 'updatedAt' AND udt_name = 'timestamp' AND is_nullable = 'NO' AND column_default = 'CURRENT_TIMESTAMP' AND datetime_precision = 3
                       THEN '' ELSE coalesce(column_default,'') END)||':'||coalesce(character_maximum_length::text,''), '|' ORDER BY ordinal_position), '')) AS h
               FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`, [t, tolerateKnown]),
      await h(`SELECT md5(coalesce(string_agg(indexdef, '|' ORDER BY indexname), '')) AS h FROM pg_indexes WHERE schemaname = 'public' AND tablename = $1`, [t]),
      await h(`SELECT md5(coalesce(string_agg(k.conname||':'||pg_get_constraintdef(k.oid), '|' ORDER BY k.conname), '')) AS h FROM pg_constraint k JOIN pg_class r ON r.oid = k.conrelid WHERE k.connamespace = 'public'::regnamespace AND r.relname = $1`, [t]),
    ].join('/');
  }
  const funcs = await h(`SELECT md5(coalesce(string_agg(pg_get_functiondef(p.oid), '' ORDER BY p.proname), '')) AS h FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'jb_backup%'`);
  const trigs = await h(`SELECT md5(coalesce(string_agg(regexp_replace(pg_get_triggerdef(t.oid), '^CREATE (CONSTRAINT )?TRIGGER ', ''), '|' ORDER BY c.relname, t.tgname), '')) AS h FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = 'public'::regnamespace AND t.tgname LIKE 'jb_backup%' AND NOT t.tgisinternal`);
  return { tables, per, funcs, trigs };
}
const sameStructure = (a, b, onlyTables) => {
  const ta = onlyTables || a.tables, tb = onlyTables || b.tables;
  return JSON.stringify(ta) === JSON.stringify(tb) && ta.every((t) => a.per[t] === b.per[t]);
};
const refClient = async (f) => { const x = new Client({ connectionString: fs.readFileSync(f, 'utf8').trim() }); await x.connect(); return x; };
const argv = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=');

function prismaDiff(label) {
  // Prisma's CLI engine rejects channel_binding=require (reports P1001); the pg driver used elsewhere accepts it.
  const pu = new URL(url); pu.searchParams.delete('channel_binding');
  const env = { ...process.env, DATABASE_URL: pu.toString(), DIRECT_URL: pu.toString() };
  const r = spawnSync('npx', ['prisma', 'migrate', 'diff', '--from-schema-datasource', 'prisma/schema.prisma', '--to-schema-datamodel', 'prisma/schema.prisma', '--script', '--exit-code'],
    { cwd: BACKEND, env, encoding: 'utf8', shell: true });
  const out = redact((r.stdout || '') + (r.stderr || ''));
  const created = [...out.matchAll(/CREATE TABLE "([^"]+)"/g)].map((m) => m[1]);
  // Statements that would touch anything other than the new backup tables (or drop/alter existing objects).
  const other = out.split('\n').filter((l) => {
    if (/^DROP/.test(l) || /^CREATE TYPE/.test(l)) return true;
    const m = /^(?:ALTER TABLE|CREATE (?:UNIQUE )?INDEX "[^"]+" ON) "([^"]+)"/.exec(l);
    return m ? !BACKUP_TABLES.includes(m[1]) : /^ALTER/.test(l);
  }).length;
  return { code: r.status, empty: /empty migration/i.test(out) || r.status === 0, created, otherStatements: other, tail: out.split('\n').filter((l) => l.trim()).slice(-3).join(' / ') };
}

(async () => {
  if (!file || !fs.existsSync(file)) abort(`connection-string file not found at the expected path`);
  url = fs.readFileSync(file, 'utf8').trim();
  if (!/^postgres(ql)?:\/\//.test(url)) abort('file does not contain a postgres:// connection string');
  let u; try { u = new URL(url); } catch { abort('connection string is not a valid URL'); }
  const host = u.hostname;
  console.log(`Target host: ${host}   (connection string is never printed)`);
  if (LOCAL && !['localhost', '127.0.0.1', '::1'].includes(host)) abort('--local-test is only allowed for localhost');
  if (!LOCAL) {
    for (const k of ['PROD_TENANT_ID', 'PROD_TIMELINE_ID', 'PROD_ENDPOINT']) if (!process.env[k]) abort(`${k} is not set`);
    if (PRODUCTION) {
      if (!host.includes(process.env.PROD_ENDPOINT)) abort('--production: host is NOT the production endpoint');
      if (process.env.RESTORE_POINT_ACK !== 'before-backup-migration-final') abort('--production: set RESTORE_POINT_ACK=before-backup-migration-final (confirms the restore point exists)');
    } else if (host.includes(process.env.PROD_ENDPOINT)) abort('host is the PRODUCTION endpoint (use --production only with the approved production plan)');
    if (host.includes('-pooler')) abort('host is a pooled endpoint; the direct (unpooled) connection is required');
    if (!host.endsWith('.neon.tech')) abort('host is not a neon.tech endpoint');
  }

  const c = new Client({ connectionString: url });
  try { await c.connect(); } catch (e) { abort(`cannot connect: ${redact(e.message)}`); }
  try {
    // ---------- identity (read-only) ----------
    await c.query('BEGIN READ ONLY');
    const v = (await c.query(`SELECT current_database() AS db, current_user AS role, current_setting('server_version_num')::int AS num,
                                     nullif(current_setting('neon.tenant_id', true), '') AS tenant, nullif(current_setting('neon.timeline_id', true), '') AS timeline,
                                     to_regclass('"BackupState"') IS NOT NULL AS installed`)).rows[0];
    await c.query('ROLLBACK');
    console.log(`Database: ${v.db} · role: ${v.role} · PostgreSQL ${v.num}`);
    if (!LOCAL) {
      if (!check('branch identity readable (neon.tenant_id / neon.timeline_id)', !!v.tenant && !!v.timeline)) abort('identity unreadable');
      if (!check('same Neon project as production (tenant id equal)', v.tenant === process.env.PROD_TENANT_ID)) abort('different project');
      if (PRODUCTION) { if (!check('target IS the production timeline (identity matches the value recorded by the read-only probe)', v.timeline === process.env.PROD_TIMELINE_ID)) abort('timeline differs from production'); }
      else if (!check('DIFFERENT timeline from production (this is a separate branch)', v.timeline !== process.env.PROD_TIMELINE_ID)) abort('timeline equals production: this is the production branch');
      console.log(`   branch identity: neon:<tenant>:${v.timeline}:${v.db}`);
    } else console.log('   (local rehearsal: Neon identity guards skipped)');
    if (!check('PostgreSQL >= 13', v.num >= 130000)) abort('PostgreSQL too old');
    if (!check('backup tables NOT installed yet (pre-migration state)', v.installed === false)) abort('BackupState already exists on this database');

    // ---------- baseline ----------
    await c.query('BEGIN READ ONLY ISOLATION LEVEL REPEATABLE READ');
    const before = await fingerprint(c);
    await c.query('ROLLBACK');
    const rowTotals = Object.values(before.data).reduce((a, x) => a + Number(x.split(':')[0]), 0);
    console.log(`Baseline: ${before.tables.length} existing tables, ${rowTotals} rows in total (zero is acceptable), ${before.otherTriggers.length} existing triggers, ${before.otherFunctions.length} existing functions`);
    const refOld = await refClient(argv('ref-old')); const refOldS = await structure(refOld); await refOld.end();
    // Condition 1: the tolerated difference must be explained by the existing Stage 1 OAuth migration.
    const stage1 = fs.readFileSync(path.join(BACKEND, 'prisma/manual-migrations/2026-11-29_google_drive_oauth.sql'), 'utf8');
    const gdcBlock = (/CREATE TABLE IF NOT EXISTS "GoogleDriveConnection"\s*\(([\s\S]*?)\n\);/.exec(stage1) || [])[1] || '';
    check('provenance: Stage 1 SQL (2026-11-29_google_drive_oauth.sql) creates "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP on GoogleDriveConnection',
      /"updatedAt"\s+TIMESTAMP\(3\)\s+NOT NULL\s+DEFAULT CURRENT_TIMESTAMP/.test(gdcBlock));
    if (!/"updatedAt"\s+TIMESTAMP\(3\)\s+NOT NULL\s+DEFAULT CURRENT_TIMESTAMP/.test(gdcBlock)) abort('the tolerated difference is not explained by the Stage 1 migration');
    const rawGdc = (await structure(c, false)).per['GoogleDriveConnection'];
    const brBefore = await structure(c, true);
    console.log(`   known difference present on the branch (raw vs tolerated fingerprint differ): ${rawGdc !== brBefore.per['GoogleDriveConnection'] ? 'yes (GoogleDriveConnection.updatedAt default)' : 'no'}`);
    const preDrift = brBefore.tables.filter((t) => brBefore.per[t] !== refOldS.per[t]);
    const preSets = JSON.stringify(brBefore.tables) === JSON.stringify(refOldS.tables);
    console.log(`Structure BEFORE: ${brBefore.tables.length} branch tables vs ${refOldS.tables.length} in a database built from the Prisma schema before the backup models`);
    check('pre-migration: branch tables, columns, indexes and constraints are identical to the Prisma schema (no drift)', preSets && preDrift.length === 0,
      [!preSets ? `table sets differ (branch-only: ${brBefore.tables.filter((t) => !refOldS.tables.includes(t)).join(',') || '-'}; schema-only: ${refOldS.tables.filter((t) => !brBefore.tables.includes(t)).join(',') || '-'})` : '', preDrift.length ? `differs: ${preDrift.join(',')}` : ''].filter(Boolean).join('; '));
    if (!(preSets && preDrift.length === 0)) abort('the database differs from the Prisma schema; investigate before applying anything');
    if (process.argv.find((a) => a.startsWith('--baseline-out='))) fs.writeFileSync(argv('baseline-out'), JSON.stringify({ at: new Date().toISOString(), tables: before.tables, data: before.data }, null, 1));
    if (DRY) { console.log('\n--dry: stopping before applying the migration. Nothing was changed.'); await c.end(); process.exit(0); }

    // ---------- apply (single transaction inside the file) ----------
    console.log('\nApplying 2026-11-30_backup_foundation.sql to THIS branch only …');
    await c.query(`SET lock_timeout = '20s'`); await c.query(`SET statement_timeout = '120s'`);
    const sql = fs.readFileSync(MIGRATION, 'utf8');
    try { await c.query(sql); check('migration applied without error', true); }
    catch (e) { try { await c.query('ROLLBACK'); } catch {} check('migration applied without error', false, redact(e.message)); console.log('The migration runs in one transaction, so the branch was left unchanged.'); throw new Error('migration failed'); }

    // ---------- verify ----------
    await c.query('BEGIN READ ONLY ISOLATION LEVEL REPEATABLE READ');
    const have = new Set((await c.query(`SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'`)).rows.map((r) => r.relname));
    check('all 13 backup tables exist', BACKUP_TABLES.every((t) => have.has(t)), BACKUP_TABLES.filter((t) => !have.has(t)).join(', '));
    const counts = {};
    for (const t of BACKUP_TABLES) counts[t] = (await c.query(`SELECT count(*)::int AS n FROM "${t}"`)).rows[0].n;
    const st = (await c.query(`SELECT "id","incarnationId","incarnationSeq","enabled","lastGeneration","regressionDetected","boundIdentityHash" FROM "BackupState"`)).rows;
    check('seed: exactly one BackupState row (PRIMARY)', counts.BackupState === 1 && st[0]?.id === 'PRIMARY');
    check('seed: exactly one BackupIncarnation row, referenced by BackupState', counts.BackupIncarnation === 1 && !!st[0]?.incarnationId && Number(st[0]?.incarnationSeq) === 1);
    check('safe defaults: backups DISABLED, not bound, no regression flag', st[0]?.enabled === false && st[0]?.boundIdentityHash === null && st[0]?.regressionDetected === false);
    check('all other backup tables are empty', BACKUP_TABLES.filter((t) => !['BackupState', 'BackupIncarnation'].includes(t)).every((t) => counts[t] === 0));
    const fnHave = new Set((await c.query(`SELECT proname FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'jb_backup%'`)).rows.map((r) => r.proname));
    check('all 13 backup functions exist', FUNCTIONS.every((f) => fnHave.has(f)) && fnHave.size === FUNCTIONS.length, `found ${fnHave.size}`);
    const trg = (await c.query(`SELECT c.relname||'.'||t.tgname AS n, t.tgenabled AS en FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
                                 WHERE c.relnamespace = 'public'::regnamespace AND t.tgname LIKE 'jb_backup%' AND NOT t.tgisinternal`)).rows;
    check('exactly 70 backup triggers', trg.length === 70, `found ${trg.length}`);
    const got = new Set(trg.map((r) => r.n));
    check('trigger set equals the expected set (none missing, none extra)', EXPECTED.length === 70 && EXPECTED.every((e) => got.has(e)) && trg.every((r) => EXPECTED.includes(r.n)),
      [...EXPECTED.filter((e) => !got.has(e)).map((e) => `missing ${e}`), ...trg.filter((r) => !EXPECTED.includes(r.n)).map((r) => `extra ${r.n}`)].slice(0, 5).join('; '));
    check('every backup trigger is enabled', trg.every((r) => r.en === 'O'));
    const after = await fingerprint(c);
    await c.query('ROLLBACK');

    let same = true;
    for (const t of before.tables) if (before.data[t] !== after.data[t]) { same = false; check(`existing table "${t}" unchanged`, false, `${before.data[t].split(':')[0]} → ${after.data[t].split(':')[0]} rows or content differs`); }
    check(`all ${before.tables.length} pre-existing tables: row counts and row contents identical (empty tables included)`, same && JSON.stringify(before.tables) === JSON.stringify(after.tables));
    check('existing columns, indexes and constraints unchanged', before.columns === after.columns && before.indexes === after.indexes && before.constraints === after.constraints);
    check('existing triggers, functions and enum types unchanged', JSON.stringify(before.otherTriggers) === JSON.stringify(after.otherTriggers) && JSON.stringify(before.otherFunctions) === JSON.stringify(after.otherFunctions) && JSON.stringify(before.enums) === JSON.stringify(after.enums));

    const refNew = await refClient(argv('ref-new')); const refNewS = await structure(refNew); await refNew.end();
    const brAfter = await structure(c, true);
    const postDrift = brAfter.tables.filter((t) => brAfter.per[t] !== refNewS.per[t]);
    check('post-migration: all 35 tables (existing + 13 backup) match the Prisma schema + migration reference (columns, indexes, constraints, foreign keys)',
      JSON.stringify(brAfter.tables) === JSON.stringify(refNewS.tables) && postDrift.length === 0, postDrift.join(','));
    check('post-migration: function bodies and the 70 trigger definitions are byte-identical to the verified reference', brAfter.funcs === refNewS.funcs && brAfter.trigs === refNewS.trigs);
  } catch (e) {
    if (e.message !== 'migration failed') console.log(`ERROR: ${redact(e.message)}`);
  } finally {
    try { await c.end(); } catch {}
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed${failed.length ? ' — FAILURES: ' + failed.map((f) => f.name).join('; ') : ''}`);
  process.exit(failed.length ? 1 : 0);
})();
