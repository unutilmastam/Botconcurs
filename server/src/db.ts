import mysql from 'mysql2/promise';
import { existsSync } from 'node:fs';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';

export type Db = Pool;
export type Conn = Pool | PoolConnection;
export type Row = RowDataPacket & Record<string, unknown>;

const SOCKETS = ['/var/lib/mysql/mysql.sock', '/run/mysqld/mysqld.sock', '/var/run/mysqld/mysqld.sock', '/tmp/mysql.sock'];

/**
 * cPanel MySQL 8: caching_sha2_password TCP (TLSsiz) ulanishda parolni rad etadi.
 * Baza shu serverda bo'lsa — unix socket orqali ulanamiz (xavfsiz, tezroq).
 */
export function localSocket(url: string, exists: (p: string) => boolean = existsSync): string | undefined {
  let u: URL;
  try { u = new URL(url); } catch { return undefined; }
  if (u.searchParams.has('socketPath') || u.searchParams.has('ssl')) return undefined;
  // MySQL odati: "localhost" — socket; 127.0.0.1 — TCP (ruxsatlar boshqacha bo'lishi mumkin)
  if (u.hostname !== 'localhost') return undefined;
  return SOCKETS.find((p) => exists(p));
}

export function createDb(url: string): Pool {
  const socketPath = process.env.NODE_ENV === 'test' ? undefined : localSocket(url);
  return mysql.createPool({
    uri: url,
    ...(socketPath ? { socketPath } : {}),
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
