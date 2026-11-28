/**
 * Explicit, interactive Admin provisioning.
 *
 *   npm run admin:provision
 *
 * Creates ONE Admin account after you confirm it. It never runs automatically, never resets or
 * overwrites an existing account, never prints or stores a plain-text password, and refuses duplicates.
 *
 * Reads DATABASE_URL from backend/.env (or the environment). Only the database HOST is displayed so you
 * can see which database you are about to modify.
 */
import readline from 'readline';
import { prisma, disconnectPrisma } from '../src/lib/prisma';
import { hashPassword } from '../src/utils/crypto';
import { validatePasswordPolicy } from '../src/utils/passwordPolicy';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function ask(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) =>
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    })
  );
}

/** Reads a line without echoing keystrokes. */
function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) {
      // Non-interactive stdin cannot hide input; refuse rather than leak a password into logs.
      console.error('A password must be entered in an interactive terminal (TTY).');
      process.exit(1);
    }
    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.removeListener('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          stdin.setRawMode(false);
          process.stdout.write('\n');
          process.exit(130);
        }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on('data', onData);
  });
}

function dbHost(): string {
  try {
    return new URL(process.env.DATABASE_URL || '').hostname || 'unknown';
  } catch {
    return 'unknown';
  }
}

async function main() {
  console.log('=== Jothy Builder: provision Admin account ===');
  console.log(`Target database host: ${dbHost()}`);
  console.log('This creates a NEW Admin user. Existing users and passwords are never modified.\n');

  const fullName = await ask('Full name: ');
  if (fullName.length < 2) throw new Error('Full name is required (min 2 characters).');

  const email = (await ask('Email address: ')).toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) throw new Error('Invalid email address.');

  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true } });
  if (existing) {
    throw new Error(`An account with email ${email} already exists (${existing.role}). Nothing was changed.`);
  }

  const phone = (await ask('Phone (optional): ')) || null;

  const password = await askHidden('Password (min 12 chars, hidden): ');
  const policyError = validatePasswordPolicy(password, { email, fullName });
  if (policyError) throw new Error(policyError);
  const confirm = await askHidden('Confirm password: ');
  if (confirm !== password) throw new Error('Passwords do not match.');

  console.log(`\nAbout to create ADMIN account:\n  Name : ${fullName}\n  Email: ${email}\n  DB   : ${dbHost()}`);
  const answer = await ask('Type "yes" to create this account: ');
  if (answer.toLowerCase() !== 'yes') {
    console.log('Cancelled. Nothing was created.');
    return;
  }

  const passwordHash = await hashPassword(password);
  const user = await prisma.user.create({
    data: { fullName, email, phone, passwordHash, role: 'ADMIN', isActive: true },
    select: { id: true, email: true },
  });

  await prisma.auditLog
    .create({
      data: {
        action: 'ADMIN_PROVISIONED',
        entityType: 'USER',
        entityId: user.id,
        userEmail: 'provision_admin script',
        details: `Admin account ${user.email} created via backend/scripts/provision_admin.ts.`,
      },
    })
    .catch(() => undefined);

  console.log(`\nAdmin account created: ${user.email} (id ${user.id}).`);
}

main()
  .catch((err) => {
    console.error(`\nError: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });
