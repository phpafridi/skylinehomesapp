'use server';
import { audited } from '@/lib/audit';
import { syncFilesForVoucher } from '@/lib/filesync';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { can, canAny, canVoucher, requireUser } from '@/lib/auth';
import { exec, one, q, tx } from '@/lib/db';
import { RANGE, SYS, addItem, gslDeleteBlock, postOpeningBalance, checkBeforeSubmit, createVoucher, isEditable, isVType, nextGslCode, voucherTotals, type VType } from '@/lib/accounts';
import { n, toIso } from '@/lib/format';
import { COA_DELETE, flag } from '@/lib/settings';

const go = (path: string, msg?: { err?: string; ok?: string }): never => {
  const sp = new URLSearchParams();
  if (msg?.err) sp.set('err', msg.err);
  if (msg?.ok) sp.set('ok', msg.ok);
  const qs = sp.toString();
  redirect(path + (qs ? (path.includes('?') ? '&' : '?') + qs : ''));
};

type Mas = { mas_vch_id: number; vchr_type: string; RefNo: string; A_T: string | null; UserName: string | null };
const getMas = (id: number) => one<Mas>('SELECT mas_vch_id, vchr_type, RefNo, A_T, UserName FROM fin_vch_mas WHERE mas_vch_id = ?', [id]);

// ───────────── v_xx.php: "Generate Voucher >>" ─────────────
async function generateVoucher__run(fd: FormData) {
  const user = await requireUser();
  const type = String(fd.get('type'));
  if (!isVType(type)) go('/accounts/voucher/CPV', { err: 'Unknown voucher type' });
  if (!canVoucher(user, type)) redirect('/no-access');
  const date = toIso(String(fd.get('voucher_date') || ''));
  if (!date) go(`/accounts/voucher/${type}`, { err: 'Enter a valid voucher date' });
  const { id } = await tx((c) =>
    createVoucher(c, {
      type: type as VType,
      date: date!,
      bookNo: String(fd.get('book_no') || '').trim() || null,
      payee: String(fd.get('payee') || '').trim() || null,
      user: user.username,
    }),
  );
  go(`/accounts/voucher/${type}/${id}`);
}

// ───────────── v_xx_items.php: "+ Add item" ─────────────
async function addVoucherItem__run(fd: FormData) {
  const user = await requireUser();
  const id = Number(fd.get('id'));
  const v = await getMas(id);
  if (v && !canVoucher(user, v.vchr_type)) redirect('/no-access');
  const back = v ? `/accounts/voucher/${v.vchr_type}/${id}` : '/accounts/pending';
  if (!v) go(back, { err: 'Voucher not found' });
  if (!isEditable(v!.A_T)) go(back, { err: 'This voucher is closed. Reopen it from Search to change it.' });
  const pageType = String(fd.get('page_type'));
  if (pageType !== v!.vchr_type) {
    await exec('INSERT INTO fin_vch_error_log (mas_vch_id, expected_type, actual_type, error_msg, detected_by) VALUES (?,?,?,?,?)', [
      id, pageType, v!.vchr_type, `Type mismatch: item for voucher #${id} (${v!.vchr_type}) was added from ${pageType} page`, user.username,
    ]);
    go(back, { err: `Blocked: voucher #${id} is ${v!.vchr_type}, not ${pageType}. This has been logged.` });
  }
  const gslCode = Number(fd.get('gsl_code'));
  const bank = Number(fd.get('bank') || 0) || null;
  const bankQ = bank ? `?bank=${bank}` : '';
  if (!gslCode) go(back + bankQ, { err: 'Pick an account (GSL) from the search list' });
  const amount = n(fd.get('amount'));
  if (!(amount > 0)) go(back + bankQ, { err: 'Enter an amount more than zero' });
  const description = String(fd.get('description') || '').trim();
  if (!description) go(back + bankQ, { err: 'Description is required' });
  const payee = String(fd.get('payee') || '').trim() || null;
  try {
    await tx(async (c) => {
      await addItem(c, { id, type: v!.vchr_type as VType, refNo: v!.RefNo }, {
        gslCode,
        dept: Number(fd.get('department') || 0) || null,
        description,
        amount,
        payee,
        side: fd.get('side') === 'Credit' ? 'Credit' : 'Debit',
        bankCode: bank,
        user: user.username,
      });
      if (payee) await exec('UPDATE fin_vch_mas SET Payee = COALESCE(NULLIF(Payee, \'\'), ?) WHERE mas_vch_id = ?', [payee, id], c);
    });
  } catch (e) {
    go(back + bankQ, { err: (e as Error).message });
  }
  revalidatePath(back);
  go(back + bankQ);
}

