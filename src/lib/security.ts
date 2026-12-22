import 'server-only';
import { headers } from 'next/headers';
import { exec, one } from './db';

/** Limits for sign-in. */
export const LOGIN = {
  userFailures: 5,      // wrong passwords for one username …
  windowMin: 15,        // … within this many minutes → account locked
  lockMin: 15,          // for this many minutes
  ipFailures: 10,       // failed sign-ins (any username) or wrong shared links from one IP in windowMin → IP blocked
  ipBlockHours: 1,      // first block; each new block within 7 days lasts 4× longer (1 h → 4 h → 16 h → 64 h …)
  ipBlockMaxHours: 720, // never longer than 30 days automatically
};

const IP_RE = /^[0-9a-fA-F:.]{2,45}$/;

/**
 * The visitor's IP address. Only the address added by our own proxy (nginx) is trusted: a visitor can put
 * anything in X-Forwarded-For, but the proxy appends the real address at the end. TRUST_PROXY in .env = how many
 * proxies are in front of the app (default 1; 0 = the app is reached directly, no proxy).
 */
export function ipFrom(h: Headers): string {
  const hops = Math.max(0, Math.min(5, Number(process.env.TRUST_PROXY ?? 1) || 0));
  const list = (h.get('x-forwarded-for') || '').split(',').map((x) => x.trim()).filter(Boolean);
  let ip = '';
  if (hops > 0 && list.length) ip = list[Math.max(0, list.length - hops)];
  else if (hops > 0) ip = (h.get('x-real-ip') || '').trim();
  ip = ip.replace(/^::ffff:/, '');
  return IP_RE.test(ip) ? ip : 'local';
}

export async function clientIp(): Promise<string> {
  return ipFrom(await headers());
}

export type IpRule = { ip: string; action: 'BLOCK' | 'ALLOW'; scope: 'LOGIN' | 'ALL'; until: string | null; reason: string | null; mins: number | null };

// a small memory of IP rules so the check on every page costs nothing (kept 10 s; one shared copy per server)
const g = globalThis as unknown as { __skylineIpCache?: Map<string, { at: number; rule: IpRule | null }> };
const cache = (g.__skylineIpCache ??= new Map());
export const forgetIp = (ip?: string) => (ip ? cache.delete(ip) : cache.clear());

/** The rule that applies to this IP now (expired blocks do not count), or null. Never throws. fresh = skip the memory. */
export async function ipRule(ip: string, fresh = false): Promise<IpRule | null> {
  const c = cache.get(ip);
  if (!fresh && c && Date.now() - c.at < 10_000) return c.rule;
  let rule: IpRule | null = null;
  try {
    rule = await one<IpRule>(
      `SELECT ip, action, scope, DATE_FORMAT(until, '%Y-%m-%d %H:%i') AS until, reason, CEIL(TIMESTAMPDIFF(SECOND, NOW(), until) / 60) AS mins
         FROM ip_rules WHERE ip = ? AND (action = 'ALLOW' OR until IS NULL OR until > NOW())`, [ip]);
  } catch {
    rule = null; // table not created yet (database update 018 not run)
  }
  if (cache.size > 5000) cache.clear();
  cache.set(ip, { at: Date.now(), rule });
  return rule;
}

const waitText = (mins: number | null) => (mins == null ? 'until the Super Admin unblocks it' : mins > 120 ? `for about ${Math.round(mins / 60)} hours` : `for ${mins} more minute${mins === 1 ? '' : 's'}`);

/** Message if this IP may not sign in (or open shared links) now. */
export async function ipBlockedMessage(ip: string, scope: 'LOGIN' | 'ALL' = 'LOGIN'): Promise<string | null> {
  const r = await ipRule(ip, true); // sign-in and shared links always read the latest rule
  if (!r || r.action !== 'BLOCK') return null;
  if (scope === 'ALL' && r.scope !== 'ALL') return null;
  return `Access from your network (IP ${ip}) is blocked ${waitText(r.mins)}${r.reason ? `: ${r.reason}` : ''}. Contact the society office.`;
}

