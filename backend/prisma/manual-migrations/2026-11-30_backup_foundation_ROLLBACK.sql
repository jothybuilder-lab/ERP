-- ROLLBACK for 2026-11-30_backup_foundation.sql — run ONLY with the owner's explicit approval.
--
-- Removes the backup triggers and functions so the database behaves exactly as before the migration
-- (deletes no longer write tombstones, TRUNCATE is no longer blocked).
-- It deletes NO data: every backup table and row (tombstones, ledgers, staged snapshots) is kept,
-- so the migration can be re-applied later without losing history.
BEGIN;

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.relname AS tbl, t.tgname AS trg
      FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = current_schema() AND t.tgname LIKE 'jb_backup%' AND NOT t.tgisinternal
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', r.trg, r.tbl);
  END LOOP;
END $$;

DROP FUNCTION IF EXISTS jb_backup_tombstone_on_delete();
DROP FUNCTION IF EXISTS jb_backup_reference_cleared();
DROP FUNCTION IF EXISTS jb_backup_block_truncate();
DROP FUNCTION IF EXISTS jb_backup_block_mutation();
DROP FUNCTION IF EXISTS jb_backup_block_delete();
DROP FUNCTION IF EXISTS jb_backup_state_guard();
DROP FUNCTION IF EXISTS jb_backup_project_state_guard();
DROP FUNCTION IF EXISTS jb_backup_daily_guard();
DROP FUNCTION IF EXISTS jb_backup_chunk_delete_guard();
DROP FUNCTION IF EXISTS jb_backup_ensure_trigger(TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS jb_backup_insert_tombstone(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB);
DROP FUNCTION IF EXISTS jb_backup_parent_project(TEXT, TEXT);
DROP FUNCTION IF EXISTS jb_backup_current_incarnation();

COMMIT;
