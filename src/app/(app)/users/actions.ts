'use server';
import { audited } from '@/lib/audit';
import bcrypt from 'bcryptjs';
import { redirect } from 'next/navigation';
import { PERMISSIONS, PERMISSION_KEYS, createSession, requireUser } from '@/lib/auth';
import { exec, one } from '@/lib/db';
import { logActivity } from '@/lib/project';

const go = (msg: { err?: string; ok?: string }): never => redirect('/users?' + (msg.err ? 'err=' + encodeURIComponent(msg.err) : 'ok=' + encodeURIComponent(msg.ok!)));

async function addUser__run(fd: FormData) {
  const me = await requireUser('users.manage');
  const name = String(fd.get('name') || '').trim();
  const username = String(fd.get('username') || '').trim().toLowerCase();
  const password = String(fd.get('password') || '');
  const roleId = Number(fd.get('role_id'));
  if (!name || !username) go({ err: 'Name and username are required' });
  if (!/^[a-z0-9._-]{3,60}$/.test(username)) go({ err: 'Username: 3+ letters/numbers, no spaces' });
  if (password.length < 8) go({ err: 'Password must be at least 8 characters' });
  if (await one('SELECT id FROM users WHERE username = ?', [username])) go({ err: 'That username is taken' });
  await exec('INSERT INTO users (name, username, phone, password_hash, role_id) VALUES (?,?,?,?,?)', [name, username, String(fd.get('phone') || '').trim() || null, await bcrypt.hash(password, 10), roleId]);
  await logActivity(me.name, 'User created', `${name} (${username})`);
  go({ ok: `User ${username} created` });
}

async function updateUser__run(fd: FormData) {
  const me = await requireUser('users.manage');
  const id = Number(fd.get('id'));
  const roleId = Number(fd.get('role_id'));
  const active = fd.get('active') === '1' ? 1 : 0;
  if (id === me.id && (!active || roleId !== me.roleId)) go({ err: 'You cannot disable yourself or change your own role' });
  const pw = String(fd.get('password') || '');
  if (pw && pw.length < 8) go({ err: 'Password must be at least 8 characters' });
  const was = await one<{ active: number }>('SELECT active FROM users WHERE id = ?', [id]);
  await exec('UPDATE users SET role_id = ?, active = ? WHERE id = ?', [roleId, active, id]);
  // disabling a user or resetting their password signs them out everywhere
  if (pw) await exec('UPDATE users SET password_hash = ?, locked_until = NULL, session_ver = session_ver + 1 WHERE id = ?', [await bcrypt.hash(pw, 10), id]);
  else if (was?.active && !active) await exec('UPDATE users SET session_ver = session_ver + 1 WHERE id = ?', [id]);
  go({ ok: 'User saved' });
}

async function saveRoles__run(fd: FormData) {
  await requireUser('users.manage');
  const roles = await (await import('@/lib/db')).q<{ id: number; is_system: number }>('SELECT id, is_system FROM roles');
  for (const r of roles) {
    if (r.is_system) continue;
    const perms = PERMISSIONS.map((p) => p.key).filter((k) => fd.get(`p_${r.id}_${k}`) === 'on');
    await exec('UPDATE roles SET permissions = ? WHERE id = ?', [JSON.stringify(perms), r.id]);
  }
  go({ ok: 'Permissions saved' });
}

async function addRole__run(fd: FormData) {
  await requireUser('users.manage');
  const name = String(fd.get('name') || '').trim();
  if (!name) go({ err: 'Role name is required' });
  if (await one('SELECT id FROM roles WHERE name = ?', [name])) go({ err: 'Role already exists' });
  await exec('INSERT INTO roles (name, permissions) VALUES (?, ?)', [name, '[]']);
  go({ ok: `Role ${name} added. Tick its permissions below.` });
}

