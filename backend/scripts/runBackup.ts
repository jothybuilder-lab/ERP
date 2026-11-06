import { DatabaseBackupService } from '../src/utils/databaseBackup';

async function main() {
  console.log('--- Starting Jyothi Builders Database Backup Job ---');
  try {
    const backup = await DatabaseBackupService.createBackup();
    console.log('✅ Database Snapshot Successfully Created:');
    console.log(`- File: ${backup.filename}`);
    console.log(`- Path: ${backup.filepath}`);
    console.log(`- Size: ${(backup.sizeBytes / 1024).toFixed(2)} KB`);
    console.log(`- Integrity: ${backup.integrityCheck}`);
    console.log('- Record Counts:', JSON.stringify(backup.recordCounts, null, 2));
    process.exit(0);
  } catch (err: any) {
    console.error('❌ Database Backup Failed:', err.message);
    process.exit(1);
  }
}

main();

