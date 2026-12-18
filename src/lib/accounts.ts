import 'server-only';
import type { PoolConnection } from 'mysql2/promise';
import { exec, one, pool, q } from './db';
import { round2, todayIso } from './format';

type Conn = PoolConnection | typeof pool;

export type VType = 'CPV' | 'CRV' | 'BPV' | 'BRV' | 'JV';
export const VTYPES: VType[] = ['CPV', 'CRV', 'BPV', 'BRV', 'JV'];
export const isVType = (t: string): t is VType => (VTYPES as string[]).includes(t);

// Code ranges used by the app (same idea as the PHP app's hard-coded 2001000 for cash)
export const RANGE = {
  bank: [2000000, 2000999] as const,
  cash: [2001000, 2001999] as const,
  receivables: [2101000, 2109999] as const,
  commission: [3004000, 3004999] as const,
};
export const SYS = {
  cash: 2001001,
  salesResidential: 5001001,
  salesCommercial: 5001002,
  developmentCharges: 5001003,
  registrationFees: 5002001,
  transferFees: 5002002,
  cancellationIncome: 5002004,
  commissionCompany: 6003002,
  commissionExecutive: 6003003,
};

export type Gsl = { GSL_code: number; GSL_name: string; GL_id: number; GL_name?: string };

export async function gsl(code: number, conn: Conn = pool): Promise<Gsl | null> {
  return one<Gsl>(
    // a sub-account is named "Group › Name" (as stored on voucher lines and printed)
    "SELECT s.GSL_code, LEFT(IF(p.GSL_code IS NULL, s.GSL_name, CONCAT(p.GSL_name, ' › ', s.GSL_name)), 100) AS GSL_name, s.GL_id, g.GL_name FROM fin_gsl s JOIN fin_gl g ON g.GL_id = s.GL_id LEFT JOIN fin_gsl p ON p.GSL_code = s.parent_code WHERE s.GSL_code = ?",
    [code],
    conn,
  );
}

export async function cashAccount(conn: Conn = pool): Promise<Gsl> {
  const c =
    (await gsl(SYS.cash, conn)) ??
    (await one<Gsl>('SELECT GSL_code, GSL_name, GL_id FROM fin_gsl WHERE GSL_code BETWEEN ? AND ? ORDER BY GSL_code LIMIT 1', [...RANGE.cash], conn));
  if (!c) throw new Error('No Cash in Hand account found. Add a GSL in range 2001000–2001999 in Charts of Accounts.');
  return c;
}

export async function bankAccounts(conn: Conn = pool): Promise<Gsl[]> {
  return q<Gsl>('SELECT GSL_code, GSL_name, GL_id FROM fin_gsl WHERE GSL_code BETWEEN ? AND ? ORDER BY GSL_code', [...RANGE.bank], conn);
}

/** Active departments (pass true to include switched-off ones). */
export async function departments(all = false) {
  return q<{ Code: number; Department: string; active: number }>(`SELECT Code, Department, active FROM fin_dept ${all ? '' : 'WHERE active = 1'} ORDER BY Department`);
}

/** The department set on the account's GL, used when a line has none chosen. */
export async function glDept(gslCode: number, conn: Conn = pool): Promise<number | null> {
  const r = await one<{ d: number | null }>('SELECT g.dept_code AS d FROM fin_gsl s JOIN fin_gl g ON g.GL_id = s.GL_id WHERE s.GSL_code = ?', [gslCode], conn);
  return r?.d ?? null;
}

/** Voucher number like the PHP app: <serial><TYPE><yymm>, e.g. 15CPV2612 */
function refNo(id: number, type: VType) {
  const t = todayIso();
  return `${id}${type}${t.slice(2, 4)}${t.slice(5, 7)}`;
}

/** Step 1 of a voucher (v_cp.php): create the master row, status Pending (A_T NULL). */
export async function createVoucher(
  conn: Conn,
  v: { type: VType; date: string; bookNo?: string | null; payee?: string | null; bankGslCode?: number | null; user: string; source?: string },
): Promise<{ id: number; refNo: string }> {
  const { insertId } = await exec(
    'INSERT INTO fin_vch_mas (vchr_type, RefNo, VoucherDate, BookNo, Payee, UserName, Source) VALUES (?,?,?,?,?,?,?)',
    [v.type, 'tmp', v.date, v.bookNo || null, v.payee || null, v.user, v.source || 'MANUAL'],
    conn,
  );
  const ref = refNo(insertId, v.type);
  await exec('UPDATE fin_vch_mas SET RefNo = ? WHERE mas_vch_id = ?', [ref, insertId], conn);
  return { id: insertId, refNo: ref };
}

