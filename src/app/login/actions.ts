'use server';
import { audited } from '@/lib/audit';
import bcrypt from 'bcryptjs';
import { redirect } from 'next/navigation';
import { exec, one } from '@/lib/db';
import { createSession, destroySession } from '@/lib/auth';
import { clientIp, ipBlockedMessage, ipFailure, loginBlocked, recordLogin } from '@/lib/security';

// compared against when the username does not exist, so a wrong username takes as long as a wrong password
let dummyHash = '';
const dummy = () => (dummyHash ||= bcrypt.hashSync('not-a-real-password', 10));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function login__run(_: unknown, fd: FormData): Promise<{ error: string }> {
  const username = String(fd.get('username') || '').trim().toLowerCase().slice(0, 60);
  const password = String(fd.get('password') || '').slice(0, 200);
  const sec = process.env.AUTH_SECRET || '';
  if (sec.length < 32 || sec.startsWith('change-this')) return { error: 'Sign-in is switched off: AUTH_SECRET in .env is missing or still the example. Run "npm run db:setup" (it creates one) and restart the app.' };
  const ip = await clientIp();
  const ipBlock = await ipBlockedMessage(ip, 'LOGIN');
  if (ipBlock) { await wait(300); return { error: ipBlock }; }
  if (!/^[a-z0-9._-]{3,60}$/.test(username) || !password) {
    if (username || password) await ipFailure(ip, username || '(empty)');
    await wait(400);
    return { error: 'Wrong username or password' };
  }
  const blocked = await loginBlocked(username, ip);
  if (blocked) return { error: blocked };

  const u = await one<{ id: number; password_hash: string; active: number }>('SELECT id, password_hash, active FROM users WHERE username = ?', [username]);
  const good = await bcrypt.compare(password, u?.password_hash || dummy());
  if (!u || !good) {
    const left = await recordLogin(username, ip, false);
    await wait(500 + Math.floor(Math.random() * 400)); // slows down password guessing
    const nowBlocked = await ipBlockedMessage(ip, 'LOGIN');
    if (nowBlocked) return { error: nowBlocked };
    if (u && left === 0) return { error: (await loginBlocked(username, ip)) || 'Too many wrong passwords. Try again later.' };
    return { error: u && left <= 2 ? `Wrong username or password. ${left} attempt${left === 1 ? '' : 's'} left before the account is locked.` : 'Wrong username or password' };
  }
  if (!u.active) return { error: 'This account is disabled. Contact the Super Admin.' };
  await recordLogin(username, ip, true);
  await exec('UPDATE users SET last_login_at = NOW() WHERE id = ?', [u.id]);
  await createSession(u.id);
  redirect('/dashboard');
}

async function logout__run() {
  await destroySession();
  redirect('/login');
}

// Every action is written to the audit log (who, what was entered, result)
export async function login(...args: Parameters<typeof login__run>) {
  return audited('login', login__run, args);
}
export async function logout(...args: Parameters<typeof logout__run>) {
  return audited('logout', logout__run, args);
}