// JV: add a credit line and a debit line together (credit first, as entered)
async function addJvEntries__run(fd: FormData) {
  const user = await requireUser();
  const id = Number(fd.get('id'));
  const v = await getMas(id);
  if (v && !canVoucher(user, v.vchr_type)) redirect('/no-access');
  const back = v ? `/accounts/voucher/${v.vchr_type}/${id}` : '/accounts/pending';
  if (!v) go(back, { err: 'Voucher not found' });
  if (v!.vchr_type !== 'JV' || String(fd.get('page_type')) !== 'JV') go(back, { err: 'Credit + debit entries are only for JV' });
  if (!isEditable(v!.A_T)) go(back, { err: 'This voucher is closed. Reopen it from Search to change it.' });
  const sides = (['cr', 'dr'] as const).map((k) => ({
    k, side: k === 'cr' ? 'Credit' as const : 'Debit' as const, label: k === 'cr' ? 'credit' : 'debit',
    code: Number(fd.get(`${k}_gsl`) || 0), amount: n(fd.get(`${k}_amount`)),
    description: String(fd.get(`${k}_description`) || '').trim(), dept: Number(fd.get(`${k}_department`) || 0) || null,
  }));
  for (const x of sides) {
    if (!x.code) go(back + `?f=${x.k}_gsl`, { err: `Pick an account (GSL) for the ${x.label} entry` });
    if (!(x.amount > 0)) go(back + `?f=${x.k}_amount`, { err: `Enter the ${x.label} amount (more than zero)` });
    if (!x.description) go(back + `?f=${x.k}_description`, { err: `Description is required for the ${x.label} entry` });
  }
  if (sides[0].code === sides[1].code) go(back + '?f=dr_gsl', { err: 'Credit and debit cannot be the same account' });
  const payee = String(fd.get('payee') || '').trim() || null;
  try {
    await tx(async (c) => {
      for (const x of sides) {
        await addItem(c, { id, type: 'JV', refNo: v!.RefNo }, { gslCode: x.code, dept: x.dept, description: x.description, amount: x.amount, payee, side: x.side, user: user.username });
      }
      if (payee) await exec('UPDATE fin_vch_mas SET Payee = COALESCE(NULLIF(Payee, \'\'), ?) WHERE mas_vch_id = ?', [payee, id], c);
    });
  } catch (e) {
    go(back, { err: (e as Error).message });
  }
  revalidatePath(back);
  go(back, { ok: 'Credit and debit entries added' });
}

// Edit an item (both lines of a pair change together, so the voucher stays balanced)
async function editVoucherItem__run(fd: FormData) {
  const user = await requireUser();
  const id = Number(fd.get('id'));
  const pair = Number(fd.get('pair'));
  const v = await getMas(id);
  if (v && !canVoucher(user, v.vchr_type)) redirect('/no-access');
  if (!v) go('/accounts/pending', { err: 'Voucher not found' });
  const back = `/accounts/voucher/${v!.vchr_type}/${id}`;
  if (!isEditable(v!.A_T)) go(back, { err: 'This voucher is closed.' });
  const amount = n(fd.get('amount'));
  if (!(amount > 0)) go(back, { err: 'Amount must be more than zero' });
  const description = String(fd.get('description') || '').trim();
  const dept = Number(fd.get('department') || 0) || null;
  const lines = await q<{ chld_vch_id: number; Debit: number; Credit: number; Description: string }>(
    'SELECT chld_vch_id, Debit, Credit, Description FROM fin_vch_chld WHERE mas_vch_id = ? AND pair_id = ? ORDER BY chld_vch_id',
    [id, pair],
  );
  if (!lines.length) go(back, { err: 'Line not found' });
  await tx(async (c) => {
    for (const [i, l] of lines.entries()) {
      let dr = Number(l.Debit) > 0 ? amount : 0;
      let cr = Number(l.Credit) > 0 ? amount : 0;
      if (v!.vchr_type === 'JV') {
        const side = fd.get('side') === 'Credit' ? 'Credit' : 'Debit';
        dr = side === 'Debit' ? amount : 0;
        cr = side === 'Credit' ? amount : 0;
      }
      const desc = i === 0 ? description : String(l.Description).replace(/ - .*$/, '') + ' - ' + description;
      await exec('UPDATE fin_vch_chld c SET Debit = ?, Credit = ?, Description = ?, Department = COALESCE(?, (SELECT g.dept_code FROM fin_gsl s JOIN fin_gl g ON g.GL_id = s.GL_id WHERE s.GSL_code = c.GSL_code)), `user` = ? WHERE chld_vch_id = ?', [dr, cr, desc, dept, user.username, l.chld_vch_id], c);
    }
  });
  go(back, { ok: 'Item updated' });
}

