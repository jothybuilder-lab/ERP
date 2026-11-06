import { prisma } from '../src/lib/prisma';
import { hashPassword } from '../src/utils/crypto';

async function provision() {
  console.log('Provisioning users in database...');
  const passwordHash = await hashPassword('SecurePass123!');

  const admin = await prisma.user.upsert({
    where: { email: 'admin@jyothibuilders.com' },
    update: {
      passwordHash,
      role: 'ADMIN',
      isActive: true,
    },
    create: {
      fullName: 'Managing Director (Admin)',
      email: 'admin@jyothibuilders.com',
      passwordHash,
      role: 'ADMIN',
      phone: '+91 94440 00001',
      isActive: true,
    },
  });

  const engineer = await prisma.user.upsert({
    where: { email: 'rajesh.site@jyothibuilders.com' },
    update: {
      passwordHash,
      role: 'SITE_ENGINEER',
      isActive: true,
    },
    create: {
      fullName: 'R. Rajesh (Lead Site Engineer)',
      email: 'rajesh.site@jyothibuilders.com',
      passwordHash,
      role: 'SITE_ENGINEER',
      phone: '+91 98401 22334',
      isActive: true,
    },
  });

  console.log('Users provisioned successfully:');
  console.log(`- Admin: ${admin.email} (ID: ${admin.id})`);
  console.log(`- Site Engineer: ${engineer.email} (ID: ${engineer.id})`);
}

provision()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

