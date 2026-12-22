'use server';
import { audited } from '@/lib/audit';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { exec } from '@/lib/db';
import { clientIp, forgetIp } from '@/lib/security';
import { logActivity } from '@/lib/project';

const go = (msg: { err?: string; ok?: string }): never => redirect('/security?' + (msg.err ? 'err=' + encodeURIComponent(msg.err) : 'ok=' + encodeURIComponent(msg.ok!)));
const IP_RE = /^(\d{1,3}\.){3}\d{1,3}$|^[0-9a-fA-F:]{2,45}$/;

function readIp(fd: FormData) {
  const ip = String(fd.get('ip') || '').trim().replace(/^::ffff:/, '');
  if (!IP_RE.test(ip) || (ip.includes('.') && ip.split('.').some((x) => Number(x) > 255))) go({ err: 'Enter a valid IP address, e.g. 39.45.120.7' });
  return ip;
}

async function blockIp__run(fd: FormData) {
  const user = await requireUser('users.manage');
  const ip = readIp(fd);
  const scope = fd.get('scope') === 'ALL' ? 'ALL' : 'LOGIN';
  const days = Number(fd.get('days'));
  const reason = String(fd.get('reason') || '').trim().slice(0, 255) || 'Blocked by admin';
  if (ip === (await clientIp())) go({ err: `${ip} is your own current IP: blocking it would lock you out.` });
  await exec(
    `INSERT INTO ip_rules (ip, action, scope, until, reason, auto, blocks_count, last_blocked_at, created_by)
       VALUES (?, 'BLOCK', ?, ${days > 0 ? 'NOW() + INTERVAL ? DAY' : 'NULL'}, ?, 0, 1, NOW(), ?)
     ON DUPLICATE KEY UPDATE action = 'BLOCK', scope = VALUES(scope), until = VALUES(until), reason = VALUES(reason), auto = 0,
       blocks_count = blocks_count + 1, last_blocked_at = NOW(), created_by = VALUES(created_by)`,
    days > 0 ? [ip, scope, Math.min(3650, Math.round(days)), reason, user.username] : [ip, scope, reason, user.username]);
  forgetIp(ip);
  await logActivity(user.name, 'IP blocked', `${ip} · ${scope === 'ALL' ? 'whole app' : 'sign-in'} · ${days > 0 ? `${days} day(s)` : 'until unblocked'} · ${reason}`);
  go({ ok: `${ip} blocked${scope === 'ALL' ? ' from the whole app' : ' from signing in'}` });
}

async function unblockIp__run(fd: FormData) {
  const user = await requireUser('users.manage');
  const ip = readIp(fd);
  // keep the row (its history makes the next automatic block longer) but end the block now
  await exec("UPDATE ip_rules SET until = NOW() - INTERVAL 1 SECOND, reason = CONCAT('Unblocked by ', ?) WHERE ip = ? AND action = 'BLOCK'", [user.username, ip]);
  await exec('DELETE FROM login_attempts WHERE ip = ? AND ok = 0 AND created_at > NOW() - INTERVAL 1 DAY', [ip]); // fresh start
  forgetIp(ip);
  await logActivity(user.name, 'IP unblocked', ip);
  go({ ok: `${ip} unblocked` });
}

async function allowIp__run(fd: FormData) {
  const user = await requireUser('users.manage');
  const ip = readIp(fd);
  const note = String(fd.get('reason') || '').trim().slice(0, 255) || 'Trusted (office)';
  await exec(
    `INSERT INTO ip_rules (ip, action, scope, until, reason, auto, created_by) VALUES (?, 'ALLOW', 'LOGIN', NULL, ?, 0, ?)
     ON DUPLICATE KEY UPDATE action = 'ALLOW', scope = 'LOGIN', until = NULL, reason = VALUES(reason), auto = 0, created_by = VALUES(created_by)`, [ip, note, user.username]);
  forgetIp(ip);
  await logActivity(user.name, 'IP trusted', `${ip} · ${note}`);
  go({ ok: `${ip} is trusted: it will never be blocked automatically` });
}

async function removeRule__run(fd: FormData) {
  const user = await requireUser('users.manage');
  const ip = readIp(fd);
  await exec('DELETE FROM ip_rules WHERE ip = ?', [ip]);
  forgetIp(ip);
  await logActivity(user.name, 'IP rule removed', ip);
  go({ ok: `Rule for ${ip} removed` });
}

export async function blockIp(...args: Parameters<typeof blockIp__run>) { return audited('blockIp', blockIp__run, args); }
export async function unblockIp(...args: Parameters<typeof unblockIp__run>) { return audited('unblockIp', unblockIp__run, args); }
export async function allowIp(...args: Parameters<typeof allowIp__run>) { return audited('allowIp', allowIp__run, args); }
export async function removeRule(...args: Parameters<typeof removeRule__run>) { return audited('removeRule', removeRule__run, args); }