async function deleteVoucherItem__run(fd: FormData) {
  const user = await requireUser();
  const id = Number(fd.get('id'));
  const pair = Number(fd.get('pair'));
  const v = await getMas(id);
  if (v && !canVoucher(user, v.vchr_type)) redirect('/no-access');
  if (!v) go('/accounts/pending', { err: 'Voucher not found' });
  const back = `/accounts/voucher/${v!.vchr_type}/${id}`;
  if (!isEditable(v!.A_T)) go(back, { err: 'This voucher is closed.' });
  const lines = await q<{ GSL_code: number; GSL: string; Debit: number; Credit: number; Description: string }>(
    'SELECT GSL_code, GSL, Debit, Credit, Description FROM fin_vch_chld WHERE mas_vch_id = ? AND pair_id = ?',
    [id, pair],
  );
  await tx(async (c) => {
    await exec('DELETE FROM fin_vch_chld WHERE mas_vch_id = ? AND pair_id = ?', [id, pair], c);
    await exec('INSERT INTO fin_vch_deleted_log (mas_vch_id, RefNo, vchr_type, action, details, by_user) VALUES (?,?,?,?,?,?)', [
      id, v!.RefNo, v!.vchr_type, 'Line deleted',
      lines.map((l) => `${l.GSL_code} ${l.GSL} | ${l.Description} | Dr ${l.Debit} Cr ${l.Credit}`).join('\n'),
      user.username,
    ], c);
  });
  go(back, { ok: 'Item deleted' });
}

async function updateVoucherHeader__run(fd: FormData) {
  const user = await requireUser();
  const id = Number(fd.get('id'));
  const v = await getMas(id);
  if (v && !canVoucher(user, v.vchr_type)) redirect('/no-access');
  if (!v) go('/accounts/pending', { err: 'Voucher not found' });
  const back = `/accounts/voucher/${v!.vchr_type}/${id}`;
  if (!isEditable(v!.A_T)) go(back, { err: 'This voucher is closed.' });
  const date = toIso(String(fd.get('voucher_date') || ''));
  if (!date) go(back, { err: 'Enter a valid date' });
  await exec('UPDATE fin_vch_mas SET VoucherDate = ?, BookNo = ?, Payee = ? WHERE mas_vch_id = ?', [
    date, String(fd.get('book_no') || '').trim() || null, String(fd.get('payee') || '').trim() || null, id,
  ]);
  go(back, { ok: 'Voucher details saved' });
}

// "Submit" on the items page and "Submit it" on Pending Vouchers → A_T = 'Forward'
async function submitVoucher__run(fd: FormData) {
  const user = await requireUser();
  const id = Number(fd.get('id'));
  const from = String(fd.get('from') || '');
  const v = await getMas(id);
  if (v && !canVoucher(user, v.vchr_type)) redirect('/no-access');
  if (!v) go('/accounts/pending', { err: 'Voucher not found' });
  const back = from === 'pending' ? '/accounts/pending' : from === 'reopened' ? '/accounts/reopened' : `/accounts/voucher/${v!.vchr_type}/${id}`;
  if (!isEditable(v!.A_T)) go(back, { err: 'This voucher was already submitted.' });
  const pageType = from === 'items' ? String(fd.get('page_type')) : null;
  const err = await checkBeforeSubmit(id, pageType, user.username);
  if (err) go(back, { err });
  await exec("UPDATE fin_vch_mas SET A_T = 'Forward', complete_submition = NOW() WHERE mas_vch_id = ?", [id]);
  if (from === 'items') redirect(`/print/voucher/${id}?submitted=1`);
  go(back, { ok: `Voucher ${v!.RefNo} submitted for authentication` });
}

