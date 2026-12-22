// Database commands (reads DATABASE_URL from .env):
//   npm run db:migrate   create / update the database: runs every file in database/migrations not run yet
//   npm run db:setup     the same (kept for older instructions)
//   npm run db:reset     DELETE ALL Skyline data, then run every file again (asks you to type RESET ALL DATA)
//   npm run db:status    list the files and whether they ran
//   npm run db:backup    save a backup in the backups folder
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline/promises';
import mysql from 'mysql2/promise';

const cmd = process.argv[2] || 'migrate';
const MIG = path.join(process.cwd(), 'database', 'migrations');

// a strong random AUTH_SECRET (signs the login cookie) if .env still has the example one
const envPath = path.join(process.cwd(), '.env');
if (fs.existsSync(envPath)) {
  const env = fs.readFileSync(envPath, 'utf8');
  const cur = /^AUTH_SECRET\s*=\s*"?([^"\r\n]*)"?/m.exec(env)?.[1] ?? '';
  if (cur.length < 32 || cur.startsWith('change-this')) {
    const fresh = crypto.randomBytes(48).toString('base64url');
    fs.writeFileSync(envPath, /^AUTH_SECRET\s*=.*$/m.test(env) ? env.replace(/^AUTH_SECRET\s*=.*$/m, `AUTH_SECRET="${fresh}"`) : env.trimEnd() + `\nAUTH_SECRET="${fresh}"\n`);
    console.log('A new random AUTH_SECRET was written to .env (restart the app if it is running).');
  }
}

