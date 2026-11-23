import dns from 'dns';
dns.setDefaultResultOrder('ipv4first');

import dotenv from 'dotenv';
dotenv.config();

import app from './app';
import { prisma } from './lib/prisma';

const PORT = process.env.PORT || 5000;

const server = app.listen(PORT, () => {
  console.log(`[Jothy Builder ERP] Server running on port ${PORT}`);
  prisma.$connect()
    .then(() => {
      console.log('[Jothy Builder ERP] PostgreSQL (Neon) connected and ready.');
    })
    .catch((err) => {
      console.warn('[Jothy Builder ERP] PostgreSQL connection initializing or waking up:', err.message);
    });
});

const gracefulShutdown = async () => {
  console.log('[Jothy Builder ERP] Shutting down gracefully...');
  await prisma.$disconnect().catch(() => {});
  server.close(() => {
    process.exit(0);
  });
};

process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);