// Pending Vouchers → "Trash it"
async function trashVoucher__run(fd: FormData) {
  const user = await requireUser('acc.trash');
  const id = Number(fd.get('id'));
  const back = fd.get('from') === 'reopened' ? '/accounts/reopened' : '/accounts/pending';
  const v = await getMas(id);
  if (!v) go(back, { err: 'Voucher not found' });
  if (!isEditable(v!.A_T)) go(back, { err: 'Only pending or reopened vouchers can be trashed' });
  // a voucher made by a receipt (or by reversing one) must go through Reverse on the booking, otherwise the receipt stays and Accounts no longer match it
  const rec = await one<{ receipt_no: number; booking_id: number; reg_no: string; amount: number }>(
    'SELECT p.receipt_no, p.booking_id, b.reg_no, p.amount FROM payments p JOIN bookings b ON b.id = p.booking_id WHERE p.voucher_id = ? AND p.from_voucher = 0 LIMIT 1', [id]);
  if (rec) {
    const no = String(rec.receipt_no).padStart(4, '0');
    go(back, { err: Number(rec.amount) < 0
      ? `${v!.RefNo} is the reversal entry of receipt ${no} (${rec.reg_no}) and cannot be trashed. Submit it again so the ledger stays correct.`
      : `${v!.RefNo} belongs to receipt ${no} of ${rec.reg_no}. Open the booking and use "Reverse" on that receipt instead; it removes this voucher and the receipt together.` });
  }
  const lines = await q<{ GSL_code: number; GSL: string; Debit: number; Credit: number; Description: string }>(
    'SELECT GSL_code, GSL, Debit, Credit, Description FROM fin_vch_chld WHERE mas_vch_id = ?', [id],
  );
  await tx(async (c) => {
    await exec("UPDATE fin_vch_mas SET A_T = 'Trashed', Authenticate = ?, complete_submition = NOW() WHERE mas_vch_id = ?", [user.username, id], c);
    await exec('INSERT INTO fin_vch_deleted_log (mas_vch_id, RefNo, vchr_type, action, details, by_user) VALUES (?,?,?,?,?,?)', [
      id, v!.RefNo, v!.vchr_type, 'Trashed',
      lines.map((l) => `${l.GSL_code} ${l.GSL} | ${l.Description} | Dr ${l.Debit} Cr ${l.Credit}`).join('\n') || '(no lines)',
      user.username,
    ], c);
  });
  go(back, { ok: `Voucher ${v!.RefNo} moved to Deleted Logs` });
}

// Authenticate Vouchers → A_T = 'Yes' or 'Cancel'
async function authenticateVoucher__run(fd: FormData) {
  const user = await requireUser('acc.authenticate');
  const id = Number(fd.get('id'));
  const decision = String(fd.get('decision'));
  const v = await getMas(id);
  if (!v || v.A_T !== 'Forward') go('/accounts/authenticate', { err: 'This voucher is no longer waiting for authentication' });
  if (decision === 'yes') {
    const t = await voucherTotals(id);
    if (t.lines < 2 || !t.balanced) go('/accounts/authenticate', { err: `Voucher ${v!.RefNo} is not balanced and cannot be authenticated` });
    await exec("UPDATE fin_vch_mas SET A_T = 'Yes', Authenticate = ? WHERE mas_vch_id = ?", [user.username, id]);
    const files = await syncFilesForVoucher(id, user.username); // direct entries on a file account update its schedule
    go('/accounts/authenticate', { ok: `Voucher ${v!.RefNo} authenticated${files ? ` · ${files} plot file${files > 1 ? 's' : ''} updated` : ''}` });
  }
  await exec("UPDATE fin_vch_mas SET A_T = 'Cancel', Authenticate = ? WHERE mas_vch_id = ?", [user.username, id]);
  go('/accounts/authenticate', { ok: `Voucher ${v!.RefNo} sent back to ${v!.UserName || 'the maker'} for correction` });
}

