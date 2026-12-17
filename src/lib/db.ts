import 'server-only';
import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';

declare global {
  // eslint-disable-next-line no-var
  var __skylinePool: Pool | undefined;
}

/**
 * MySQL 8 signs in with caching_sha2_password. Without TLS the driver must fetch the server's key,
 * which is only safe when the database is on the same machine (localhost), so that is allowed automatically.
 * For a database on another machine use DB_SSL=1, or DB_ALLOW_PUBLIC_KEY_RETRIEVAL=1 on a trusted network.
 */
export function dbSecurity(url: string): { allowPublicKeyRetrieval?: boolean; ssl?: { rejectUnauthorized: boolean } } {
  const host = (() => { try { return new URL(url).hostname; } catch { return ''; } })();
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host);
  if (process.env.DB_SSL === '1') return { ssl: { rejectUnauthorized: process.env.DB_SSL_INSECURE !== '1' } };
  return local || process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === '1' ? { allowPublicKeyRetrieval: true } : {};
}

function createPool(): Pool {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');
  return mysql.createPool({
    uri: url,
    connectionLimit: 10,
    dateStrings: true, // DATE / DATETIME come back as strings, no timezone surprises
    decimalNumbers: true, // DECIMAL columns come back as numbers
    charset: 'utf8mb4',
    ...dbSecurity(url),
  });
}

export const pool: Pool = global.__skylinePool ?? createPool();
if (process.env.NODE_ENV !== 'production') global.__skylinePool = pool;

type Conn = Pool | PoolConnection;
export type Params = (string | number | null | boolean | Date | Buffer)[];

/** SELECT → rows. Always use ? placeholders, never string concatenation. */
export async function q<T = Record<string, unknown>>(sql: string, params: Params = [], conn: Conn = pool): Promise<T[]> {
  const [rows] = await conn.query<RowDataPacket[]>(sql, params);
  return rows as unknown as T[];
}

export async function one<T = Record<string, unknown>>(sql: string, params: Params = [], conn: Conn = pool): Promise<T | null> {
  const rows = await q<T>(sql, params, conn);
  return rows[0] ?? null;
}

/** INSERT / UPDATE / DELETE → { insertId, affectedRows } */
export async function exec(sql: string, params: Params = [], conn: Conn = pool) {
  const [res] = await conn.query<ResultSetHeader>(sql, params);
  return { insertId: res.insertId, affectedRows: res.affectedRows };
}

/** Run several statements so that either all are saved or none are. */
export async function tx<T>(fn: (c: PoolConnection) => Promise<T>): Promise<T> {
  const c = await pool.getConnection();
  try {
    await c.beginTransaction();
    const out = await fn(c);
    await c.commit();
    return out;
  } catch (e) {
    await c.rollback();
    throw e;
  } finally {
    c.release();
  }
}

/** Next number in a named series (receipt numbers, registration numbers). Safe under concurrency. */
/** Call inside tx(): the row stays locked until the transaction ends. */
export async function nextCounter(key: string, conn: PoolConnection): Promise<number> {
  await conn.query('INSERT INTO counters (`key`, value) VALUES (?, 1) ON DUPLICATE KEY UPDATE value = value + 1', [key]);
  const [rows] = await conn.query<RowDataPacket[]>('SELECT value FROM counters WHERE `key` = ? FOR UPDATE', [key]);
  return Number(rows[0].value);
}
