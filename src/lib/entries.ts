import 'server-only';
import type { PoolConnection } from 'mysql2/promise';
import { exec, one } from './db';
import { assertPostable, createVoucher, glDept } from './accounts';
import { can, type SessionUser } from './auth';
import { totals, voucherTypeFor, type ELine, type Entry } from './suggest';

/**
 * Read the "Accounting entry" box from a form.
 * Users without "Make vouchers" cannot change lines: the server's own suggestion is used for them.
 */
export function readEntry(fd: FormData, user: SessionUser, suggestion: ELine[]): Entry {
  let sent: Entry = { post: false, lines: [] };
  try {
    sent = JSON.parse(String(fd.get('entry') || '{}'));
  } catch {
    /* empty */
  }
  const post = !!sent.post;
  if (!can(user, 'acc.vouchers')) return { post, lines: suggestion };
  const lines = (Array.isArray(sent.lines) ? sent.lines : []).map((l) => ({
    code: l.code ? Number(l.code) : null,
    dr: Math.max(0, Number(l.dr) || 0),
    cr: Math.max(0, Number(l.cr) || 0),
    desc: String(l.desc || '').slice(0, 500),
  })).filter((l) => l.dr > 0 || l.cr > 0);
  return { post, lines };
}

/**
 * Make the voucher from the chosen lines. It goes to Authenticate Vouchers (A_T = 'Forward').
 * Returns the voucher id, or null when the user chose not to post an entry now.
 */
export async function postEntry(
  c: PoolConnection,
  e: Entry,
  v: { date: string; payee: string; bookNo?: string | null; user: string; source: string },
): Promise<{ id: number; refNo: string } | null> {
  if (!e.post) return null;
  const lines = e.lines.filter((l) => l.dr > 0 || l.cr > 0);
  if (lines.length < 2) throw new Error('Accounting entry needs at least 2 lines');
  if (lines.some((l) => !l.code)) throw new Error('Choose an account for every line of the accounting entry (or untick "Post entry now")');
  const t = totals(lines);
  if (!t.balanced) throw new Error(`Accounting entry is not balanced: Debit ${t.dr.toLocaleString('en-US')} · Credit ${t.cr.toLocaleString('en-US')}`);
  await assertPostable(lines.map((l) => l.code!), c);
  const names = new Map<number, string>();
  for (const l of lines) {
    const g = await one<{ GSL_name: string }>("SELECT LEFT(IF(p.GSL_code IS NULL, s.GSL_name, CONCAT(p.GSL_name, ' › ', s.GSL_name)), 100) AS GSL_name FROM fin_gsl s LEFT JOIN fin_gsl p ON p.GSL_code = s.parent_code WHERE s.GSL_code = ?", [l.code], c);
    if (!g) throw new Error(`Account ${l.code} does not exist in Charts of Accounts`);
    names.set(l.code!, g.GSL_name);
  }
  const type = voucherTypeFor(lines);
  const h = await createVoucher(c, { type, date: v.date, bookNo: v.bookNo || null, payee: v.payee, user: v.user, source: v.source });
  let first: number | null = null;
  for (const l of lines) {
    const { insertId } = await exec(
      'INSERT INTO fin_vch_chld (mas_vch_id, GSL_code, RefNo, Department, GSL, Description, Debit, Credit, payee, pair_id, `user`) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [h.id, l.code, h.refNo, await glDept(l.code!, c), names.get(l.code!) ?? null, l.desc, l.dr, l.cr, v.payee, first, v.user],
      c,
    );
    if (first === null) {
      first = insertId;
      await exec('UPDATE fin_vch_chld SET pair_id = ? WHERE chld_vch_id = ?', [insertId, insertId], c);
    }
  }
  await exec("UPDATE fin_vch_mas SET A_T = 'Forward', complete_submition = NOW() WHERE mas_vch_id = ?", [h.id], c);
  return h;
}