// Search → "ReOpen" with a reason; keeps a snapshot like fin_vch_mas_edit / fin_vch_chld_edit
async function reopenVoucher__run(fd: FormData) {
  const user = await requireUser('acc.reopen');
  const id = Number(fd.get('id'));
  const reason = String(fd.get('reason') || '').trim();
  const back = String(fd.get('back') || '/accounts/search');
  if (!reason) go(back, { err: 'Please enter a reason before reopening' });
  const v = await one<Record<string, unknown>>('SELECT * FROM fin_vch_mas WHERE mas_vch_id = ?', [id]);
  if (!v) go(back, { err: 'Voucher not found' });
  if (!['Yes', 'Forward', 'Reopened'].includes(String(v!.A_T))) go(back, { err: 'Only forwarded or authenticated vouchers can be reopened' });
  const lines = await q('SELECT * FROM fin_vch_chld WHERE mas_vch_id = ?', [id]);
  await tx(async (c) => {
    await exec('INSERT INTO fin_vch_mas_edit (mas_vch_id, request_reason, who_requested, snapshot) VALUES (?,?,?,?)', [id, reason, user.username, JSON.stringify({ voucher: v, lines })], c);
    await exec("UPDATE fin_vch_mas SET A_T = 'Reopened' WHERE mas_vch_id = ?", [id], c);
  });
  await syncFilesForVoucher(id, user.username); // its effect on plot files is undone until it is authenticated again
  go(back, { ok: `Voucher #${id} has been reopened` });
}

async function resolveError__run(fd: FormData) {
  const user = await requireUser();
  if (!canAny(user, 'acc.search', 'acc.authenticate', 'acc.vouchers')) redirect('/no-access');
  await exec('UPDATE fin_vch_error_log SET resolved = 1, resolved_by = ?, resolved_at = NOW() WHERE id = ?', [user.username, Number(fd.get('id'))]);
  go('/accounts/error-logs', { ok: 'Marked as resolved' });
}

// ───────────── Charts of Accounts ─────────────
async function addGl__run(fd: FormData) {
  const user = await requireUser('acc.coa');
  const ma = Number(fd.get('ma_id'));
  const name = String(fd.get('name') || '').trim().toUpperCase();
  let start = Number(fd.get('start') || 0);
  let end = Number(fd.get('end') || 0);
  const back = `/accounts/coa?new_gl=${ma}`;
  const main = await one<{ rang_start: number; rang_end: number }>('SELECT rang_start, rang_end FROM fin_mainaccounts WHERE ma_id = ?', [ma]);
  if (!main) go('/accounts/coa', { err: 'Choose a main account' });
  if (!name) go(back, { err: 'GL name is required' });
  if (!start) {
    const r = await one<{ m: number | null }>('SELECT MAX(rang_end) AS m FROM fin_gl WHERE ma_id = ?', [ma]);
    start = Math.ceil(((r?.m ?? main!.rang_start) + 1) / 1000) * 1000;
    end = start + 999;
  }
  if (!end) end = start + 999;
  if (!(start >= main!.rang_start && end <= main!.rang_end && start < end)) go(back, { err: `No room left: codes must be inside ${main!.rang_start}–${main!.rang_end}` });
  const overlap = await one('SELECT GL_id FROM fin_gl WHERE rang_start <= ? AND rang_end >= ?', [end, start]);
  if (overlap) go(back, { err: 'These codes are already used by another GL' });
  const dept = Number(fd.get('dept_code') || 0) || null;
  const res = await exec('INSERT INTO fin_gl (ma_id, GL_name, rang_start, rang_end, `user`, dept_code) VALUES (?,?,?,?,?,?)', [ma, name, start, end, user.username, dept]);
  go(`/accounts/coa?gl=${res.insertId}`, { ok: `GL ${start} · ${name} created. Now add its accounts (GSL).` });
}

