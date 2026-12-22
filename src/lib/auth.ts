import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SignJWT, jwtVerify } from 'jose';
import { one } from './db';

export const COOKIE = 'skyline_session';
const secret = () => {
  const s = process.env.AUTH_SECRET || '';
  if (s.length < 32 || s.startsWith('change-this')) throw new Error('AUTH_SECRET in .env must be a long random text (32+ characters). Sign-in is disabled until it is set.');
  return new TextEncoder().encode(s);
};

export const PERMISSIONS: { key: string; label: string; group: string }[] = [
  { key: 'plots.view', label: 'View plots', group: 'Plots & bookings' },
  { key: 'plots.manage', label: 'Add / edit plots, put plots on hold', group: 'Plots & bookings' },
  { key: 'bookings.create', label: 'Create bookings', group: 'Plots & bookings' },
  { key: 'bookings.approve', label: 'Approve / reject bookings', group: 'Plots & bookings' },
  { key: 'bookings.price', label: 'Change plot price on a booking', group: 'Plots & bookings' },
  { key: 'plots.reserve', label: 'Reserve plots for a person', group: 'Plots & bookings' },
  { key: 'customers.edit', label: 'Edit customer details', group: 'Plots & bookings' },
  { key: 'discounts.give', label: 'Give discounts', group: 'Plots & bookings' },
  { key: 'customers.view', label: 'View customers & bookings', group: 'Plots & bookings' },
  { key: 'payments.receive', label: 'Receive payments & print receipts', group: 'Payments' },
  { key: 'payments.view', label: 'View collections', group: 'Payments' },
  { key: 'payments.reverse', label: 'Reverse wrong receipts', group: 'Payments' },
  { key: 'docs.share', label: 'Send documents to customers on WhatsApp', group: 'Payments' },
  { key: 'files.transfer', label: 'Transfer files', group: 'Files' },
  { key: 'files.cancel', label: 'Cancel files', group: 'Files' },
  { key: 'refunds.pay', label: 'Pay refunds', group: 'Files' },
  { key: 'possession.manage', label: 'Possession letters & handover', group: 'Files' },
  { key: 'agents.view', label: 'View agents & commission', group: 'Agents' },
  { key: 'agents.manage', label: 'Add / edit agents', group: 'Agents' },
  { key: 'commission.pay', label: 'Pay commission', group: 'Agents' },
  { key: 'acc.v.CPV', label: 'Make CPV (cash payment)', group: 'Accounts' },
  { key: 'acc.v.CRV', label: 'Make CRV (cash receipt)', group: 'Accounts' },
  { key: 'acc.v.BPV', label: 'Make BPV (bank payment)', group: 'Accounts' },
  { key: 'acc.v.BRV', label: 'Make BRV (bank receipt)', group: 'Accounts' },
  { key: 'acc.v.JV', label: 'Make JV (journal)', group: 'Accounts' },
  { key: 'acc.vouchers', label: 'All voucher types + change suggested entries on society screens', group: 'Accounts' },
  { key: 'acc.trash', label: 'Trash pending vouchers', group: 'Accounts' },
  { key: 'acc.authenticate', label: 'Authenticate vouchers', group: 'Accounts' },
  { key: 'acc.reopen', label: 'Reopen authenticated vouchers', group: 'Accounts' },
  { key: 'acc.search', label: 'Search vouchers, deleted & error logs', group: 'Accounts' },
  { key: 'acc.coa', label: 'Charts of Accounts: create / rename GL, GSL, departments', group: 'Accounts' },
  { key: 'acc.reports', label: 'Finance reports (trial balance, P&L, ledgers …)', group: 'Reports' },
  { key: 'reports.view', label: 'Society reports', group: 'Reports' },
  { key: 'users.manage', label: 'Users, roles & access', group: 'Admin' },
  { key: 'settings.manage', label: 'Project settings & new projects', group: 'Admin' },
  { key: 'audit.view', label: 'Audit log (logins & actions)', group: 'Admin' },
];
export const PERMISSION_KEYS = PERMISSIONS.map((p) => p.key);

export type SessionUser = {
  id: number;
  name: string;
  username: string;
  roleId: number;
  roleName: string;
  perms: string[];
};

export async function createSession(userId: number) {
  const r = await one<{ session_ver: number }>('SELECT session_ver FROM users WHERE id = ?', [userId]);
  const token = await new SignJWT({ uid: userId, ver: r?.session_ver ?? 1 })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('8h')
    .sign(secret());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production' && process.env.INSECURE_COOKIE !== '1',
    path: '/',
    maxAge: 60 * 60 * 8,
  });
}

export async function destroySession() {
  (await cookies()).delete(COOKIE);
}

export async function verifyToken(token: string | undefined): Promise<{ uid: number; ver: number } | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ['HS256'] });
    return typeof payload.uid === 'number' ? { uid: payload.uid, ver: typeof payload.ver === 'number' ? payload.ver : 0 } : null;
  } catch {
    return null;
  }
}

/** Current user (once per request), or null. */
export const getUser = cache(async (): Promise<SessionUser | null> => {
  const tok = await verifyToken((await cookies()).get(COOKIE)?.value);
  if (!tok) return null;
  // an IP blocked from the whole app by the Super Admin cannot use a session either
  const { clientIp, ipRule } = await import('./security');
  const rule = await ipRule(await clientIp());
  if (rule?.action === 'BLOCK' && rule.scope === 'ALL') return null;
  const uid = tok.uid;
  const row = await one<{ id: number; name: string; username: string; role_id: number; role_name: string; permissions: string; active: number; allow_perms: string | null; deny_perms: string | null; session_ver: number }>(
    `SELECT u.id, u.name, u.username, u.role_id, u.active, u.allow_perms, u.deny_perms, u.session_ver, r.name AS role_name, r.permissions
       FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?`,
    [uid],
  );
  if (!row || !row.active || Number(row.session_ver) !== tok.ver) return null; // disabled, or signed out everywhere
  const parse = (t: string | null) => {
    try {
      const v = JSON.parse(t || '[]');
      return Array.isArray(v) ? (v as string[]) : [];
    } catch {
      return [];
    }
  };
  let perms = parse(row.permissions);
  if (!perms.includes('*')) {
    // role + this user's extra access − this user's removed access
    const deny = new Set(parse(row.deny_perms));
    perms = [...new Set([...perms, ...parse(row.allow_perms)])].filter((p) => !deny.has(p));
  }
  return { id: row.id, name: row.name, username: row.username, roleId: row.role_id, roleName: row.role_name, perms };
});

export function can(user: SessionUser | null, perm: string): boolean {
  if (!user) return false;
  return user.perms.includes('*') || user.perms.includes(perm);
}

/** Can make vouchers of this type (CPV, CRV, BPV, BRV, JV)? */
export function canVoucher(user: SessionUser | null, type: string): boolean {
  return can(user, 'acc.vouchers') || can(user, 'acc.v.' + type);
}
export function canAnyVoucher(user: SessionUser | null): boolean {
  return ['CPV', 'CRV', 'BPV', 'BRV', 'JV'].some((t) => canVoucher(user, t));
}
/** Any one of the permissions */
export function canAny(user: SessionUser | null, ...perms: string[]): boolean {
  return perms.some((p) => can(user, p));
}

/** Use at the top of every page / action. Redirects to login, or to /no-access. */
export async function requireUser(perm?: string | string[]): Promise<SessionUser> {
  const user = await getUser();
  if (!user) redirect('/login');
  if (perm && !(Array.isArray(perm) ? canAny(user, ...perm) : can(user, perm))) redirect('/no-access');
  return user;
}
