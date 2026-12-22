'use server';
import { audited } from '@/lib/audit';
import bcrypt from 'bcryptjs';
import { redirect } from 'next/navigation';
import { exec, one } from '@/lib/db';
import { createSession } from '@/lib/auth';
import { clientIp, ipBlockedMessage, ipFailure } from '@/lib/security';

async function createFirstAdmin__run(_: unknown, fd: FormData): Promise<{ error: string }> {
  const ip = await clientIp();
  const blocked = await ipBlockedMessage(ip, 'LOGIN');
  if (blocked) return { error: blocked };
  const c = await one<{ c: number }>('SELECT COUNT(*) AS c FROM users');
  if (c && Number(c.c) > 0) { await ipFailure(ip, '(first-run)'); return { error: 'An admin already exists. Please sign in.' }; }
  const name = String(fd.get('name') || '').trim();
  const username = String(fd.get('username') || '').trim().toLowerCase();
  const password = String(fd.get('password') || '');
  if (!name || !username) return { error: 'Name and username are required' };
  if (password.length < 8) return { error: 'Password must be at least 8 characters' };
  if (password !== String(fd.get('password2') || '')) return { error: 'Passwords do not match' };
  const { insertId } = await exec('INSERT INTO users (name, username, password_hash, role_id) VALUES (?,?,?,1)', [name, username, await bcrypt.hash(password, 10)]);
  await createSession(insertId);
  redirect('/setup');
}

// Every action is written to the audit log (who, what was entered, result)
export async function createFirstAdmin(...args: Parameters<typeof createFirstAdmin__run>) {
  return audited('createFirstAdmin', createFirstAdmin__run, args);
}