async function addGsl__run(fd: FormData) {
  const user = await requireUser('acc.coa');
  const glId = Number(fd.get('gl_id'));
  const name = String(fd.get('name') || '').trim();
  const parent = Number(fd.get('parent_code') || 0) || null;
  const back = `/accounts/coa?gl=${glId}`;
  const gl = await one<{ rang_start: number; rang_end: number }>('SELECT rang_start, rang_end FROM fin_gl WHERE GL_id = ?', [glId]);
  if (!gl) go('/accounts/coa', { err: 'Choose a GL' });
  if (!name) go(back, { err: 'Account name is required' });
  if (parent) {
    const why = await subAccountBlock(parent, glId);
    if (why) go(back, { err: why });
  }
  let code = Number(fd.get('code') || 0);
  if (!code) code = (await nextGslCode(glId)) ?? 0;
  if (!code || code < gl!.rang_start || code > gl!.rang_end) go(back, { err: `Code must be inside ${gl!.rang_start}–${gl!.rang_end}` });
  if (await one('SELECT GSL_ID FROM fin_gsl WHERE GSL_code = ?', [code])) go(back, { err: `Code ${code} is already used` });
  const ob = n(fd.get('ob_amount'));
  const obDate = ob > 0 ? toIso(String(fd.get('ob_date') || '')) : null;
  if (ob > 0 && !obDate) go(back + '&f=ob_date', { err: 'Enter the opening balance date' });
  let vRef = '';
  try {
    await tx(async (c) => {
      await exec('INSERT INTO fin_gsl (GL_id, parent_code, GSL_code, GSL_name, Description, gsl_user) VALUES (?,?,?,?,?,?)', [
        glId, parent, code, name, String(fd.get('description') || '').trim() || name, user.username,
      ], c);
      if (ob > 0) vRef = (await postOpeningBalance(c, { code, amount: ob, side: fd.get('ob_side') === 'Credit' ? 'Credit' : 'Debit', date: obDate!, narration: String(fd.get('ob_narration') || ''), user: user.username })).refNo;
    });
  } catch (e) {
    go(back, { err: (e as Error).message });
  }
  go(back, { ok: `${parent ? 'Sub-account' : 'Account'} ${code} · ${name} added${vRef ? ` · opening balance ${vRef} sent to Authenticate Vouchers` : ''}` });
}

/** Why a GSL cannot get sub-accounts (null when it can). Accounts the app posts to by itself must stay plain accounts. */
// Opening balance of an existing account (a JV against "Opening Balances", sent to Authenticate Vouchers)
async function addOpeningBalance__run(fd: FormData) {
  const user = await requireUser('acc.coa');
  const code = Number(fd.get('code'));
  const glId = Number(fd.get('gl_id'));
  const back = `/accounts/coa?gl=${glId}`;
  const amount = n(fd.get('ob_amount'));
  const date = toIso(String(fd.get('ob_date') || ''));
  if (!(amount > 0)) go(back + '&f=ob_amount', { err: 'Enter the opening balance amount' });
  if (!date) go(back + '&f=ob_date', { err: 'Enter the opening balance date' });
  let ref = '';
  try {
    ref = (await tx((c) => postOpeningBalance(c, { code, amount, side: fd.get('ob_side') === 'Credit' ? 'Credit' : 'Debit', date: date!, narration: String(fd.get('ob_narration') || ''), user: user.username }))).refNo;
  } catch (e) {
    go(back, { err: (e as Error).message });
  }
  go(back, { ok: `Opening balance ${ref} for ${code} sent to Authenticate Vouchers` });
}
export async function addOpeningBalance(...args: Parameters<typeof addOpeningBalance__run>) {
  return audited('addOpeningBalance', addOpeningBalance__run, args);
}

// ───────────── Delete GSL / GL (only when turned on in Settings, and only when nothing uses them) ─────────────

async function deleteGsl__run(fd: FormData) {
  const user = await requireUser('acc.coa');
  const code = Number(fd.get('code'));
  const g = await one<{ GL_id: number; GSL_name: string }>('SELECT GL_id, GSL_name FROM fin_gsl WHERE GSL_code = ?', [code]);
  const back = g ? `/accounts/coa?gl=${g.GL_id}` : '/accounts/coa';
  if (!(await flag(COA_DELETE))) go(back, { err: 'Deleting accounts is turned off. A Super Admin can turn it on in Project settings → Accounts.' });
  if (!g) go(back, { err: 'Account not found' });
  const why = await gslDeleteBlock(code);
  if (why) go(back, { err: `${code} · ${g!.GSL_name} cannot be deleted: ${why}.` });
  await exec('DELETE FROM fin_gsl WHERE GSL_code = ?', [code]);
  go(back, { ok: `Account ${code} · ${g!.GSL_name} deleted` });
}
export async function deleteGsl(...args: Parameters<typeof deleteGsl__run>) {
  return audited('deleteGsl', deleteGsl__run, args);
}

