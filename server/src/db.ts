import mysql from 'mysql2/promise';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';

export type Db = Pool;
export type Conn = Pool | PoolConnection;
export type Row = RowDataPacket & Record<string, unknown>;

export function createDb(url: string): Pool {
  return mysql.createPool({
    uri: url,
    connectionLimit: 8,
    timezone: 'Z',
    dateStrings: false,
    supportBigNumbers: true,
    bigNumberStrings: false,
    charset: 'utf8mb4',
  });
}

export async function all<T = Row>(c: Conn, sql: string, params: unknown[] = []): Promise<T[]> {
  const [rows] = await c.query<RowDataPacket[]>(sql, params);
  return rows as unknown as T[];
}

export async function one<T = Row>(c: Conn, sql: string, params: unknown[] = []): Promise<T | null> {
  const r = await all<T>(c, sql, params);
  return r[0] ?? null;
}

export async function run(c: Conn, sql: string, params: unknown[] = []): Promise<ResultSetHeader> {
  const [r] = await c.query<ResultSetHeader>(sql, params);
  return r;
}

export async function tx<T>(db: Pool, fn: (c: PoolConnection) => Promise<T>): Promise<T> {
  const c = await db.getConnection();
  try {
    await c.beginTransaction();
    const out = await fn(c);
    await c.commit();
    return out;
  } catch (e) {
    await c.rollback().catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}
