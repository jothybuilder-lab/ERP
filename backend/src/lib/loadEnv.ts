import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

/**
 * Loads local environment files without touching Vitest's isolated test environment
 * or overriding explicit shell/platform variables (such as Render env vars).
 * Precedence: process.env > root .env.local (managed by `neon deploy`/`checkout`) > backend/.env.
 */
if (process.env.NODE_ENV !== 'test') {
  const preExisting = new Set(
    Object.keys(process.env).filter((k) => process.env[k] !== undefined)
  );

  const loadIfPresent = (filePath: string, allowOverwriteLoaded = false) => {
    if (!fs.existsSync(filePath)) return;
    const parsed = dotenv.parse(fs.readFileSync(filePath));
    for (const [k, v] of Object.entries(parsed)) {
      if (preExisting.has(k)) continue;
      if (allowOverwriteLoaded || process.env[k] === undefined) {
        process.env[k] = v;
      }
    }
  };

  const backendEnv = path.resolve(__dirname, '../../.env');
  const rootEnvLocal = path.resolve(__dirname, '../../../.env.local');
  loadIfPresent(backendEnv, false);
  loadIfPresent(rootEnvLocal, true);

  if (!preExisting.has('DIRECT_URL') && process.env.DATABASE_URL_UNPOOLED) {
    process.env.DIRECT_URL = process.env.DATABASE_URL_UNPOOLED;
  }
}