async function deleteGl__run(fd: FormData) {
  const user = await requireUser('acc.coa');
  const glId = Number(fd.get('gl_id'));
  const back = `/accounts/coa?gl=${glId}`;
  if (!(await flag(COA_DELETE))) go(back, { err: 'Deleting accounts is turned off. A Super Admin can turn it on in Project settings → Accounts.' });
  const gl = await one<{ GL_name: string; rang_start: number; rang_end: number }>('SELECT GL_name, rang_start, rang_end FROM fin_gl WHERE GL_id = ?', [glId]);
  if (!gl) go('/accounts/coa', { err: 'GL not found' });
  const n = await one<{ n: number }>('SELECT COUNT(*) AS n FROM fin_gsl WHERE GL_id = ? OR GSL_code BETWEEN ? AND ?', [glId, gl!.rang_start, gl!.rang_end]);
  if (Number(n?.n) > 0) go(back, { err: `${gl!.GL_name} still has ${n!.n} account${Number(n!.n) === 1 ? '' : 's'}. Delete or move them first.` });
  const lines = await one<{ n: number }>('SELECT COUNT(*) AS n FROM fin_vch_chld WHERE GSL_code BETWEEN ? AND ?', [gl!.rang_start, gl!.rang_end]);
  if (Number(lines?.n) > 0) go(back, { err: `${gl!.GL_name} cannot be deleted: vouchers use codes in its range.` });
  await exec('DELETE FROM fin_gl WHERE GL_id = ?', [glId]);
  go('/accounts/coa', { ok: `GL ${gl!.GL_name} deleted` });
}
export async function deleteGl(...args: Parameters<typeof deleteGl__run>) {
  return audited('deleteGl', deleteGl__run, args);
}

async function subAccountBlock(parent: number, glId: number): Promise<string | null> {
  const p = await one<{ GSL_code: number; GSL_name: string; GL_id: number; parent_code: number | null }>('SELECT GSL_code, GSL_name, GL_id, parent_code FROM fin_gsl WHERE GSL_code = ?', [parent]);
  if (!p || p.GL_id !== glId) return 'That account is not in this GL';
  const label = `${p.GSL_code} · ${p.GSL_name}`;
  if (p.parent_code) return `${label} is already a sub-account. Sub-accounts cannot have their own sub-accounts.`;
  if ((parent >= RANGE.cash[0] && parent <= RANGE.cash[1]) || (parent >= RANGE.bank[0] && parent <= RANGE.bank[1])) return `${label} is a cash or bank account. Add another cash or bank account instead of a sub-account.`;
  if (Object.values(SYS).includes(parent)) return `${label} is used by the app for automatic entries, so it cannot have sub-accounts.`;
  if (await one("SELECT id FROM bookings WHERE gsl_code = ? LIMIT 1", [parent])) return `${label} is a customer file account, so it cannot have sub-accounts.`;
  if (await one('SELECT id FROM agents WHERE gsl_code = ? LIMIT 1', [parent])) return `${label} is an agent's account, so it cannot have sub-accounts.`;
  return null;
}

async function renameGsl__run(fd: FormData) {
  await requireUser('acc.coa');
  const code = Number(fd.get('code'));
  const name = String(fd.get('name') || '').trim();
  const gl = Number(fd.get('gl_id'));
  if (!name) go(`/accounts/coa?gl=${gl}`, { err: 'Name is required' });
  await exec('UPDATE fin_gsl SET GSL_name = ? WHERE GSL_code = ?', [name, code]);
  go(`/accounts/coa?gl=${gl}`, { ok: 'Account renamed' });
}

async function renameGl__run(fd: FormData) {
  await requireUser('acc.coa');
  const id = Number(fd.get('gl_id'));
  const name = String(fd.get('name') || '').trim().toUpperCase();
  if (!name) go(`/accounts/coa?gl=${id}`, { err: 'Name is required' });
  await exec('UPDATE fin_gl SET GL_name = ? WHERE GL_id = ?', [name, id]);
  go(`/accounts/coa?gl=${id}`, { ok: 'GL renamed' });
}

async function renameDepartment__run(fd: FormData) {
  await requireUser('acc.coa');
  const code = Number(fd.get('code'));
  const name = String(fd.get('name') || '').trim();
  const active = fd.get('active') === 'on' ? 1 : 0;
  if (!name) go('/accounts/coa?depts=1', { err: 'Department name is required' });
  if (await one('SELECT Code FROM fin_dept WHERE Department = ? AND Code <> ?', [name, code])) go('/accounts/coa?depts=1', { err: `Department ${name} already exists` });
  await exec('UPDATE fin_dept SET Department = ?, active = ? WHERE Code = ?', [name, active, code]);
  go('/accounts/coa?depts=1', { ok: `Department ${code} saved${active ? '' : ' (switched off: it is no longer offered on new lines)'}` });
}

