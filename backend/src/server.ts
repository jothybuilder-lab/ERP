import dns from 'dns';
dns.setDefaultResultOrder('ipv4first');

import 'dotenv/config';
import app from './app';
import { prisma, disconnectPrisma, withRetry } from './lib/prisma';
import { assertJwtSecretConfigured } from './utils/crypto';

// Refuse to start without a configured JWT secret (no insecure fallback exists).
try {
  assertJwtSecretConfigured();
} catch (err: any) {
  console.error(`[Jothy Builder ERP] FATAL: ${err.message}`);
  process.exit(1);
}

const PORT = process.env.PORT || 5000;

const server = app.listen(PORT, () => {
  console.log(`[Jothy Builder ERP] Server running on port ${PORT}`);
  withRetry(() => prisma.$queryRawUnsafe('SELECT 1'))
    .then(() => {
      console.log('[Jothy Builder ERP] PostgreSQL (Neon) connected and ready.');
    })
    .catch((err) => {
      console.warn('[Jothy Builder ERP] PostgreSQL connection initializing or waking up:', err.message);
    });
});

const gracefulShutdown = async () => {
  console.log('[Jothy Builder ERP] Shutting down gracefully...');
  await disconnectPrisma();
  server.close(() => {
    process.exit(0);
  });
};

process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);
