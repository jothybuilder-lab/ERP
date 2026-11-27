import dns from 'dns';
dns.setDefaultResultOrder('ipv4first');

import 'dotenv/config';
import app from './app';
import { prisma, disconnectPrisma, withRetry } from './lib/prisma';
import { ensureDefaultUsersExist } from './controllers/auth.controller';

const PORT = process.env.PORT || 5000;

const server = app.listen(PORT, () => {
  console.log(`[Jothy Builder ERP] Server running on port ${PORT}`);
  withRetry(() => prisma.$queryRawUnsafe('SELECT 1'))
    .then(async () => {
      console.log('[Jothy Builder ERP] PostgreSQL (Neon) connected and ready.');
      await ensureDefaultUsersExist();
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