const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL is missing. Copy .env.example to .env and fill it in.'); process.exit(1); }
const u = new URL(url);
const db = decodeURIComponent(u.pathname.replace(/^\//, ''));
// MySQL 8 (caching_sha2_password) without TLS needs the server's key: allowed for a database on this machine.
// Another machine: DB_SSL=1 (TLS), or DB_ALLOW_PUBLIC_KEY_RETRIEVAL=1 on a trusted network.
const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(u.hostname);
const security = process.env.DB_SSL === '1' ? { ssl: { rejectUnauthorized: process.env.DB_SSL_INSECURE !== '1' } }
  : local || process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === '1' ? { allowPublicKeyRetrieval: true } : {};
const base = { host: u.hostname, port: Number(u.port || 3306), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), multipleStatements: true, charset: 'utf8mb4', dateStrings: true, ...security };

let c;
try {
  const server = await mysql.createConnection(base);
  await server.query(`CREATE DATABASE IF NOT EXISTS \`${db}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`).catch(() => {}); // a hosting account may not allow this; the database then must exist
  await server.end();
  c = await mysql.createConnection({ ...base, database: db });
} catch (e) {
  if (e.code === 'ECONNREFUSED') console.error(`Cannot reach MySQL at ${base.host}:${base.port}. Start MySQL and try again.`);
  else if (e.code === 'ER_ACCESS_DENIED_ERROR') console.error('MySQL refused the username/password in DATABASE_URL (.env).');
  else if (/public key/i.test(e.message || '')) console.error('MySQL 8 needs a secure sign-in for a database on another machine. Add DB_SSL=1 to .env (or DB_ALLOW_PUBLIC_KEY_RETRIEVAL=1 on a trusted network), or use host 127.0.0.1 if MySQL runs on this computer.');
  else if (e.code === 'ER_BAD_DB_ERROR') console.error(`Database "${db}" does not exist. Create it (e.g. in phpMyAdmin) and run this again.`);
  else console.error(e.message);
  process.exit(1);
}

const files = fs.readdirSync(MIG).filter((f) => /^\d{3}_.+\.sql$/.test(f)).sort();
const n = async (sql) => { try { const [r] = await c.query(sql); return Number(r[0]?.n || 0); } catch { return 0; } };
// recognising files that already ran on a database made before schema_migrations existed (same as src/lib/migrate.ts)
const SIGNS = {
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
async function ensureLog() {
  await c.query('CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(120) PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, applied_by VARCHAR(60) NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
  if (await n('SELECT COUNT(*) AS n FROM schema_migrations')) return;
  for (const f of files) if (SIGNS[f.slice(0, 3)] && (await n(SIGNS[f.slice(0, 3)]))) await c.query('INSERT IGNORE INTO schema_migrations (name, applied_by) VALUES (?, ?)', [f, 'found existing']);
}
async function migrate() {
  await ensureLog();
  const [done] = await c.query('SELECT name FROM schema_migrations');
  const applied = new Set(done.map((r) => r.name));
  let ran = 0;
  for (const f of files) {
    if (applied.has(f)) continue;
    process.stdout.write(`  running ${f} … `);
    try { await c.query(fs.readFileSync(path.join(MIG, f), 'utf8')); } catch (e) { console.log('FAILED'); console.error(`  ${e.message}`); process.exit(1); }
    await c.query('INSERT INTO schema_migrations (name, applied_by) VALUES (?, ?)', [f, 'npm']);
    console.log('ok');
    ran++;
  }
  console.log(ran ? `Done: ${ran} update(s) applied to "${db}".` : `"${db}" is already up to date.`);
}
function tables() {
  const set = new Set(['schema_migrations']);
  for (const f of files) for (const m of fs.readFileSync(path.join(MIG, f), 'utf8').matchAll(/CREATE TABLE IF NOT EXISTS `?(\w+)`?/gi)) set.add(m[1]);
  return [...set];
}
async function backup(tag) {
  const want = new Set(tables());
  const [tabs] = await c.query("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' ORDER BY table_name");
  const out = [`-- Skyline Homes backup · ${new Date().toISOString()}`, 'SET NAMES utf8mb4;', 'SET FOREIGN_KEY_CHECKS = 0;', ''];
  for (const { t } of tabs) {
    if (!want.has(t)) continue;
    const [[cr]] = await c.query(`SHOW CREATE TABLE \`${t}\``);
    out.push(`DROP TABLE IF EXISTS \`${t}\`;`, `${cr['Create Table']};`);
    const [rows] = await c.query(`SELECT * FROM \`${t}\``);
    for (let i = 0; i < rows.length; i += 200) {
      const ch = rows.slice(i, i + 200);
      out.push(`INSERT INTO \`${t}\` (${Object.keys(ch[0]).map((k) => `\`${k}\``).join(', ')}) VALUES\n` + ch.map((r) => '(' + Object.values(r).map((v) => (v === null ? 'NULL' : c.escape(v))).join(', ') + ')').join(',\n') + ';');
    }
    out.push('');
  }
  out.push('SET FOREIGN_KEY_CHECKS = 1;');
  fs.mkdirSync('backups', { recursive: true });
  const file = path.join('backups', `skyline-${tag}-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.sql`);
  fs.writeFileSync(file, out.join('\n'));
  return file;
}

if (cmd === 'migrate' || cmd === 'setup') await migrate();
else if (cmd === 'status') {
  await ensureLog();
  const [done] = await c.query('SELECT name, applied_at FROM schema_migrations');
  for (const f of files) { const d = done.find((r) => r.name === f); console.log(`${d ? 'applied ' : 'PENDING '} ${f}${d ? '  ' + d.applied_at : ''}`); }
} else if (cmd === 'backup') console.log('Backup saved:', await backup('manual'));
else if (cmd === 'reset') {
  const yes = process.argv.includes('--yes');
  if (!yes) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const a = await rl.question(`This DELETES ALL Skyline data in "${db}" and starts again.\nType RESET ALL DATA to continue: `);
    rl.close();
    if (a.trim() !== 'RESET ALL DATA') { console.log('Cancelled. Nothing was changed.'); process.exit(0); }
  }
  console.log('Backup saved:', await backup('before-reset'));
  await c.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const t of tables()) await c.query(`DROP TABLE IF EXISTS \`${t}\``);
  await c.query('SET FOREIGN_KEY_CHECKS = 1');
  console.log('All Skyline tables deleted. Running every update file:');
  await migrate();
  console.log('Fresh database ready. Open the site to create the Super Admin.');
} else { console.error(`Unknown command "${cmd}". Use migrate, status, backup or reset.`); process.exit(1); }
await c.end();
