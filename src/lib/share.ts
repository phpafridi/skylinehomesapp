import 'server-only';
import crypto from 'node:crypto';
import { headers } from 'next/headers';
import { exec, one, q } from './db';
import { money } from './format';

// Documents that can be sent to a customer. Each one opens with a private link, no sign-in needed.
export const SHARE_KINDS = ['receipt', 'voucher', 'statement', 'plan', 'application', 'membership', 'oath', 'possession', 'transfer'] as const;
export type ShareKind = (typeof SHARE_KINDS)[number];
export const isShareKind = (v: unknown): v is ShareKind => SHARE_KINDS.includes(v as ShareKind);

export const KIND_TITLE: Record<ShareKind, string> = {
  receipt: 'payment receipt', voucher: 'voucher', statement: 'account statement', plan: 'payment plan', application: 'application form',
  membership: 'membership form', oath: 'oath (حلف نامہ)', possession: 'possession letter', transfer: 'transfer letter',
};

export type DocInfo = { kind: ShareKind; id: number; title: string; ref: string; name: string | null; phones: string[]; project: string; filename: string };

const pad4 = (n: number) => String(n).padStart(4, '0');
const phones = (...p: (string | null | undefined)[]) => [...new Set(p.map((x) => (x || '').trim()).filter((x) => x.replace(/\D/g, '').length >= 10))];
const safeFile = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 80);

/** What the document is, who it is for and their phone numbers. Null if it does not exist. */
export async function docInfo(kind: ShareKind, id: number): Promise<DocInfo | null> {
  const proj = (await one<{ name: string }>('SELECT name FROM projects ORDER BY id LIMIT 1'))?.name || 'Society';
  const base = (ref: string, name: string | null, ph: string[], project = proj): DocInfo => ({
    kind, id, title: KIND_TITLE[kind], ref, name, phones: ph, project,
    filename: safeFile(`${project}-${KIND_TITLE[kind].replace(/\s*\(.*\)/, '')}-${ref}`) + '.pdf',
  });
  if (kind === 'receipt') {
    const r = await one<{ receipt_no: number; reg_no: string; amount: number; name: string; phone1: string | null; phone2: string | null; project: string }>(
      `SELECT pm.receipt_no, b.reg_no, pm.amount, COALESCE(pm.received_from, cu.name) AS name, cu.phone1, cu.phone2, pr.name AS project
         FROM payments pm JOIN bookings b ON b.id = pm.booking_id JOIN customers cu ON cu.id = b.customer_id JOIN projects pr ON pr.id = b.project_id WHERE pm.id = ?`, [id]);
    return r ? base(`${pad4(r.receipt_no)} · ${r.reg_no} · ${money(r.amount)}`, r.name, phones(r.phone1, r.phone2), r.project) : null;
  }
  if (kind === 'voucher') {
    const v = await one<{ RefNo: string; Payee: string | null }>('SELECT RefNo, Payee FROM fin_vch_mas WHERE mas_vch_id = ?', [id]);
    if (!v) return null;
    // the customer (or agent) the voucher is about: through its receipt, else through its accounts
    const who = await q<{ name: string; phone1: string | null; phone2: string | null }>(
      `SELECT cu.name, cu.phone1, cu.phone2 FROM payments pm JOIN bookings b ON b.id = pm.booking_id JOIN customers cu ON cu.id = b.customer_id WHERE pm.voucher_id = ?
       UNION SELECT cu.name, cu.phone1, cu.phone2 FROM fin_vch_chld c JOIN bookings b ON b.gsl_code = c.GSL_code JOIN customers cu ON cu.id = b.customer_id WHERE c.mas_vch_id = ?
       UNION SELECT a.name, a.phone, NULL FROM fin_vch_chld c JOIN agents a ON a.gsl_code = c.GSL_code WHERE c.mas_vch_id = ?`, [id, id, id]);
    return base(v.RefNo, v.Payee || who[0]?.name || null, phones(...who.flatMap((w) => [w.phone1, w.phone2])));
  }
  if (kind === 'transfer') {
    const t = await one<{ reg_no: string; name: string; phone1: string | null; phone2: string | null; project: string }>(
      `SELECT b.reg_no, n.name, n.phone1, n.phone2, pr.name AS project FROM booking_transfers t JOIN bookings b ON b.id = t.booking_id
         JOIN customers n ON n.id = t.to_customer_id JOIN projects pr ON pr.id = b.project_id WHERE t.id = ?`, [id]);
    return t ? base(t.reg_no, t.name, phones(t.phone1, t.phone2), t.project) : null;
  }
  const b = await one<{ reg_no: string; name: string; phone1: string | null; phone2: string | null; project: string }>(
    `SELECT b.reg_no, cu.name, cu.phone1, cu.phone2, pr.name AS project FROM bookings b JOIN customers cu ON cu.id = b.customer_id JOIN projects pr ON pr.id = b.project_id WHERE b.id = ?`, [id]);
  return b ? base(b.reg_no, b.name, phones(b.phone1, b.phone2), b.project) : null;
}

export async function shareSettings() {
  const rows = await q<{ k: string; v: string | null }>("SELECT k, v FROM app_settings WHERE k IN ('share_days','share_footer')").catch(() => []);
  const days = Math.round(Number(rows.find((r) => r.k === 'share_days')?.v || 30));
  return { days: days >= 1 && days <= 365 ? days : 30, footer: rows.find((r) => r.k === 'share_footer')?.v || '' };
}

const hash = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

/** This site's address as the customer will open it. APP_URL in .env wins if set. */
export async function siteUrl() {
  const env = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\/[^/]+/.test(env)) return env;
  const h = await headers();
  const host = (h.get('x-forwarded-host') || h.get('host') || 'localhost').split(',')[0].trim();
  const proto = (h.get('x-forwarded-proto') || '').split(',')[0].trim() || (process.env.INSECURE_COOKIE === '1' || host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}

export async function createLink(info: DocInfo, phone: string | null, by: string, days: number) {
  const token = crypto.randomBytes(24).toString('base64url');
  await exec('INSERT INTO share_links (token_hash, kind, ref_id, label, phone, created_by, expires_at) VALUES (?,?,?,?,?,?, DATE_ADD(NOW(), INTERVAL ? DAY))',
    [hash(token), info.kind, info.id, `${info.title} ${info.ref}`.slice(0, 200), phone, by, days]);
  return `${await siteUrl()}/s/${token}`;
}

export type OpenLink = { id: number; kind: ShareKind; ref_id: number; expires_at: string };
/** The document a link opens, or why it does not. Counts the visit. */
export async function openLink(token: string): Promise<{ link: OpenLink } | { error: 'missing' | 'expired' | 'off' }> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return { error: 'missing' };
  const l = await one<OpenLink & { revoked_at: string | null; live: number }>(
    "SELECT id, kind, ref_id, DATE_FORMAT(expires_at, '%Y-%m-%d') AS expires_at, revoked_at, expires_at > NOW() AS live FROM share_links WHERE token_hash = ?", [hash(token)]);
  if (!l || !isShareKind(l.kind)) return { error: 'missing' };
  if (l.revoked_at) return { error: 'off' };
  if (!Number(l.live)) return { error: 'expired' };
  await exec('UPDATE share_links SET views = views + 1, last_view_at = NOW() WHERE id = ?', [l.id]);
  return { link: { id: l.id, kind: l.kind, ref_id: l.ref_id, expires_at: l.expires_at } };
}
