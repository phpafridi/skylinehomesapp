// Creates the database (if missing) and loads database/schema.sql.
// Usage:  npm run db:setup      (reads DATABASE_URL from .env)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import mysql from 'mysql2/promise';

// a strong random AUTH_SECRET (signs the login cookie) if .env still has the example one
const envPath = path.join(process.cwd(), '.env');
if (fs.existsSync(envPath)) {
  const env = fs.readFileSync(envPath, 'utf8');
  const cur = /^AUTH_SECRET\s*=\s*"?([^"\r\n]*)"?/m.exec(env)?.[1] ?? '';
  if (cur.length < 32 || cur.startsWith('change-this')) {
    const fresh = crypto.randomBytes(48).toString('base64url');
    const next = /^AUTH_SECRET\s*=.*$/m.test(env) ? env.replace(/^AUTH_SECRET\s*=.*$/m, `AUTH_SECRET="${fresh}"`) : env.trimEnd() + `\nAUTH_SECRET="${fresh}"\n`;
    fs.writeFileSync(envPath, next);
    console.log('A new random AUTH_SECRET was written to .env');
  }
}

const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL is missing. Copy .env.example to .env and fill it in.'); process.exit(1); }
const u = new URL(url);
const db = decodeURIComponent(u.pathname.replace(/^\//, ''));
if (!db) { console.error('DATABASE_URL must end with the database name, e.g. .../skyline'); process.exit(1); }
const base = { host: u.hostname, port: Number(u.port || 3306), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), multipleStatements: true };

let server;
try { server = await mysql.createConnection(base); }
catch (e) {
  if (e.code === 'ECONNREFUSED') console.error(`Cannot reach MySQL at ${base.host}:${base.port}. Start MySQL (e.g. XAMPP Control Panel → MySQL → Start) and try again.`);
  else if (e.code === 'ER_ACCESS_DENIED_ERROR') console.error('MySQL refused the username/password in DATABASE_URL (.env). Check them.');
  else console.error(e.message);
  process.exit(1);
}
await server.query(`CREATE DATABASE IF NOT EXISTS \`${db}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
await server.end();

const conn = await mysql.createConnection({ ...base, database: db });
const [rows] = await conn.query("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = ? AND table_name = 'users'", [db]);
if (rows[0].n > 0 && !process.argv.includes('--force')) {
  console.log(`Database "${db}" already has the tables. Nothing done.`);
  console.log('To upgrade, run the files in database/migrations you have not run yet.');
  await conn.end(); process.exit(0);
}
const sql = fs.readFileSync(path.join(process.cwd(), 'database', 'schema.sql'), 'utf8');
await conn.query(sql);
await conn.end();
console.log(`Done. Database "${db}" is ready. Now run: npm run build  then  npm start`);