/**
 * Step 2 (v_cp_items.php "+ Add item"): one item = the account line plus the automatic cash/bank line.
 *  CPV: Dr account, Cr Cash in Hand      CRV: Cr account, Dr Cash in Hand
 *  BPV: Dr account, Cr Bank              BRV: Cr account, Dr Bank
 *  JV : one line, Debit or Credit as chosen
 */
export async function addItem(
  conn: Conn,
  voucher: { id: number; type: VType; refNo: string },
  item: { gslCode: number; dept: number | null; description: string; amount: number; payee?: string | null; side?: 'Debit' | 'Credit'; bankCode?: number | null; user: string },
) {
  const acc = await gsl(item.gslCode, conn);
  if (!acc) throw new Error('Account (GSL) not found: ' + item.gslCode);
  await assertPostable([item.gslCode], conn);
  item = { ...item, dept: item.dept ?? (await glDept(item.gslCode, conn)) };
  const amt = round2(item.amount);
  if (!(amt > 0)) throw new Error('Amount must be more than zero');

  const line = async (code: number, name: string, desc: string, dr: number, cr: number, pair: number | null) =>
    (
      await exec(
        'INSERT INTO fin_vch_chld (mas_vch_id, GSL_code, RefNo, Department, GSL, Description, Debit, Credit, payee, pair_id, `user`) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        [voucher.id, code, voucher.refNo, item.dept, name, desc, dr, cr, item.payee || null, pair, item.user],
        conn,
      )
    ).insertId;

  if (voucher.type === 'JV') {
    const dr = item.side === 'Credit' ? 0 : amt;
    const cr = item.side === 'Credit' ? amt : 0;
    const id = await line(acc.GSL_code, acc.GSL_name, item.description, dr, cr, null);
    await exec('UPDATE fin_vch_chld SET pair_id = ? WHERE chld_vch_id = ?', [id, id], conn);
    return;
  }

  let contra: Gsl;
  if (voucher.type === 'CPV' || voucher.type === 'CRV') contra = await cashAccount(conn);
  else {
    if (!item.bankCode) throw new Error('Select a bank');
    const b = await gsl(item.bankCode, conn);
    if (!b || b.GSL_code < RANGE.bank[0] || b.GSL_code > RANGE.bank[1]) throw new Error('Selected bank account is not valid');
    contra = b;
  }
  const accIsDebit = voucher.type === 'CPV' || voucher.type === 'BPV';
  const id = await line(acc.GSL_code, acc.GSL_name, item.description, accIsDebit ? amt : 0, accIsDebit ? 0 : amt, null);
  await exec('UPDATE fin_vch_chld SET pair_id = ? WHERE chld_vch_id = ?', [id, id], conn);
  const contraDesc = (voucher.type === 'CPV' || voucher.type === 'CRV' ? 'Cash in Hand' : contra.GSL_name) + ' - ' + item.description;
  await line(contra.GSL_code, contra.GSL_name, contraDesc, accIsDebit ? 0 : amt, accIsDebit ? amt : 0, id);
}

export async function voucherTotals(id: number, conn: Conn = pool) {
  const r = await one<{ cnt: number; td: number | null; tc: number | null }>(
    'SELECT COUNT(*) AS cnt, SUM(Debit) AS td, SUM(Credit) AS tc FROM fin_vch_chld WHERE mas_vch_id = ?',
    [id],
    conn,
  );
  const td = round2(Number(r?.td || 0));
  const tc = round2(Number(r?.tc || 0));
  return { lines: Number(r?.cnt || 0), debit: td, credit: tc, balanced: Math.abs(td - tc) < 0.01 };
}

