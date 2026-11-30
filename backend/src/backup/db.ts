import { PoolClient, QueryResultRow, types as pgTypes } from 'pg';
import { pgPool } from '../lib/prisma';

/**
 * Raw pg access for the backup engine. Prisma stores DateTime as UTC in `timestamp(3)` columns, while node-pg would
 * parse `timestamp without time zone` in the process's local zone. These parsers keep UTC semantics regardless of
 * the host time zone, keep BIGINT exact (string) and keep DATE as 'YYYY-MM-DD'.
 */
const backupTypes = {
  getTypeParser(oid: number, format?: any): any {
    if (oid === 1114) return (v: string) => new Date(v.replace(' ', 'T') + 'Z');
    if (oid === 1082) return (v: string) => v;
    if (oid === 20) return (v: string) => v;
    return (pgTypes as any).getTypeParser(oid, format);
  },
};

export type Db = {
  query<R extends QueryResultRow = any>(text: string, values?: unknown[]): Promise<{ rows: R[]; rowCount: number }>;
};

function wrap(client: PoolClient): Db {
  return {
    async query(text, values) {
      const res = await client.query({ text, values: values as any[], types: backupTypes as any });
      return { rows: res.rows as any, rowCount: res.rowCount ?? 0 };
    },
  };
}

/** Timestamps written by the engine are always UTC ISO strings (timestamp(3) ignores the offset). */
export function ts(d: Date = new Date()): string {
  return d.toISOString();
}

export async function withDb<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  const client = await pgPool.connect();
  try {
    return await fn(wrap(client));
  } finally {
    client.release();
  }
}

export type Isolation = 'READ COMMITTED' | 'REPEATABLE READ';

export async function withTx<T>(fn: (db: Db) => Promise<T>, isolation: Isolation = 'READ COMMITTED'): Promise<T> {
  const client = await pgPool.connect();
  let broken = false;
  try {
    await client.query(`BEGIN ISOLATION LEVEL ${isolation}`);
    try {
      const out = await fn(wrap(client));
      await client.query('COMMIT');
      return out;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        broken = true;
      }
      throw err;
    }
  } finally {
    client.release(broken);
  }
}

export function isSerializationFailure(err: any): boolean {
  return err?.code === '40001' || err?.code === '40P01';
}

export function toNum(v: unknown): number {
  if (v === null || v === undefined) return 0;
  const n = Number(v);
  if (!Number.isSafeInteger(n)) throw new Error(`Backup counter out of safe integer range: ${String(v)}`);
  return n;
}
