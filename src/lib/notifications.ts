import 'server-only';
import { can, canAny, type SessionUser } from './auth';
import { one, q } from './db';

export type NoteKind = 'booking' | 'payment' | 'voucher' | 'deleted' | 'admin';
export type Note = { key: string; kind: NoteKind; title: string; message: string; who: string; at: string; href: string | null; unread: boolean; mine: boolean };

/** Which actions become notifications, and for whom. */
const ACTIONS: Record<string, { kind: NoteKind; title: string }> = {
  'Booking: create': { kind: 'booking', title: 'New booking' },
  'Security: IP blocked': { kind: 'admin', title: 'IP address blocked' },
  'Plot: reserve': { kind: 'booking', title: 'Plot reserved' },
  'Plot: cancel reservation': { kind: 'booking', title: 'Reservation cancelled' },
  'Booking: approve': { kind: 'booking', title: 'Booking approved' },
  'Booking: reject': { kind: 'booking', title: 'Booking rejected' },
  'File: cancel': { kind: 'booking', title: 'File cancelled' },
  'File: transfer': { kind: 'booking', title: 'File transferred' },
  'Possession: update': { kind: 'booking', title: 'Possession updated' },
  'Payment: receive': { kind: 'payment', title: 'Payment received' },
  'Refund: pay': { kind: 'payment', title: 'Refund paid' },
  'Payment: reverse receipt': { kind: 'payment', title: 'Receipt reversed' },
  'Commission: pay': { kind: 'payment', title: 'Commission paid' },
  'Voucher: submit': { kind: 'voucher', title: 'Voucher waiting for authentication' },
  'Voucher: reopen': { kind: 'admin', title: 'Voucher reopened' },
  'User: add': { kind: 'admin', title: 'New user' },
  'User: edit': { kind: 'admin', title: 'User changed' },
  'User: change access': { kind: 'admin', title: 'User access changed' },
};

export function kindsFor(user: SessionUser): NoteKind[] {
  const k: NoteKind[] = [];
  if (can(user, 'customers.view')) k.push('booking');
  if (canAny(user, 'payments.view', 'payments.receive', 'reports.view')) k.push('payment');
  if (can(user, 'acc.authenticate')) k.push('voucher');
  if (can(user, 'users.manage')) k.push('deleted', 'admin'); // admins: deleted vouchers / lines, reopened vouchers, users, locked accounts
  return k;
}

const money = (n: number) => 'Rs ' + Math.abs(Number(n)).toLocaleString('en-US', { maximumFractionDigits: 2 });

/** Readable details for the record an action led to (receipt, booking, voucher, transfer). */
async function describe(target: string | null): Promise<string | null> {
  if (!target) return null;
  let m = /^\/print\/receipt\/(\d+)/.exec(target);
  if (m) {
    const r = await one<{ amount: number; mode: string; reg_no: string; cust: string; on_account: string }>(
      'SELECT p.amount, p.mode, p.on_account, b.reg_no, cu.name AS cust FROM payments p JOIN bookings b ON b.id = p.booking_id JOIN customers cu ON cu.id = b.customer_id WHERE p.id = ?', [m[1]]);
    return r ? `${money(r.amount)} · ${r.reg_no} · ${r.cust} · ${r.on_account}` : null;
  }
  m = /^\/bookings\/(\d+)/.exec(target);
  if (m) {
    const r = await one<{ reg_no: string; cust: string; plot_no: string; block: string; total_price: number }>(
      'SELECT b.reg_no, cu.name AS cust, p.plot_no, bl.name AS block, b.total_price FROM bookings b JOIN customers cu ON cu.id = b.customer_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id WHERE b.id = ?', [m[1]]);
    return r ? `${r.reg_no} · ${r.cust} · Plot ${r.plot_no} ${r.block} · ${money(r.total_price)}` : null;
  }
  m = /^\/print\/voucher\/(\d+)/.exec(target);
  if (m) {
    const r = await one<{ RefNo: string; Payee: string | null; total: number }>(
      'SELECT m.RefNo, m.Payee, (SELECT SUM(Debit) FROM fin_vch_chld c WHERE c.mas_vch_id = m.mas_vch_id) AS total FROM fin_vch_mas m WHERE m.mas_vch_id = ?', [m[1]]);
    return r ? `${r.RefNo}${r.Payee ? ' · ' + r.Payee : ''} · ${money(r.total || 0)}` : null;
  }
  m = /^\/print\/transfer\/(\d+)/.exec(target);
  if (m) {
    const r = await one<{ reg_no: string; buyer: string; fee: number }>(
      'SELECT b.reg_no, cu.name AS buyer, t.fee FROM booking_transfers t JOIN bookings b ON b.id = t.booking_id JOIN customers cu ON cu.id = t.to_customer_id WHERE t.id = ?', [m[1]]);
    return r ? `${r.reg_no} → ${r.buyer}${r.fee ? ' · fee ' + money(r.fee) : ''}` : null;
  }
  return null;
}