/** Same checks as the PHP submit button. Logs to fin_vch_error_log and returns a message when blocked. */
export async function checkBeforeSubmit(id: number, expectedType: string | null, user: string): Promise<string | null> {
  const v = await one<{ vchr_type: string; A_T: string | null }>('SELECT vchr_type, A_T FROM fin_vch_mas WHERE mas_vch_id = ?', [id]);
  if (!v) return 'Voucher not found';
  const log = (msg: string) =>
    exec('INSERT INTO fin_vch_error_log (mas_vch_id, expected_type, actual_type, error_msg, detected_by) VALUES (?,?,?,?,?)', [
      id,
      expectedType,
      v.vchr_type,
      msg,
      user,
    ]);
  if (expectedType && v.vchr_type !== expectedType) {
    await log(`Type mismatch: voucher #${id} was created as '${v.vchr_type}' but submitted from ${expectedType} page`);
    return `Submission blocked: voucher #${id} is type ${v.vchr_type} but was submitted from the ${expectedType} page. This has been logged.`;
  }
  const t = await voucherTotals(id);
  if (t.lines < 2) {
    await log(`Single/empty entry: voucher #${id} (${v.vchr_type}) submitted with only ${t.lines} line(s)`);
    return `Cannot submit: voucher #${id} has only ${t.lines} line(s). Minimum 2 required.`;
  }
  if (!t.balanced) {
    await log(`Unbalanced: voucher #${id} (${v.vchr_type}) Debit=${t.debit} Credit=${t.credit} Diff=${round2(t.debit - t.credit)}`);
    return `Cannot submit: Debit and Credit do not match. Difference: ${Math.abs(round2(t.debit - t.credit)).toLocaleString('en-US')}`;
  }
  return null;
}

/** Editable when Pending (NULL), sent back (Cancel) or Reopened — same rule as the PHP items page. */
export const isEditable = (at: string | null): boolean => at === null || at === '' || at === 'Cancel' || at === 'Reopened';

/**
 * Vouchers made by the system (bookings, receipts) are posted already authenticated,
 * because the booking / receipt itself was approved by a person.
 */
export async function postSystemVoucher(
  conn: PoolConnection,
  v: {
    type: VType;
    date: string;
    payee: string;
    bookNo?: string;
    user: string;
    source: 'BOOKING' | 'PAYMENT';
    lines: { code: number; dept?: number | null; description: string; debit: number; credit: number }[];
  },
): Promise<{ id: number; refNo: string }> {
  const dr = round2(v.lines.reduce((a, l) => a + l.debit, 0));
  const cr = round2(v.lines.reduce((a, l) => a + l.credit, 0));
  if (Math.abs(dr - cr) > 0.01) throw new Error(`System voucher not balanced (Dr ${dr} / Cr ${cr})`);
  const h = await createVoucher(conn, { type: v.type, date: v.date, bookNo: v.bookNo, payee: v.payee, user: v.user, source: v.source });
  let first: number | null = null;
  for (const l of v.lines) {
    const acc = await gsl(l.code, conn);
    if (!acc) throw new Error('Account missing in Charts of Accounts: ' + l.code);
    const { insertId } = await exec(
      'INSERT INTO fin_vch_chld (mas_vch_id, GSL_code, RefNo, Department, GSL, Description, Debit, Credit, payee, pair_id, `user`) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [h.id, l.code, h.refNo, l.dept ?? (await glDept(l.code, conn)), acc.GSL_name, l.description, round2(l.debit), round2(l.credit), v.payee, first, v.user],
      conn,
    );
    if (first === null) {
      first = insertId;
      await exec('UPDATE fin_vch_chld SET pair_id = ? WHERE chld_vch_id = ?', [insertId, insertId], conn);
    }
  }
  await exec("UPDATE fin_vch_mas SET A_T = 'Yes', Authenticate = 'System', complete_submition = NOW() WHERE mas_vch_id = ?", [h.id], conn);
  return h;
}

/** New sub-account (GSL) inside the GL that starts at `glStart`. Returns its code. */
export async function createSubGsl(conn: PoolConnection, glStart: number, name: string, description: string, user: string): Promise<number> {
  const gl = await one<{ GL_id: number; rang_start: number; rang_end: number; GL_name: string }>(
    'SELECT GL_id, rang_start, rang_end, GL_name FROM fin_gl WHERE rang_start = ? FOR UPDATE',
    [glStart],
    conn,
  );
  if (!gl) throw new Error(`GL ${glStart} is missing in Charts of Accounts`);
  const max = await one<{ m: number | null }>('SELECT MAX(GSL_code) AS m FROM fin_gsl WHERE GSL_code BETWEEN ? AND ?', [gl.rang_start, gl.rang_end], conn);
  const code = (max?.m ?? gl.rang_start) + 1;
  if (code > gl.rang_end) throw new Error(`${gl.GL_name} range is full`);
  await exec('INSERT INTO fin_gsl (GL_id, GSL_code, GSL_name, Description, gsl_user) VALUES (?,?,?,?,?)', [gl.GL_id, code, name.slice(0, 100), description, user], conn);
  return code;
}

/** New ledger account for a customer under CUSTOMER RECEIVABLES. Returns its code. */
export function createCustomerGsl(conn: PoolConnection, name: string, regNo: string, user: string): Promise<number> {
  return createSubGsl(conn, RANGE.receivables[0], `${name} – ${regNo}`, 'Customer account', user);
}

