import dns from 'dns';
dns.setDefaultResultOrder('ipv4first');

import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

/**
 * Normalizes DATABASE_URL for pg v8+ compatibility without weakening TLS.
 * Replaces legacy `sslmode=require` with explicit `sslmode=verify-full` unless
 * `uselibpqcompat=true` is already set, preventing pg-connection-string warnings.
 */
function normalizePgConnectionString(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.searchParams.get('sslmode') === 'require' &&
      !parsed.searchParams.has('uselibpqcompat')
    ) {
      parsed.searchParams.set('sslmode', 'verify-full');
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  pgPool: Pool | undefined;
};

function createPoolAndClient(): { pool: Pool; prisma: PrismaClient } {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is not set.');
  }

  const pool = new Pool({
    connectionString: normalizePgConnectionString(databaseUrl),
    max: 5,
    // Tear down idle sockets before Neon's 5-min auto-suspend closes them server-side
    idleTimeoutMillis: 20000,
    // Enough headroom for Neon cold-start (~2-8s), without hanging 60s+
    connectionTimeoutMillis: 15000,
    keepAlive: true,
    allowExitOnIdle: true,
  });

  // Prevent unhandled EventEmitter crashes if Neon/PgBouncer resets an idle socket
  pool.on('error', (err) => {
    console.warn('[Postgres Pool] Idle client connection closed or reset:', err.message);
  });

  const adapter = new PrismaPg(pool);
  const client = new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

  return { pool, prisma: client };
}

const instance =
  globalForPrisma.prisma && globalForPrisma.pgPool
    ? { pool: globalForPrisma.pgPool, prisma: globalForPrisma.prisma }
    : createPoolAndClient();

export const pgPool = instance.pool;
export const prisma = instance.prisma;

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
  globalForPrisma.pgPool = pgPool;
}

export async function disconnectPrisma(): Promise<void> {
  await prisma.$disconnect().catch(() => {});
  await pgPool.end().catch(() => {});
}

export function isTransientConnectionError(err: any): boolean {
  const msg = String(err?.message || '');
  const code = String(err?.code || '');
  return (
    err?.name === 'PrismaClientInitializationError' ||
    code === 'P1001' ||
    code === 'P1002' ||
    code === 'P1017' ||
    code === 'ECONNREFUSED' ||
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT' ||
    code === 'EAI_AGAIN' ||
    code === 'ENOTFOUND' ||
    code === '57P01' ||
    code === '08006' ||
    msg.includes("Can't reach database server") ||
    msg.includes('Connection refused') ||
    msg.includes('Connection terminated') ||
    msg.includes('timeout exceeded when trying to connect') ||
    msg.includes('kind: Closed')
  );
}

/**
 * Executes a Prisma query with automatic retry on transient connection /
 * Neon cold-start wake-up errors using exponential backoff.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  maxAttempts = 3,
  baseDelayMs = 1000,
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;

      if (!isTransientConnectionError(err) || attempt === maxAttempts) {
        throw err;
      }

      const delay = baseDelayMs * Math.pow(2, attempt - 1); // 1s, 2s
      console.warn(
        `[Prisma] DB connection attempt ${attempt}/${maxAttempts} failed — ` +
          `retrying in ${delay}ms… (${err?.message || err?.code || 'unknown'})`,
      );
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw lastError;
}

export default prisma;