async function setGlDepartment__run(fd: FormData) {
  await requireUser('acc.coa');
  const glId = Number(fd.get('gl_id'));
  const dept = Number(fd.get('dept_code') || 0) || null;
  if (dept && !(await one('SELECT Code FROM fin_dept WHERE Code = ?', [dept]))) go(`/accounts/coa?gl=${glId}`, { err: 'Department not found' });
  await exec('UPDATE fin_gl SET dept_code = ? WHERE GL_id = ?', [dept, glId]);
  const d = dept ? await one<{ Department: string }>('SELECT Department FROM fin_dept WHERE Code = ?', [dept]) : null;
  go(`/accounts/coa?gl=${glId}`, { ok: d ? `New lines on this GL's accounts will be in ${d.Department} unless another department is chosen` : 'GL department removed' });
}

async function addDepartment__run(fd: FormData) {
  await requireUser('acc.coa');
  const name = String(fd.get('name') || '').trim();
  if (!name) go('/accounts/coa?depts=1', { err: 'Department name is required' });
  if (await one('SELECT Code FROM fin_dept WHERE Department = ?', [name])) go('/accounts/coa?depts=1', { err: `Department ${name} already exists` });
  const max = await one<{ m: number | null }>('SELECT MAX(Code) AS m FROM fin_dept');
  await exec('INSERT INTO fin_dept (Code, Department) VALUES (?,?)', [(max?.m ?? 10) + 1, name]);
  go('/accounts/coa?depts=1', { ok: `Department ${name} added` });
}

// Every action is written to the audit log (who, what was entered, result)
export async function generateVoucher(...args: Parameters<typeof generateVoucher__run>) {
  return audited('generateVoucher', generateVoucher__run, args);
}
export async function addJvEntries(...args: Parameters<typeof addJvEntries__run>) {
  return audited('addJvEntries', addJvEntries__run, args);
}
export async function addVoucherItem(...args: Parameters<typeof addVoucherItem__run>) {
  return audited('addVoucherItem', addVoucherItem__run, args);
}
export async function editVoucherItem(...args: Parameters<typeof editVoucherItem__run>) {
  return audited('editVoucherItem', editVoucherItem__run, args);
}
export async function deleteVoucherItem(...args: Parameters<typeof deleteVoucherItem__run>) {
  return audited('deleteVoucherItem', deleteVoucherItem__run, args);
}
export async function updateVoucherHeader(...args: Parameters<typeof updateVoucherHeader__run>) {
  return audited('updateVoucherHeader', updateVoucherHeader__run, args);
}
export async function submitVoucher(...args: Parameters<typeof submitVoucher__run>) {
  return audited('submitVoucher', submitVoucher__run, args);
}
export async function trashVoucher(...args: Parameters<typeof trashVoucher__run>) {
  return audited('trashVoucher', trashVoucher__run, args);
}
export async function authenticateVoucher(...args: Parameters<typeof authenticateVoucher__run>) {
  return audited('authenticateVoucher', authenticateVoucher__run, args);
}
export async function reopenVoucher(...args: Parameters<typeof reopenVoucher__run>) {
  return audited('reopenVoucher', reopenVoucher__run, args);
}
export async function resolveError(...args: Parameters<typeof resolveError__run>) {
  return audited('resolveError', resolveError__run, args);
}
export async function addGl(...args: Parameters<typeof addGl__run>) {
  return audited('addGl', addGl__run, args);
}
export async function addGsl(...args: Parameters<typeof addGsl__run>) {
  return audited('addGsl', addGsl__run, args);
}
export async function renameGsl(...args: Parameters<typeof renameGsl__run>) {
  return audited('renameGsl', renameGsl__run, args);
}
export async function renameGl(...args: Parameters<typeof renameGl__run>) {
  return audited('renameGl', renameGl__run, args);
}
export async function addDepartment(...args: Parameters<typeof addDepartment__run>) {
  return audited('addDepartment', addDepartment__run, args);
}
export async function renameDepartment(...args: Parameters<typeof renameDepartment__run>) {
  return audited('renameDepartment', renameDepartment__run, args);
}
export async function setGlDepartment(...args: Parameters<typeof setGlDepartment__run>) {
  return audited('setGlDepartment', setGlDepartment__run, args);
}