/** Balance (Dr − Cr) of one GSL from authenticated vouchers */
export async function gslBalance(code: number, conn: Conn = pool): Promise<number> {
  const r = await one<{ b: number | null }>(
    "SELECT SUM(c.Debit - c.Credit) AS b FROM fin_vch_chld c JOIN fin_vch_mas m ON m.mas_vch_id = c.mas_vch_id WHERE m.A_T = 'Yes' AND c.GSL_code = ?",
    [code],
    conn,
  );
  return round2(Number(r?.b || 0));
}

/** Next free GSL code inside a GL range */
export async function nextGslCode(glId: number, conn: Conn = pool): Promise<number | null> {
  const gl = await one<{ rang_start: number; rang_end: number }>('SELECT rang_start, rang_end FROM fin_gl WHERE GL_id = ?', [glId], conn);
  if (!gl) return null;
  const max = await one<{ m: number | null }>('SELECT MAX(GSL_code) AS m FROM fin_gsl WHERE GSL_code BETWEEN ? AND ?', [gl.rang_start, gl.rang_end], conn);
  const code = (max?.m ?? gl.rang_start) + 1;
  return code > gl.rang_end ? null : code;
}

// ───────────── Balances for reports (only authenticated vouchers: A_T = 'Yes') ─────────────

/** Debit − Credit per GSL code, for vouchers dated in [from, to]. from = null means "from the beginning". */
export async function movements(from: string | null, to: string) {
  const rows = await q<{ code: number; dr: number; cr: number }>(
    `SELECT c.GSL_code AS code, SUM(c.Debit) AS dr, SUM(c.Credit) AS cr
       FROM fin_vch_chld c JOIN fin_vch_mas m ON m.mas_vch_id = c.mas_vch_id
      WHERE m.A_T = 'Yes' AND m.VoucherDate <= ? ${from ? 'AND m.VoucherDate >= ?' : ''}
      GROUP BY c.GSL_code`,
    from ? [to, from] : [to],
  );
  const map = new Map<number, { dr: number; cr: number }>();
  for (const r of rows) map.set(Number(r.code), { dr: Number(r.dr || 0), cr: Number(r.cr || 0) });
  return map;
}

export function dayBefore(iso: string): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

// ───────────── Sub-accounts (GL → GSL → sub-GSL) ─────────────

/** Accounts a voucher line can use: every GSL except groups (a GSL that has sub-accounts). Sub-accounts read "Group › Name". */
export const POSTABLE_SQL = `SELECT s.GSL_code AS code, IF(p.GSL_code IS NULL, s.GSL_name, CONCAT(p.GSL_name, ' › ', s.GSL_name)) AS name, g.GL_name AS gl
  FROM fin_gsl s JOIN fin_gl g ON g.GL_id = s.GL_id LEFT JOIN fin_gsl p ON p.GSL_code = s.parent_code
 WHERE NOT EXISTS (SELECT 1 FROM fin_gsl k WHERE k.parent_code = s.GSL_code)
 ORDER BY s.GSL_code`;

/** Every GSL for report pickers: groups are marked so their ledger can show all their sub-accounts. */
export const ALL_ACCOUNTS_SQL = `SELECT s.GSL_code AS code,
    CASE WHEN EXISTS (SELECT 1 FROM fin_gsl k WHERE k.parent_code = s.GSL_code) THEN CONCAT(s.GSL_name, ' (group)')
         WHEN p.GSL_code IS NOT NULL THEN CONCAT(p.GSL_name, ' › ', s.GSL_name) ELSE s.GSL_name END AS name, g.GL_name AS gl
  FROM fin_gsl s JOIN fin_gl g ON g.GL_id = s.GL_id LEFT JOIN fin_gsl p ON p.GSL_code = s.parent_code ORDER BY s.GSL_code`;

/** Voucher lines cannot go to a group account; they go to one of its sub-accounts. */
export async function assertPostable(codes: number[], conn: Conn = pool) {
  const list = [...new Set(codes.filter(Boolean))];
  if (!list.length) return;
  const groups = await q<{ GSL_code: number; GSL_name: string }>(
    `SELECT s.GSL_code, s.GSL_name FROM fin_gsl s WHERE s.GSL_code IN (${list.map(() => '?').join(',')}) AND EXISTS (SELECT 1 FROM fin_gsl k WHERE k.parent_code = s.GSL_code)`, list, conn);
  if (groups.length) throw new Error(`${groups[0].GSL_code} · ${groups[0].GSL_name} is a group with sub-accounts. Pick one of its sub-accounts (GSL) instead.`);
}

