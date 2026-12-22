import 'server-only';
import fs from 'node:fs/promises';
import path from 'node:path';
import mysql, { type Connection, type RowDataPacket } from 'mysql2/promise';
import { dbSecurity } from './db';

/**
 * Database updates ("migrations"): the numbered files in database/migrations, run once each, in order.
 * Which ones ran is kept in the schema_migrations table.
 * The same rules are used by scripts/db.mjs (npm run db:migrate / db:reset).
 */

export const MIG_DIR = path.join(process.cwd(), 'database', 'migrations');

/** For databases made before schema_migrations existed: how to recognise that a file already ran. */
const SIGNS: Record<string, string> = {
  '001': "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'users'",
  '002': "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'agents'",
  '003': "SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'bookings' AND column_name = 'gsl_code'",
  '004': "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'audit_log'",
  '005': "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'login_attempts'",
  '006': "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'payment_allocations'",
  '007': "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'app_settings'",
  '008': "SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'notif_seen_at'",
  '009': "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'plot_reservations'",
  '010': "SELECT COUNT(*) AS n FROM roles WHERE name = 'Manager' AND permissions LIKE '%customers.edit%'",
  '011': "SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'marla_sqft'",
  '012': "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'land_purchases'",
  '013': "SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_transfers' AND column_name = 'to_gsl_code'",
  '014': "SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'fin_gsl' AND column_name = 'parent_code'",
  '015': "SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'customer_photos' AND column_name = 'kind'",
  '016': "SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'payments' AND column_name = 'reverses_id'",
  '017': "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'share_links'",
  '018': "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'ip_rules'",
};

export async function connect(): Promise<Connection> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  return mysql.createConnection({ uri: url, multipleStatements: true, dateStrings: true, charset: 'utf8mb4', ...dbSecurity(url) });
}

export async function migrationFiles(): Promise<string[]> {
  return (await fs.readdir(MIG_DIR)).filter((f) => /^\d{3}_.+\.sql$/.test(f)).sort();
}

async function count(c: Connection, sql: string) {
  try {
    const [r] = await c.query<RowDataPacket[]>(sql);
    return Number(r[0]?.n || 0);
  } catch {
    return 0;
  }
}

/** Make sure schema_migrations exists; on an older database, record the files that already ran. */
async function ensureLog(c: Connection) {
  await c.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name VARCHAR(120) PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, applied_by VARCHAR(60) NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  if ((await count(c, 'SELECT COUNT(*) AS n FROM schema_migrations')) > 0) return;
  for (const f of await migrationFiles()) {
    const sign = SIGNS[f.slice(0, 3)];
    if (sign && (await count(c, sign)) > 0) await c.query('INSERT IGNORE INTO schema_migrations (name, applied_by) VALUES (?, ?)', [f, 'found existing']);
  }
}

export type MigStatus = { name: string; applied: boolean; applied_at: string | null; applied_by: string | null };

export async function migrationStatus(): Promise<MigStatus[]> {
  const c = await connect();
  try {
    await ensureLog(c);
    const [rows] = await c.query<RowDataPacket[]>('SELECT name, applied_at, applied_by FROM schema_migrations');
    return (await migrationFiles()).map((f) => {
      const r = rows.find((x) => x.name === f);
      return { name: f, applied: !!r, applied_at: r?.applied_at ?? null, applied_by: r?.applied_by ?? null };
    });
  } finally {
    await c.end();
  }
}

/** Run every file not yet applied, in order. Stops at the first error and says which file. */
export async function runPending(by: string): Promise<{ ran: string[]; error: string | null }> {
  const c = await connect();
  const ran: string[] = [];
  try {
    await ensureLog(c);
    const [done] = await c.query<RowDataPacket[]>('SELECT name FROM schema_migrations');
    const applied = new Set(done.map((r) => r.name));
    for (const f of await migrationFiles()) {
      if (applied.has(f)) continue;
      try {
        await c.query(await fs.readFile(path.join(MIG_DIR, f), 'utf8'));
      } catch (e) {
        return { ran, error: `${f}: ${(e as Error).message}` };
      }
      await c.query('INSERT INTO schema_migrations (name, applied_by) VALUES (?, ?)', [f, by]);
      ran.push(f);
    }
    return { ran, error: null };
  } finally {
    await c.end();
  }
}

/** Every table the Skyline files create (other tables in the same database are never touched). */
async function skylineTables(): Promise<string[]> {
  const names = new Set<string>(['schema_migrations']);
  for (const f of await migrationFiles()) {
    const sql = await fs.readFile(path.join(MIG_DIR, f), 'utf8');
    for (const m of sql.matchAll(/CREATE TABLE IF NOT EXISTS `?(\w+)`?/gi)) names.add(m[1]);
  }
  return [...names];
}

const esc = (c: Connection, v: unknown) => (v === null || v === undefined ? 'NULL' : c.escape(v));

/** A plain SQL backup (structure and data) of the Skyline tables. */
export async function backupSql(): Promise<string> {
  const c = await connect();
  try {
    const wanted = new Set(await skylineTables());
    const [tabs] = await c.query<RowDataPacket[]>("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' ORDER BY table_name");
    const out: string[] = [
      `-- Skyline Homes backup · ${new Date().toISOString()}`,
      '-- Restore: select the database in phpMyAdmin → Import this file (it replaces the Skyline tables).',
      'SET NAMES utf8mb4;', 'SET FOREIGN_KEY_CHECKS = 0;', '',
    ];
    for (const { t } of tabs) {
      if (!wanted.has(t)) continue;
      const [[create]] = await c.query<RowDataPacket[]>(`SHOW CREATE TABLE \`${t}\``);
      out.push(`DROP TABLE IF EXISTS \`${t}\`;`, `${create['Create Table']};`);
      const [rows] = await c.query<RowDataPacket[]>(`SELECT * FROM \`${t}\``);
      for (let i = 0; i < rows.length; i += 200) {
        const chunk = rows.slice(i, i + 200);
        const cols = Object.keys(chunk[0]).map((k) => `\`${k}\``).join(', ');
        out.push(`INSERT INTO \`${t}\` (${cols}) VALUES\n` + chunk.map((r) => '(' + Object.values(r).map((v) => esc(c, v)).join(', ') + ')').join(',\n') + ';');
      }
      out.push('');
    }
    out.push('SET FOREIGN_KEY_CHECKS = 1;');
    return out.join('\n');
  } finally {
    await c.end();
  }
}

/** Delete every Skyline table and its data, then run all files again (fresh database with the starting data). */
export async function resetDatabase(by: string): Promise<{ ran: string[]; error: string | null }> {
  const c = await connect();
  try {
    const tables = await skylineTables();
    await c.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const t of tables) await c.query(`DROP TABLE IF EXISTS \`${t}\``);
    await c.query('SET FOREIGN_KEY_CHECKS = 1');
  } finally {
    await c.end();
  }
  return runPending(by);
}
