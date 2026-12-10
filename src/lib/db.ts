import 'server-only';
import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';

declare global {
  // eslint-disable-next-line no-var
  var __skylinePool: Pool | undefined;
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
  });
}

export const pool: Pool = global.__skylinePool ?? createPool();
if (process.env.NODE_ENV !== 'production') global.__skylinePool = pool;

type Conn = Pool | PoolConnection;
export type Params = (string | number | null | boolean | Date)[];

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