export async function seenAt(user: SessionUser): Promise<string | null> {
  const r = await one<{ s: string | null }>("SELECT DATE_FORMAT(notif_seen_at, '%Y-%m-%d %H:%i:%s') AS s FROM users WHERE id = ?", [user.id]);
  return r?.s ?? null;
}

/** Latest notifications for this user, newest first. Your own actions are listed too ("by you"); everything since the bell was last opened counts as new. */
export async function notifications(user: SessionUser, opts: { limit?: number; kind?: NoteKind | null; days?: number } = {}): Promise<{ items: Note[]; unread: number }> {
  const limit = Math.max(1, Math.min(Math.floor(Number(opts.limit ?? 30)) || 30, 300));
  const days = Math.max(1, Math.min(Math.floor(Number(opts.days ?? 30)) || 30, 365));
  const kinds = kindsFor(user).filter((k) => !opts.kind || k === opts.kind);
  const seen = await seenAt(user);
  const actions = Object.entries(ACTIONS).filter(([, v]) => kinds.includes(v.kind)).map(([k]) => k);
  const out: (Note & { t: string; target: string | null })[] = [];

  if (actions.length) {
    const rows = await q<{ id: number; action: string; message: string | null; user_name: string | null; at: string; target: string | null; mine: number }>(
      `SELECT id, action, message, user_name, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS at, target, (user_id = ?) AS mine FROM audit_log
        WHERE result = 'OK' AND action IN (${actions.map(() => '?').join(',')})
          AND created_at > NOW() - INTERVAL ${Number(days)} DAY
        ORDER BY id DESC LIMIT ${limit}`, [user.id, ...actions]);
    for (const r of rows) {
      const a = ACTIONS[r.action];
      const msg = r.message && !r.message.startsWith('→') ? r.message : '';
      out.push({ key: 'a' + r.id, kind: a.kind, title: a.title, message: msg, who: r.user_name || '—', at: r.at, t: r.at, target: r.target, href: r.target && !r.target.startsWith('/no-access') ? r.target : null, unread: false, mine: !!r.mine });
    }
  }
  if (kinds.includes('admin')) {
    const locked = await q<{ id: number; username: string | null; message: string; at: string; ip: string | null }>(
      `SELECT id, username, message, ip, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS at FROM audit_log
        WHERE action = 'Login' AND result = 'FAILED' AND message LIKE '%locked%' AND created_at > NOW() - INTERVAL ${Number(days)} DAY
        ORDER BY id DESC LIMIT ${limit}`);
    // one note per account and day is enough
    const seenKey = new Set<string>();
    for (const r of locked) {
      const k = r.username + r.at.slice(0, 10);
      if (seenKey.has(k)) continue;
      seenKey.add(k);
      out.push({ key: 'l' + r.id, kind: 'admin', title: 'Account locked (wrong passwords)', message: `${r.username} · from ${r.ip || 'unknown IP'}`, who: r.username || '—', at: r.at, t: r.at, target: null, href: '/audit?result=FAILED', unread: false, mine: false });
    }
  }
  if (kinds.includes('deleted')) {
    const del = await q<{ id: number; RefNo: string | null; vchr_type: string | null; action: string; details: string; by_user: string; at: string }>(
      `SELECT id, RefNo, vchr_type, action, details, by_user, DATE_FORMAT(at, '%Y-%m-%d %H:%i:%s') AS at FROM fin_vch_deleted_log
        WHERE at > NOW() - INTERVAL ${Number(days)} DAY ORDER BY id DESC LIMIT ${limit}`);
    for (const r of del) {
      out.push({ key: 'd' + r.id, kind: 'deleted', title: r.action === 'Trashed' ? 'Voucher deleted' : 'Voucher line deleted',
        message: `${r.RefNo || r.vchr_type || ''} · ${r.details.split('\n')[0].slice(0, 160)}`, who: r.by_user, at: r.at, t: r.at, target: null, href: '/accounts/deleted-logs', unread: false, mine: r.by_user === user.username });
    }
  }
  out.sort((a, b) => (a.t < b.t ? 1 : -1));
  const items = out.slice(0, limit);
  for (const n of items) {
    n.unread = !seen || n.at > seen;
    if (!n.message || n.kind === 'payment' || n.kind === 'booking' || n.kind === 'voucher') n.message = (await describe(n.target)) || n.message;
  }
  const unread = out.filter((n) => !seen || n.at > seen).length;
  return { items: items.map(({ t: _t, target: _g, ...n }) => n), unread };
}
