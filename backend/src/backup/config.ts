/** Backup system configuration. Every value has a safe default; nothing here enables production writes by itself. */

function num(name: string, fallback: number): number {
  const v = Number((process.env[name] || '').trim());
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

export const APP_TAG = 'jb-erp-backup';
export const FORMAT_VERSION = 1;
export const BACKUP_TIMEZONE = 'Asia/Kolkata';
/** GitHub Actions schedule (UTC). 20:30 UTC == 02:00 IST. */
export const SCHEDULE_CRON_UTC = '30 20 * * *';

export const FOLDER_NAMES = {
  projects: 'Projects',
  daily: 'Daily Complete Backups',
} as const;
export const PROJECT_FILE_NAME = 'project-data.json';
export const DELETED_PROJECT_FILE_NAME = 'deleted-project-record.json';

export const backupConfig = {
  get chunkChars() { return num('BACKUP_CHUNK_CHARS', 512 * 1024); },
  get leaseMs() { return num('BACKUP_LEASE_MS', 5 * 60_000); },
  get sliceMs() { return num('BACKUP_SLICE_MS', 40_000); },
  get requestTimeoutMs() { return num('BACKUP_DRIVE_TIMEOUT_MS', 90_000); },
  get stagingRetentionDays() { return num('BACKUP_STAGING_RETENTION_DAYS', 14); },
  get retryBaseMs() { return num('BACKUP_RETRY_BASE_MS', 5_000); },
  get maxItemAttempts() { return num('BACKUP_MAX_ITEM_ATTEMPTS', 5); },
  get quotaMinFreeBytes() { return num('BACKUP_QUOTA_MIN_FREE_BYTES', 200 * 1024 * 1024); },
  get quotaWarnRatio() { return Math.min(0.99, num('BACKUP_QUOTA_WARN_RATIO', 0.9)); },
  get multipartLimitBytes() { return num('BACKUP_MULTIPART_LIMIT_BYTES', 4 * 1024 * 1024); },
  get missedDatesLookbackDays() { return num('BACKUP_MISSED_LOOKBACK_DAYS', 60); },
};

export type BackupEnvironment = 'production' | 'sandbox' | 'unset';

/**
 * BACKUP_ENVIRONMENT must be set explicitly. "sandbox" is refused when NODE_ENV=production so a production server
 * can never fall into the weaker sandbox identity rules.
 */
export function backupEnvironment(): BackupEnvironment {
  const v = (process.env.BACKUP_ENVIRONMENT || '').trim().toLowerCase();
  if (v === 'production') return 'production';
  if (v === 'sandbox' && process.env.NODE_ENV !== 'production') return 'sandbox';
  return 'unset';
}

export function expectedIdentityFromEnv(): string | null {
  const v = (process.env.BACKUP_EXPECTED_DB_IDENTITY || '').trim();
  return v || null;
}

/** Optional: production root folder id; sandbox mode refuses to write into it. */
export function productionRootFolderId(): string | null {
  const v = (process.env.BACKUP_PRODUCTION_ROOT_FOLDER_ID || '').trim();
  return v || null;
}
