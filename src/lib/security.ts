import 'server-only';
import { headers } from 'next/headers';
import { exec, one } from './db';

/** Limits for sign-in. */
export const LOGIN = {
  userFailures: 5,      // wrong passwords for one username …
  ipFailures: 20,       // … or from one IP address …
  windowMin: 15,        // … within this many minutes
  lockMin: 15,          // → locked for this many minutes
};

export async function clientIp(): Promise<string> {
  const h = await headers();
  const fwd = h.get('x-forwarded-for')?.split(',')[0]?.trim();
  return (fwd || h.get('x-real-ip') || 'local').slice(0, 64);
}

/** Is this sign-in allowed right now? Returns a message when it is blocked. */
export async function loginBlocked(username: string, ip: string): Promise<string | null> {
  const u = await one<{ mins: number | null }>('SELECT CEIL(TIMESTAMPDIFF(SECOND, NOW(), locked_until) / 60) AS mins FROM users WHERE username = ? AND locked_until > NOW()', [username]);
  if (u?.mins) return `Too many wrong passwords. This account is locked for ${u.mins} more minute${u.mins === 1 ? '' : 's'}. The Super Admin can unlock it from Users & roles.`;
  const r = await one<{ n: number }>(`SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ? AND ok = 0 AND created_at > NOW() - INTERVAL ${LOGIN.windowMin} MINUTE`, [ip]);
  if (Number(r?.n) >= LOGIN.ipFailures) return `Too many failed sign-ins from this computer. Try again in ${LOGIN.windowMin} minutes.`;
  return null;
}

/** Record an attempt. After too many wrong passwords the account is locked. Returns attempts left (for failures). */
export async function recordLogin(username: string, ip: string, ok: boolean): Promise<number> {
  await exec('INSERT INTO login_attempts (ip, username, ok) VALUES (?,?,?)', [ip, username.slice(0, 60), ok ? 1 : 0]);
  if (ok) {
    await exec('UPDATE users SET locked_until = NULL WHERE username = ?', [username]);
    return LOGIN.userFailures;
  }
  const r = await one<{ n: number }>(
    `SELECT COUNT(*) AS n FROM login_attempts
      WHERE username = ? AND ok = 0 AND created_at > NOW() - INTERVAL ${LOGIN.windowMin} MINUTE
        AND created_at > COALESCE((SELECT MAX(created_at) FROM login_attempts WHERE username = ? AND ok = 1), '2000-01-01')`,
    [username, username],
  );
  const n = Number(r?.n || 0);
  if (n >= LOGIN.userFailures) await exec(`UPDATE users SET locked_until = NOW() + INTERVAL ${LOGIN.lockMin} MINUTE WHERE username = ?`, [username]);
  return Math.max(0, LOGIN.userFailures - n);
}

// ── input cleaning ──────────────────────────────────────────────

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g;
const TAG = /<\/?[a-zA-Z][^<>]*>|<!--[\s\S]*?-->/g;
const SCRIPTY = /\b(?:javascript|vbscript|data)\s*:/gi;

/** Clean one text value: no invisible/control characters, no HTML tags or script links, limited length. */
export function cleanText(v: string, max = 1000): string {
  return v.normalize('NFC').replace(CONTROL, '').replace(TAG, '').replace(SCRIPTY, '').slice(0, max);
}

/** Cleaned copy of a submitted form. Passwords only lose control characters; internal Next.js fields are untouched. */
export function cleanForm(fd: FormData): FormData {
  const out = new FormData();
  for (const [k, v] of fd.entries()) {
    if (typeof v !== 'string' || k.startsWith('$')) { out.append(k, v); continue; }
    if (/password|^current$/i.test(k)) { out.append(k, v.replace(CONTROL, '').slice(0, 200)); continue; }
    const big = k === 'payload' || k === 'entry';
    out.append(k, cleanText(v, big ? 200_000 : 2000));
  }
  return out;
}