/** Sub-accounts of a group, in code order. */
export async function subAccounts(parent: number, conn: Conn = pool) {
  return q<{ GSL_code: number; GSL_name: string }>('SELECT GSL_code, GSL_name FROM fin_gsl WHERE parent_code = ? ORDER BY GSL_code', [parent], conn);
}

// ───────────── Opening balances ─────────────

/**
 * The account opening balances are posted against (so the trial balance still agrees): "Opening Balances"
 * under OWNERS CAPITAL. Made the first time it is needed; its code is kept in app_settings.
 */
export async function openingContra(c: Conn): Promise<number> {
  const saved = await one<{ v: string }>("SELECT v FROM app_settings WHERE k = 'opening_gsl'", [], c);
  if (saved && (await one('SELECT GSL_ID FROM fin_gsl WHERE GSL_code = ?', [Number(saved.v)], c))) return Number(saved.v);
  const gl = (await one<{ GL_id: number }>('SELECT GL_id FROM fin_gl WHERE rang_start = 4001000', [], c))
    ?? (await one<{ GL_id: number }>('SELECT GL_id FROM fin_gl WHERE rang_start BETWEEN 4000000 AND 4999999 ORDER BY rang_start LIMIT 1', [], c));
  if (!gl) throw new Error('Add a capital GL (e.g. OWNERS CAPITAL) in Charts of Accounts first; opening balances are posted against it.');
  const code = await nextGslCode(gl.GL_id, c);
  if (!code) throw new Error('The OWNERS CAPITAL GL is full; add a capital GL first.');
  await exec('INSERT INTO fin_gsl (GL_id, GSL_code, GSL_name, Description, gsl_user) VALUES (?,?,?,?,?)', [gl.GL_id, code, 'Opening Balances', 'Other side of every opening balance (made by the app)', 'system'], c);
  await exec("INSERT INTO app_settings (k, v) VALUES ('opening_gsl', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [String(code)], c);
  return code;
}

/** Opening balance of an account: a JV (account Dr or Cr, Opening Balances the other side), sent to Authenticate Vouchers. */
export async function postOpeningBalance(c: Conn, p: { code: number; amount: number; side: 'Debit' | 'Credit'; date: string; narration: string; user: string }) {
  const amt = round2(p.amount);
  if (!(amt > 0)) throw new Error('Opening balance must be more than zero');
  const contra = await openingContra(c);
  if (contra === p.code) throw new Error('This is the Opening Balances account itself');
  const v = await createVoucher(c, { type: 'JV', date: p.date, payee: null, user: p.user, source: 'OPENING' });
  const text = p.narration.trim() || 'Opening balance';
  await addItem(c, { id: v.id, type: 'JV', refNo: v.refNo }, { gslCode: p.code, dept: null, description: text, amount: amt, side: p.side, user: p.user });
  await addItem(c, { id: v.id, type: 'JV', refNo: v.refNo }, { gslCode: contra, dept: null, description: text, amount: amt, side: p.side === 'Debit' ? 'Credit' : 'Debit', user: p.user });
  await exec("UPDATE fin_vch_mas SET A_T = 'Forward', complete_submition = NOW() WHERE mas_vch_id = ?", [v.id], c);
  return v;
}

/** Why a GSL cannot be deleted (null when it can). */
export async function gslDeleteBlock(code: number): Promise<string | null> {
  const used = await one<{ n: number }>('SELECT COUNT(*) AS n FROM fin_vch_chld WHERE GSL_code = ?', [code]);
  if (Number(used?.n) > 0) return `it has ${used!.n} voucher line${Number(used!.n) === 1 ? '' : 's'}`;
  if (await one('SELECT GSL_ID FROM fin_gsl WHERE parent_code = ? LIMIT 1', [code])) return 'it has sub-accounts';
  if (Object.values(SYS).includes(code)) return 'the app uses it for automatic entries';
  if (await one('SELECT id FROM bookings WHERE gsl_code = ? LIMIT 1', [code])) return "it is a customer file's account";
  if (await one('SELECT id FROM agents WHERE gsl_code = ? LIMIT 1', [code])) return "it is an agent's account";
  if (await one('SELECT id FROM booking_transfers WHERE from_gsl_code = ? OR to_gsl_code = ? LIMIT 1', [code, code])) return 'a file transfer refers to it';
  if (await one("SELECT k FROM app_settings WHERE k = 'opening_gsl' AND v = ?", [String(code)])) return 'it is the Opening Balances account';
  return null;
}

