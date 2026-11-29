import { Prisma, PrismaClient } from '@prisma/client';
import { prisma } from '../lib/prisma';

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Atomically returns the next number of a named sequence. A single INSERT ... ON CONFLICT DO UPDATE
 * statement is race-free: concurrent callers each get a distinct value, and values are never handed
 * out twice, so deleting or reversing a record can never cause its number to be reused.
 *
 * `firstValue` (a number or a lazy lookup) is only used when the sequence does not exist yet; callers pass
 * "highest number already in the data + 1" so existing records keep their numbering and new ones continue after them.
 */
export async function nextSequence(
  key: string,
  firstValue: number | (() => Promise<number>),
  db: Db = prisma
): Promise<number> {
  // Fast path: the sequence already exists.
  const existing = await db.$queryRaw<Array<{ value: number }>>(Prisma.sql`
    UPDATE "SequenceCounter" SET "value" = "value" + 1, "updatedAt" = CURRENT_TIMESTAMP
    WHERE "key" = ${key} RETURNING "value"
  `);
  if (existing.length) return Number(existing[0].value);

  // First use: start after the highest number already present in the data. If two requests race here,
  // ON CONFLICT turns the loser into an increment, so the numbers still differ.
  const seed = typeof firstValue === 'function' ? await firstValue() : firstValue;
  const rows = await db.$queryRaw<Array<{ value: number }>>(Prisma.sql`
    INSERT INTO "SequenceCounter" ("key", "value", "updatedAt")
    VALUES (${key}, ${seed}, CURRENT_TIMESTAMP)
    ON CONFLICT ("key") DO UPDATE
      SET "value" = "SequenceCounter"."value" + 1, "updatedAt" = CURRENT_TIMESTAMP
    RETURNING "value"
  `);
  return Number(rows[0].value);
}

/** Highest trailing integer among values matching `^prefix(\d+)$`, or 0. */
export function maxSuffix(values: Array<string | null | undefined>, prefix: string): number {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^${escaped}(\\d+)$`);
  let max = 0;
  for (const v of values) {
    const m = v ? re.exec(v) : null;
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max;
}

export function isUniqueViolation(err: unknown, field?: string): boolean {
  const e = err as { code?: string; meta?: { target?: unknown } };
  if (e?.code !== 'P2002') return false;
  if (!field) return true;
  const target = e.meta?.target;
  return Array.isArray(target) ? target.includes(field) : typeof target === 'string' ? target.includes(field) : true;
}