/** Is this sign-in allowed right now? Returns a message when it is blocked. */
export async function loginBlocked(username: string, ip: string): Promise<string | null> {
  const byIp = await ipBlockedMessage(ip, 'LOGIN');
  if (byIp) return byIp;
  const u = await one<{ mins: number | null }>('SELECT CEIL(TIMESTAMPDIFF(SECOND, NOW(), locked_until) / 60) AS mins FROM users WHERE username = ? AND locked_until > NOW()', [username]);
  if (u?.mins) return `Too many wrong passwords. This account is locked for ${u.mins} more minute${u.mins === 1 ? '' : 's'}. The Super Admin can unlock it from Users & roles.`;
  return null;
}

/**
 * Count a failure from this IP (wrong password, unknown username, wrong shared link). After LOGIN.ipFailures
 * in LOGIN.windowMin minutes the IP is blocked from signing in; repeat offenders are blocked longer each time.
 * Allowed IPs (office) are never blocked. Returns true when this failure caused a block.
 */
export async function ipFailure(ip: string, what: string): Promise<boolean> {
  try {
    await exec('INSERT INTO login_attempts (ip, username, ok) VALUES (?,?,0)', [ip, what.slice(0, 60)]);
    if (ip === 'local') return false;
    const rule = await ipRule(ip, true);
    if (rule?.action === 'ALLOW' || rule?.action === 'BLOCK') return false;
    const r = await one<{ n: number }>(`SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ? AND ok = 0 AND created_at > NOW() - INTERVAL ${LOGIN.windowMin} MINUTE`, [ip]);
    const n = Number(r?.n || 0);
    if (n < LOGIN.ipFailures) return false;
    // an address that several staff signed in from this week is shared (office, or a proxy in front of the app):
    // blocking it would lock everyone out, so only the accounts being guessed get locked
    const shared = await one<{ u: number }>("SELECT COUNT(DISTINCT username) AS u FROM login_attempts WHERE ip = ? AND ok = 1 AND created_at > NOW() - INTERVAL 7 DAY", [ip]);
    if (Number(shared?.u || 0) >= 2) return false;
    const prev = await one<{ c: number }>('SELECT IF(last_blocked_at > NOW() - INTERVAL 7 DAY, blocks_count, 0) AS c FROM ip_rules WHERE ip = ?', [ip]);
    const times = Number(prev?.c || 0);
    const hours = Math.min(LOGIN.ipBlockMaxHours, LOGIN.ipBlockHours * 4 ** times);
    const reason = `${n} failed sign-ins in ${LOGIN.windowMin} minutes${times ? ` (block #${times + 1} this week)` : ''}`;
    await exec(
      `INSERT INTO ip_rules (ip, action, scope, until, reason, auto, blocks_count, last_blocked_at, created_by)
         VALUES (?, 'BLOCK', 'LOGIN', NOW() + INTERVAL ? HOUR, ?, 1, 1, NOW(), 'system')
       ON DUPLICATE KEY UPDATE action = 'BLOCK', scope = IF(scope = 'ALL', 'ALL', 'LOGIN'), until = NOW() + INTERVAL ? HOUR, reason = VALUES(reason), auto = 1,
         blocks_count = IF(last_blocked_at > NOW() - INTERVAL 7 DAY, blocks_count + 1, 1), last_blocked_at = NOW(), created_by = 'system'`,
      [ip, hours, reason, hours]);
    forgetIp(ip);
    const { audit } = await import('./audit');
    await audit({ user: null, action: 'Security: IP blocked', result: 'OK', message: `${ip} blocked for ${hours} hour${hours === 1 ? '' : 's'} · ${reason}`, target: '/security' });
    return true;
  } catch {
    return false; // never let the safety net break sign-in itself
  }
}

/** Record a sign-in. After too many wrong passwords the account is locked. Returns attempts left (for failures). */
export async function recordLogin(username: string, ip: string, ok: boolean): Promise<number> {
  if (ok) {
    await exec('INSERT INTO login_attempts (ip, username, ok) VALUES (?,?,1)', [ip, username.slice(0, 60)]);
    await exec('UPDATE users SET locked_until = NULL WHERE username = ?', [username]);
    return LOGIN.userFailures;
  }
  await ipFailure(ip, username);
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
