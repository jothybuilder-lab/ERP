/**
 * READ-ONLY probe of the database identity used by the backup system.
 *
 *   cd backend && DATABASE_URL=<target> npx tsx scripts/backup_identity_probe.ts
 *
 * Runs only SELECT statements inside a READ ONLY transaction. It prints the Neon settings visible to the
 * application role and the value to put in BACKUP_EXPECTED_DB_IDENTITY. It never prints credentials.
 */
import { Client } from 'pg';

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set.');
  const host = new URL(url).hostname;
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('BEGIN READ ONLY');
    const v = await client.query(`SELECT current_database() AS db, current_user AS role, version() AS version,
                                         current_setting('server_version_num') AS num`);
    const neon = await client.query(`SELECT name, setting FROM pg_settings WHERE name LIKE 'neon.%' ORDER BY name`);
    const ids = await client.query(`SELECT nullif(current_setting('neon.tenant_id', true), '') AS tenant,
                                           nullif(current_setting('neon.timeline_id', true), '') AS timeline`);
    const xid = await client.query(`SELECT pg_snapshot_xmax(pg_current_snapshot())::text AS xmax`);
    const installed = await client.query(`SELECT to_regclass('"BackupState"') IS NOT NULL AS installed`);
    await client.query('ROLLBACK');

    const r = v.rows[0];
    console.log(`Host:              ${host}`);
    console.log(`Database / role:   ${r.db} / ${r.role}`);
    console.log(`PostgreSQL:        ${r.num} (${String(r.version).split(',')[0]})  ${Number(r.num) >= 130000 ? 'OK (>= 13 required)' : 'TOO OLD'}`);
    console.log(`neon.* settings visible: ${neon.rows.map((x) => x.name).join(', ') || '(none)'}`);
    console.log(`xid8 snapshot xmax: ${xid.rows[0].xmax}`);
    console.log(`Backup tables installed: ${installed.rows[0].installed}`);
    const { tenant, timeline } = ids.rows[0];
    if (tenant && timeline) {
      console.log(`\nBACKUP_EXPECTED_DB_IDENTITY=neon:${tenant}:${timeline}:${r.db}`);
    } else {
      console.log('\nRESULT: Neon tenant/timeline are NOT readable by this role. Production Drive writes must stay disabled');
      console.log('until an approved identity mechanism exists (see docs/backup/OPERATIONS.md §7, IDENTITY_UNVERIFIABLE).');
      process.exitCode = 2;
    }
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error('Probe failed:', e instanceof Error ? e.message : e);
  process.exit(1);
});
