/**
 * Runs ONE reviewed SQL file against ONE explicitly named database, with guards. Used for the approved rollback
 * (prisma/manual-migrations/2026-11-30_backup_foundation_ROLLBACK.sql) because the Prisma CLI cannot reach Neon from the
 * deployment workstation.
 *
 *   node scripts/backup_run_sql_file.js <url-file> <sql-file> --expect-host=<host prefix> [--expect-timeline=<neon timeline id>]
 *                                       [--execute=I-APPROVE-THIS-SQL]
 *
 * Without --execute it only connects read-only, proves the identity and prints what it would run (dry run).
 * The connection string is read from the file and is never printed. The host must be a direct (unpooled) endpoint.
 */
const fs = require('fs');
const { Client } = require('pg');

const [urlFile, sqlFile] = process.argv.slice(2, 4);
const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=');
const EXECUTE = process.argv.includes('--execute=I-APPROVE-THIS-SQL');
let url = '';
const redact = (t) => { let s = String(t); if (url) { s = s.split(url).join('[connection-string]'); try { const u = new URL(url); if (u.password) s = s.split(u.password).join('[secret]'); } catch {} } return s; };
const abort = (m) => { console.log(`ABORTED BEFORE ANY CHANGE: ${m}`); process.exit(3); };

(async () => {
  if (!urlFile || !sqlFile || !fs.existsSync(urlFile) || !fs.existsSync(sqlFile)) abort('usage: <url-file> <sql-file> --expect-host=…');
  url = fs.readFileSync(urlFile, 'utf8').trim();
  let u; try { u = new URL(url); } catch { abort('invalid connection string'); }
  const expectHost = arg('expect-host');
  if (!expectHost) abort('--expect-host is required');
  if (!u.hostname.startsWith(expectHost)) abort(`host does not start with the expected value (${expectHost})`);
  if (u.hostname.includes('-pooler')) abort('pooled endpoint; use the direct connection');
  const sql = fs.readFileSync(sqlFile, 'utf8');
  console.log(`Host: ${u.hostname} · SQL file: ${sqlFile} (${sql.length} bytes, sha256 ${require('crypto').createHash('sha256').update(sql).digest('hex').slice(0, 16)}…)`);

  const c = new Client({ connectionString: url });
  try { await c.connect(); } catch (e) { abort(`cannot connect: ${redact(e.message)}`); }
  try {
    await c.query('BEGIN READ ONLY');
    const id = (await c.query(`SELECT current_database() db, nullif(current_setting('neon.timeline_id', true),'') timeline`)).rows[0];
    await c.query('ROLLBACK');
    console.log(`Database: ${id.db} · timeline: ${id.timeline || '(not a Neon database)'}`);
    const expectTl = arg('expect-timeline');
    if (expectTl && id.timeline !== expectTl) abort('neon.timeline_id does not match --expect-timeline');
    if (!EXECUTE) { console.log('Dry run (no --execute token): identity verified, nothing executed.'); return; }
    await c.query(`SET lock_timeout = '20s'`); await c.query(`SET statement_timeout = '120s'`);
    console.log('Executing …');
    try { await c.query(sql); console.log('OK: SQL file executed (it manages its own transaction).'); }
    catch (e) { try { await c.query('ROLLBACK'); } catch {} console.log(`FAILED and rolled back: ${redact(e.message)}`); process.exitCode = 1; }
  } finally { await c.end(); }
})();