async function changeMyPassword__run(fd: FormData) {
  const me = await requireUser();
  const cur = String(fd.get('current') || '');
  const pw = String(fd.get('password') || '');
  const u = await one<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', [me.id]);
  const back = (m: string, ok = false) => redirect('/settings/password?' + (ok ? 'ok=' : 'err=') + encodeURIComponent(m));
  if (!u || !(await bcrypt.compare(cur, u.password_hash))) back('Current password is wrong');
  if (pw.length < 8) back('New password must be at least 8 characters');
  if (pw !== String(fd.get('password2') || '')) back('New passwords do not match');
  await exec('UPDATE users SET password_hash = ?, session_ver = session_ver + 1 WHERE id = ?', [await bcrypt.hash(pw, 10), me.id]);
  await createSession(me.id); // this browser stays signed in; every other one is signed out
  back('Password changed. Other devices were signed out.', true);
}

async function saveUserAccess__run(fd: FormData) {
  const me = await requireUser('users.manage');
  const id = Number(fd.get('id'));
  const allow: string[] = [];
  const deny: string[] = [];
  for (const k of PERMISSION_KEYS) {
    const v = String(fd.get('perm_' + k) || 'role');
    if (v === 'allow') allow.push(k);
    if (v === 'deny') deny.push(k);
  }
  if (id === me.id && deny.includes('users.manage')) redirect(`/users/${id}?err=` + encodeURIComponent('You cannot remove your own user-management access'));
  await exec('UPDATE users SET allow_perms = ?, deny_perms = ? WHERE id = ?', [JSON.stringify(allow), JSON.stringify(deny), id]);
  const u = await one<{ username: string }>('SELECT username FROM users WHERE id = ?', [id]);
  await logActivity(me.name, 'Access changed', `${u?.username}: +${allow.length} allowed, −${deny.length} removed`);
  redirect(`/users/${id}?ok=` + encodeURIComponent('Access saved'));
}

async function unlockUser__run(fd: FormData) {
  await requireUser('users.manage');
  const id = Number(fd.get('id'));
  const u = await one<{ username: string }>('SELECT username FROM users WHERE id = ?', [id]);
  await exec('UPDATE users SET locked_until = NULL WHERE id = ?', [id]);
  if (u) await exec('UPDATE login_attempts SET ok = 2 WHERE username = ? AND ok = 0', [u.username]); // old failures no longer count
  redirect(`/users/${id}?ok=` + encodeURIComponent('Account unlocked'));
}

async function signOutEverywhere__run(fd: FormData) {
  await requireUser('users.manage');
  const id = Number(fd.get('id'));
  await exec('UPDATE users SET session_ver = session_ver + 1 WHERE id = ?', [id]);
  redirect(`/users/${id}?ok=` + encodeURIComponent('Signed out on every device'));
}

// Every action is written to the audit log (who, what was entered, result)
export async function addUser(...args: Parameters<typeof addUser__run>) {
  return audited('addUser', addUser__run, args);
}
export async function updateUser(...args: Parameters<typeof updateUser__run>) {
  return audited('updateUser', updateUser__run, args);
}
export async function saveRoles(...args: Parameters<typeof saveRoles__run>) {
  return audited('saveRoles', saveRoles__run, args);
}
export async function addRole(...args: Parameters<typeof addRole__run>) {
  return audited('addRole', addRole__run, args);
}
export async function changeMyPassword(...args: Parameters<typeof changeMyPassword__run>) {
  return audited('changeMyPassword', changeMyPassword__run, args);
}
export async function saveUserAccess(...args: Parameters<typeof saveUserAccess__run>) {
  return audited('saveUserAccess', saveUserAccess__run, args);
}
export async function unlockUser(...args: Parameters<typeof unlockUser__run>) {
  return audited('unlockUser', unlockUser__run, args);
}
export async function signOutEverywhere(...args: Parameters<typeof signOutEverywhere__run>) {
  return audited('signOutEverywhere', signOutEverywhere__run, args);
}
