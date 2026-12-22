'use server';
import { audited } from '@/lib/audit';
import fs from 'node:fs/promises';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { one } from '@/lib/db';
import { backupSql, resetDatabase, runPending } from '@/lib/migrate';

const go = (m: { ok?: string; err?: string; f?: string }): never =>
  redirect('/database?' + (m.err ? `err=${encodeURIComponent(m.err)}${m.f ? '&f=' + m.f : ''}` : `ok=${encodeURIComponent(m.ok!)}`));

async function superAdmin() {
  const user = await requireUser();
  if (!user.perms.includes('*')) redirect('/no-access');
  return user;
}

async function runMigrations__run() {
  const user = await superAdmin();
  const r = await runPending(user.username);
  if (r.error) go({ err: `Update stopped at ${r.error}${r.ran.length ? ` (applied first: ${r.ran.join(', ')})` : ''}` });
  go({ ok: r.ran.length ? `Applied ${r.ran.length} update(s): ${r.ran.join(', ')}` : 'The database is already up to date' });
}

/** Saves a backup on the server before anything is deleted. */
async function saveBackup(tag: string) {
  const dir = path.join(process.cwd(), 'backups');
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `skyline-${tag}-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.sql`);
  await fs.writeFile(file, await backupSql(), 'utf8');
  return path.relative(process.cwd(), file);
}

async function resetDatabase__run(fd: FormData) {
  const user = await superAdmin();
  if ((process.env.DISABLE_DB_RESET === '1' || (process.env.NODE_ENV === 'production' && process.env.ALLOW_DB_RESET !== '1'))) go({ err: 'Reset is switched off on this server. It is off on live servers unless ALLOW_DB_RESET=1 is in .env.' });
  if (String(fd.get('confirm') || '').trim() !== 'RESET ALL DATA') go({ err: 'Type RESET ALL DATA exactly to confirm', f: 'confirm' });
  const me = await one<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', [user.id]);
  if (!me || !(await bcrypt.compare(String(fd.get('password') || ''), me.password_hash))) go({ err: 'Your password is not correct', f: 'password' });
  let saved = '';
  try {
    saved = await saveBackup('before-reset');
  } catch (e) {
    go({ err: `Could not save the backup first, so nothing was deleted: ${(e as Error).message}` });
  }
  const r = await resetDatabase(user.username);
  if (r.error) go({ err: `Reset stopped at ${r.error}. Backup: ${saved}` });
  (await cookies()).delete('skyline_session');
  (await cookies()).delete('skyline_project');
  redirect('/first-run?ok=' + encodeURIComponent(`Database reset. ${r.ran.length} files ran. Backup saved on the server: ${saved}`));
}

// Every action is written as name__run and exported through audited() so it lands in the audit log.
export async function runMigrations(...args: Parameters<typeof runMigrations__run>) {
  return audited('runMigrations', runMigrations__run, args);
}
export async function resetDatabaseAction(...args: Parameters<typeof resetDatabase__run>) {
  return audited('resetDatabase', resetDatabase__run, args);
}
