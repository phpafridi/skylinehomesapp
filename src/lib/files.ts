import 'server-only';
import type { PoolConnection } from 'mysql2/promise';
import { exec, nextCounter, one, q, tx } from './db';
import { createVoucher } from './accounts';
import { PAYMENT_MODES, round2, todayIso } from './format';
import { postEntry } from './entries';
import { receivePaymentTx } from './society';
import type { Entry } from './suggest';

type Mode = keyof typeof PAYMENT_MODES;

const log = (c: PoolConnection, user: string, action: string, msg: string) =>
  exec('INSERT INTO activity_log (user_name, action, message) VALUES (?,?,?)', [user, action, msg.slice(0, 500)], c);

// ───────────────────────── Agents & commission ─────────────────────────

/** Agents are records only. Their account (GSL) is created by the user in Charts of Accounts and linked on the agent page. */
export async function createAgent(a: { type: 'COMPANY' | 'EXECUTIVE'; name: string; phone: string | null; cnic: string | null; pct: number; gslCode: number | null }) {
  const { insertId } = await exec('INSERT INTO agents (type, name, phone, cnic, default_pct, gsl_code) VALUES (?,?,?,?,?,?)', [a.type, a.name, a.phone, a.cnic, a.pct, a.gslCode]);
  return insertId;
}

/** Earned commission, paid and payable for one agent – from the records, not from the ledger. */
export async function agentTotals(agentId: number) {
  const r = await one<{ earned: number; reversed: number; paid: number }>(
    `SELECT (SELECT COALESCE(SUM(amount),0) FROM commissions WHERE agent_id = ?) AS earned,
            (SELECT COALESCE(SUM(amount),0) FROM commissions WHERE agent_id = ? AND reversed = 1) AS reversed,
            (SELECT COALESCE(SUM(amount),0) FROM commission_payments WHERE agent_id = ?) AS paid`,
    [agentId, agentId, agentId],
  );
  const earned = Number(r?.earned || 0), reversed = Number(r?.reversed || 0), paid = Number(r?.paid || 0);
  return { earned, reversed, paid, payable: round2(earned - reversed - paid) };
}

/**
 * Commission is earned in full once the down payment is fully received (or on approval when there is no down payment).
 * Only the record is made here; its entry is posted from the booking or agent page ("Post entry").
 */
export async function maybeEarnCommission(c: PoolConnection, bookingId: number, _userName: string, date: string) {
  const b = await one<{ status: string; commission_posted: number; plot_price: number; feature_charge: number; discount: number;
    company_id: number | null; company_pct: number; executive_id: number | null; executive_pct: number; reg_no: string }>(
    'SELECT * FROM bookings WHERE id = ? FOR UPDATE', [bookingId], c,
  );
  if (!b || b.status !== 'APPROVED' || b.commission_posted) return;
  const dp = await one<{ due: number | null; paid: number | null }>("SELECT SUM(amount) AS due, SUM(paid_amount) AS paid FROM installments WHERE booking_id = ? AND kind = 'DOWN_PAYMENT'", [bookingId], c);
  if (dp && Number(dp.due || 0) - Number(dp.paid || 0) > 0.009) return;
  const base = round2(Number(b.plot_price) + Number(b.feature_charge) - Number(b.discount));
  await exec('UPDATE bookings SET commission_posted = 1 WHERE id = ?', [bookingId], c);
  for (const [id, pct] of [[b.company_id, Number(b.company_pct)], [b.executive_id, Number(b.executive_pct)]] as const) {
    if (!id || !(pct > 0)) continue;
    const amount = round2((base * pct) / 100);
    if (amount > 0) await exec('INSERT INTO commissions (booking_id, agent_id, pct, base, amount, earned_at) VALUES (?,?,?,?,?,?)', [bookingId, id, pct, base, amount, date], c);
  }
  await log(c, _userName, 'Commission earned', `${b.reg_no} · down payment complete`);
}

/** Post the entry for earned commission of a booking (Dr commission expense · Cr agent), chosen by the user. */
export async function postCommissionEntry(bookingId: number, entry: Entry, user: string) {
  return tx(async (c) => {
    const rows = await q<{ id: number; voucher_id: number | null }>('SELECT id, voucher_id FROM commissions WHERE booking_id = ? AND reversed = 0 FOR UPDATE', [bookingId], c);
    const open = rows.filter((r) => !r.voucher_id);
    if (!open.length) throw new Error('Commission entry is already posted');
    const b = await one<{ reg_no: string }>('SELECT reg_no FROM bookings WHERE id = ?', [bookingId], c);
    const v = await postEntry(c, { ...entry, post: true }, { date: todayIso(), payee: 'Commission ' + b?.reg_no, user, source: 'BOOKING' });
    for (const r of open) await exec('UPDATE commissions SET voucher_id = ? WHERE id = ?', [v!.id, r.id], c);
    return v!;
  });
}

/** Pay an agent. The entry (normally Dr Agent · Cr Cash/Bank) is the user's. */
export async function payCommission(p: { agentId: number; date: string; amount: number; mode: Mode; bankCode: number | null; instrumentNo: string | null; notes: string | null; user: string; entry: Entry }) {
  const t = await agentTotals(p.agentId);
  return tx(async (c) => {
    const ag = await one<{ name: string }>('SELECT name FROM agents WHERE id = ? FOR UPDATE', [p.agentId], c);
    if (!ag) throw new Error('Agent not found');
    const amount = round2(p.amount);
    if (!(amount > 0)) throw new Error('Amount must be more than zero');
    if (amount > t.payable + 0.009) throw new Error(`Only Rs ${t.payable.toLocaleString('en-US')} is payable to ${ag.name}`);
    const v = await postEntry(c, p.entry, { date: p.date, payee: ag.name, user: p.user, source: 'PAYMENT' });
    const { insertId } = await exec(
      'INSERT INTO commission_payments (agent_id, date, amount, mode, bank_gsl_code, instrument_no, notes, voucher_id, paid_by_name) VALUES (?,?,?,?,?,?,?,?,?)',
      [p.agentId, p.date, amount, p.mode, p.mode === 'CASH' ? null : p.bankCode, p.instrumentNo, p.notes, v?.id ?? null, p.user], c,
    );
    await log(c, p.user, 'Commission paid', `${ag.name} · Rs ${amount.toLocaleString('en-US')}${v ? ' · ' + v.refNo : ' · not posted yet'}`);
    return { id: insertId, voucherId: v?.id ?? null };
  });
}

// ───────────────────────── Cancel file & refund ─────────────────────────

export async function cancelPreview(bookingId: number) {
  const b = await one<{ status: string; total_price: number; plot_price: number; feature_charge: number; discount: number; development_charges: number; reg_no: string; gsl_code: number | null; sale_voucher_id: number | null; plot_type: string }>(
    'SELECT b.status, b.total_price, b.plot_price, b.feature_charge, b.discount, b.development_charges, b.reg_no, b.gsl_code, b.sale_voucher_id, p.type AS plot_type FROM bookings b JOIN plots p ON p.id = b.plot_id WHERE b.id = ?', [bookingId],
  );
  if (!b) return null;
  const paid = await one<{ s: number | null }>('SELECT SUM(paid_amount) AS s FROM installments WHERE booking_id = ?', [bookingId]);
  const fees = await one<{ reg: number | null; tf: number | null }>('SELECT SUM(IF(is_registration_fee = 1, amount, 0)) AS reg, SUM(IF(is_transfer_fee = 1, amount, 0)) AS tf FROM payments WHERE booking_id = ?', [bookingId]);
  const sale = b.sale_voucher_id ? await one<{ s: number | null }>('SELECT SUM(Debit) AS s FROM fin_vch_chld WHERE mas_vch_id = ? AND GSL_code = ?', [b.sale_voucher_id, b.gsl_code ?? 0]) : null;
  const comms = await q<{ id: number; agent_id: number; name: string; type: string; amount: number; reversed: number; voucher_id: number | null; gsl_code: number | null }>(
    'SELECT c.id, c.agent_id, a.name, a.type, c.amount, c.reversed, c.voucher_id, a.gsl_code FROM commissions c JOIN agents a ON a.id = c.agent_id WHERE c.booking_id = ?', [bookingId],
  );
  return { ...b, paid: round2(Number(paid?.s || 0)), regFees: round2(Number(fees?.reg || 0)), transferFees: round2(Number(fees?.tf || 0)), saleAmount: round2(Number(sale?.s || 0)), comms };
}

/** Cancel an approved file. Records the amounts; the entry (if any) is the user's. Plot becomes Available for resale. */
export async function cancelFile(p: { bookingId: number; deduction: number; reason: string; reverseCommission: boolean; user: string; entry: Entry }) {
  return tx(async (c) => {
    const b = await one<{ id: number; status: string; reg_no: string; plot_id: number; cust: string }>(
      'SELECT b.id, b.status, b.reg_no, b.plot_id, cu.name AS cust FROM bookings b JOIN customers cu ON cu.id = b.customer_id WHERE b.id = ? FOR UPDATE', [p.bookingId], c,
    );
    if (!b) throw new Error('Booking not found');
    if (b.status !== 'APPROVED') throw new Error('Only approved files can be cancelled. A pending booking can simply be rejected.');
    const paidRow = await one<{ s: number | null }>('SELECT SUM(paid_amount) AS s FROM installments WHERE booking_id = ?', [b.id], c);
    const paid = round2(Number(paidRow?.s || 0));
    const deduction = round2(p.deduction);
    if (deduction < 0 || deduction > paid + 0.009) throw new Error(`Deduction must be between 0 and the amount paid (Rs ${paid.toLocaleString('en-US')})`);
    if (!p.reason.trim()) throw new Error('Reason is required');
    const date = todayIso();
    const v = await postEntry(c, p.entry, { date, payee: b.cust, user: p.user, source: 'BOOKING' });
    if (p.reverseCommission) await exec('UPDATE commissions SET reversed = 1, reversed_at = ?, reverse_voucher_id = ? WHERE booking_id = ? AND reversed = 0', [date, v?.id ?? null, b.id], c);
    const refundDue = round2(paid - deduction);
    await exec(
      "UPDATE bookings SET status = 'CANCELLED', cancelled_at = NOW(), cancel_reason = ?, cancel_paid = ?, cancel_deduction = ?, refund_due = ?, cancelled_by_name = ?, cancel_voucher_id = ? WHERE id = ?",
      [p.reason.trim(), paid, deduction, refundDue, p.user, v?.id ?? null, b.id], c,
    );
    await exec("UPDATE plots SET status = 'AVAILABLE' WHERE id = ?", [b.plot_id], c);
    await log(c, p.user, 'File cancelled', `${b.reg_no} · ${b.cust} · paid Rs ${paid.toLocaleString('en-US')}, deduction Rs ${deduction.toLocaleString('en-US')}, refund due Rs ${refundDue.toLocaleString('en-US')}${v ? ' · ' + v.refNo : ''}`);
    return { refNo: v?.refNo ?? null, refundDue };
  });
}

/** Post the cancellation entry later (if it was not posted when cancelling). */
export async function postCancelEntry(bookingId: number, entry: Entry, user: string) {
  return tx(async (c) => {
    const b = await one<{ cancel_voucher_id: number | null; status: string; cust: string }>('SELECT b.cancel_voucher_id, b.status, cu.name AS cust FROM bookings b JOIN customers cu ON cu.id = b.customer_id WHERE b.id = ? FOR UPDATE', [bookingId], c);
    if (!b || b.status !== 'CANCELLED') throw new Error('Not a cancelled file');
    if (b.cancel_voucher_id) throw new Error('Cancellation entry is already posted');
    const v = await postEntry(c, { ...entry, post: true }, { date: todayIso(), payee: b.cust, user, source: 'BOOKING' });
    await exec('UPDATE bookings SET cancel_voucher_id = ? WHERE id = ?', [v!.id, bookingId], c);
    await exec('UPDATE commissions SET reverse_voucher_id = ? WHERE booking_id = ? AND reversed = 1 AND reverse_voucher_id IS NULL', [v!.id, bookingId], c);
    return v!;
  });
}

/** Refund to the customer. The entry (normally Dr File · Cr Cash/Bank) is the user's. */
export async function payRefund(p: { bookingId: number; date: string; amount: number; mode: Mode; bankCode: number | null; instrumentNo: string | null; notes: string | null; user: string; entry: Entry }) {
  return tx(async (c) => {
    const b = await one<{ reg_no: string; status: string; refund_due: number; cust: string }>(
      'SELECT b.reg_no, b.status, b.refund_due, cu.name AS cust FROM bookings b JOIN customers cu ON cu.id = b.customer_id WHERE b.id = ? FOR UPDATE', [p.bookingId], c,
    );
    if (!b || b.status !== 'CANCELLED') throw new Error('Refunds are only for cancelled files');
    const done = await one<{ s: number | null }>('SELECT SUM(amount) AS s FROM refunds WHERE booking_id = ?', [p.bookingId], c);
    const left = round2(Number(b.refund_due) - Number(done?.s || 0));
    const amount = round2(p.amount);
    if (!(amount > 0)) throw new Error('Amount must be more than zero');
    if (amount > left + 0.009) throw new Error(`Only Rs ${left.toLocaleString('en-US')} is left to refund`);
    const v = await postEntry(c, p.entry, { date: p.date, payee: b.cust, user: p.user, source: 'PAYMENT' });
    const { insertId } = await exec(
      'INSERT INTO refunds (booking_id, date, amount, mode, bank_gsl_code, instrument_no, notes, voucher_id, paid_by_name) VALUES (?,?,?,?,?,?,?,?,?)',
      [p.bookingId, p.date, amount, p.mode, p.mode === 'CASH' ? null : p.bankCode, p.instrumentNo, p.notes, v?.id ?? null, p.user], c,
    );
    await log(c, p.user, 'Refund paid', `${b.reg_no} · ${b.cust} · Rs ${amount.toLocaleString('en-US')}${v ? ' · ' + v.refNo : ' · not posted yet'}`);
    return { id: insertId, voucherId: v?.id ?? null };
  });
}

// ───────────────────────── Transfer ─────────────────────────

export type NewOwner = { name: string; fatherName: string | null; cnic: string; phone1: string | null; address: string | null; kinName: string | null; kinRelation: string | null; kinCnic: string | null };

/**
 * Transfer a file to a new owner. The plot, schedule, payments and the file's account stay the same;
 * only the owner changes. Optionally the file's account name is changed to the new owner.
 * A transfer fee is received like any receipt, with the user's entry.
 */
/** The GL a new file account (GSL) goes under: the seller's GL, else the customer files GL (3100000), else the first GL. */
export async function fileGlId(sellerCode: number | null, c?: PoolConnection) {
  if (sellerCode) {
    const g = await one<{ GL_id: number }>('SELECT GL_id FROM fin_gsl WHERE GSL_code = ?', [sellerCode], c);
    if (g) return g.GL_id;
  }
  const g = await one<{ GL_id: number }>('SELECT GL_id FROM fin_gl ORDER BY rang_start = 3100000 DESC, rang_start LIMIT 1', [], c);
  return g?.GL_id ?? null;
}

/** Next free GSL code under a GL (inside the transaction). */
async function nextCodeIn(c: PoolConnection, glId: number) {
  const gl = await one<{ rang_start: number; rang_end: number }>('SELECT rang_start, rang_end FROM fin_gl WHERE GL_id = ?', [glId], c);
  if (!gl) return null;
  const max = await one<{ m: number | null }>('SELECT MAX(GSL_code) AS m FROM fin_gsl WHERE GSL_code BETWEEN ? AND ? FOR UPDATE', [gl.rang_start, gl.rang_end], c);
  const code = (max?.m ?? gl.rang_start) + 1;
  return code > gl.rang_end ? null : code;
}

/**
 * Transfer a file to a new owner. The seller's account (GSL) stays exactly as it is (their history);
 * the buyer gets a new account, the transfer fee is credited to it, and the file continues on it.
 * previewCode: the code shown on the form for the new account; entry lines using it are moved to the real code.
 */
export async function transferFile(p: { bookingId: number; to: NewOwner; fee: number; feePaidBy: 'SELLER' | 'BUYER'; mode: Mode; bankCode: number | null; instrumentNo: string | null; notes: string | null; previewCode: number | null; buyerCode?: number | null; user: string; entry: Entry }) {
  return tx(async (c) => {
    const b = await one<{ id: number; reg_no: string; status: string; customer_id: number; total_price: number; gsl_code: number | null; cust: string; plot_no: string; block: string }>(
      'SELECT b.*, cu.name AS cust, p.plot_no, bl.name AS block FROM bookings b JOIN customers cu ON cu.id = b.customer_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id WHERE b.id = ? FOR UPDATE', [p.bookingId], c,
    );
    if (!b) throw new Error('Booking not found');
    if (b.status !== 'APPROVED') throw new Error('Only approved files can be transferred');
    const digits = p.to.cnic.replace(/\D/g, '');
    if (digits.length !== 13) throw new Error('New owner CNIC must be 13 digits');
    const cnic = `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
    if (!p.to.name.trim()) throw new Error('New owner name is required');
    let buyer = await one<{ id: number; name: string }>('SELECT id, name FROM customers WHERE cnic = ?', [cnic], c);
    if (buyer?.id === b.customer_id) throw new Error(`CNIC ${cnic} is the seller's own CNIC. Enter the new owner's CNIC.`);
    if (!buyer) {
      const { insertId } = await exec(
        'INSERT INTO customers (name, father_name, cnic, phone1, address, kin_name, kin_relation, kin_cnic) VALUES (?,?,?,?,?,?,?,?)',
        [p.to.name.trim(), p.to.fatherName, cnic, p.to.phone1, p.to.address, p.to.kinName, p.to.kinRelation, p.to.kinCnic], c,
      );
      buyer = { id: insertId, name: p.to.name.trim() };
    }
    const paidRow = await one<{ s: number | null }>('SELECT SUM(paid_amount) AS s FROM installments WHERE booking_id = ?', [b.id], c);
    const paid = round2(Number(paidRow?.s || 0));
    const outstanding = round2(Number(b.total_price) - paid);
    // The buyer's account: an existing GSL the user linked, or a new one. The seller's account is left untouched.
    let newCode: number;
    if (p.buyerCode) {
      const g = await one<{ GSL_code: number }>('SELECT GSL_code FROM fin_gsl WHERE GSL_code = ?', [p.buyerCode], c);
      if (!g) throw new Error(`Buyer's account (GSL) ${p.buyerCode} does not exist in Charts of Accounts`);
      if (p.buyerCode === b.gsl_code) throw new Error(`Account (GSL) ${p.buyerCode} is the seller's account. Pick the buyer's own account, or let the app create a new one.`);
      const used = await one<{ reg_no: string }>("SELECT reg_no FROM bookings WHERE gsl_code = ? AND id <> ? AND status IN ('PENDING','APPROVED')", [p.buyerCode, b.id], c);
      if (used) throw new Error(`Account (GSL) ${p.buyerCode} is already the account of file ${used.reg_no}. Each file needs its own account.`);
      newCode = p.buyerCode;
    } else {
      const glId = await fileGlId(b.gsl_code, c);
      if (!glId) throw new Error('No GL found for customer accounts. Add one in Charts of Accounts.');
      const code = await nextCodeIn(c, glId);
      if (!code) throw new Error('The customer files GL is full. Add a GL in Charts of Accounts.');
      newCode = code;
      const newName = `${b.reg_no} · Plot ${b.plot_no} ${b.block} · ${buyer.name}`.slice(0, 100);
      await exec('INSERT INTO fin_gsl (GL_id, GSL_code, GSL_name, Description, gsl_user) VALUES (?,?,?,?,?)', [glId, newCode, newName, `File account (transferred from ${b.cust})`.slice(0, 200), p.user], c);
    }
    await exec('UPDATE bookings SET customer_id = ?, gsl_code = ? WHERE id = ?', [buyer.id, newCode, b.id], c);
    if (p.previewCode && !p.buyerCode) p.entry = { ...p.entry, lines: p.entry.lines.map((l) => (l.code === p.previewCode ? { ...l, code: newCode } : l)) };
    let feePaymentId: number | null = null;
    if (p.fee > 0) {
      const r = await receivePaymentTx(c, {
        bookingId: b.id, date: todayIso(), amount: p.fee, mode: p.mode, bankGslCode: p.bankCode, drawnBank: null, instrumentNo: p.instrumentNo,
        onAccount: `Transfer fee · ${b.cust} → ${buyer.name}`, isRegistrationFee: false, isTransferFee: true,
        receivedFrom: p.feePaidBy === 'SELLER' ? b.cust : buyer.name, installmentId: null, userName: p.user, entry: p.entry,
      });
      feePaymentId = r.paymentId;
    }
    const { insertId } = await exec(
      'INSERT INTO booking_transfers (booking_id, from_customer_id, to_customer_id, from_gsl_code, to_gsl_code, date, balance_moved, paid_till_date, fee, fee_paid_by, fee_payment_id, notes, done_by_name) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [b.id, b.customer_id, buyer.id, b.gsl_code, newCode, todayIso(), outstanding, paid, round2(p.fee), p.feePaidBy, feePaymentId, p.notes, p.user], c,
    );
    await log(c, p.user, 'File transferred', `${b.reg_no} · ${b.cust} → ${buyer.name} · fee Rs ${round2(p.fee).toLocaleString('en-US')} · new account ${newCode}`);
    return { transferId: insertId, feePaymentId, newCode };
  });
}

/** Link a record that has no voucher yet to an entry the user posts now ("Post entry" on payments, refunds, commission payments). */
export async function postRecordEntry(kind: 'payment' | 'refund' | 'commission_payment', id: number, entry: Entry, user: string) {
  const table = kind === 'payment' ? 'payments' : kind === 'refund' ? 'refunds' : 'commission_payments';
  return tx(async (c) => {
    const r = await one<{ voucher_id: number | null; date: string }>(`SELECT voucher_id, date FROM ${table} WHERE id = ? FOR UPDATE`, [id], c);
    if (!r) throw new Error('Record not found');
    if (r.voucher_id) throw new Error('This record already has a voucher');
    if (kind === 'payment' && (await one('SELECT id FROM payments WHERE id = ? AND (reverses_id IS NOT NULL OR id IN (SELECT reverses_id FROM payments WHERE reverses_id IS NOT NULL))', [id], c)))
      throw new Error('This receipt was reversed, so no voucher is made for it');
    const payee = kind === 'commission_payment'
      ? (await one<{ name: string }>('SELECT a.name FROM commission_payments p JOIN agents a ON a.id = p.agent_id WHERE p.id = ?', [id], c))?.name
      : (await one<{ name: string }>(`SELECT cu.name FROM ${table} t JOIN bookings b ON b.id = t.booking_id JOIN customers cu ON cu.id = b.customer_id WHERE t.id = ?`, [id], c))?.name;
    const v = await postEntry(c, { ...entry, post: true }, { date: r.date, payee: payee || '', user, source: 'PAYMENT' });
    await exec(`UPDATE ${table} SET voucher_id = ? WHERE id = ?`, [v!.id, id], c);
    return v!;
  });
}

/** Post the sale entry later (if not posted on approval). */
export async function postSaleEntry(bookingId: number, entry: Entry, user: string) {
  return tx(async (c) => {
    const b = await one<{ sale_voucher_id: number | null; status: string; cust: string }>('SELECT b.sale_voucher_id, b.status, cu.name AS cust FROM bookings b JOIN customers cu ON cu.id = b.customer_id WHERE b.id = ? FOR UPDATE', [bookingId], c);
    if (!b || b.status !== 'APPROVED') throw new Error('Only approved files');
    if (b.sale_voucher_id) throw new Error('Sale entry is already posted');
    const v = await postEntry(c, { ...entry, post: true }, { date: todayIso(), payee: b.cust, user, source: 'BOOKING' });
    await exec('UPDATE bookings SET sale_voucher_id = ? WHERE id = ?', [v!.id, bookingId], c);
    return v!;
  });
}

// ───────────────────────── Possession ─────────────────────────

export async function possessionInfo(bookingId: number) {
  const r = await one<{ due: number | null; paid: number | null }>('SELECT SUM(amount) AS due, SUM(paid_amount) AS paid FROM installments WHERE booking_id = ?', [bookingId]);
  const left = round2(Number(r?.due || 0) - Number(r?.paid || 0));
  return { left, eligible: left <= 0.009 };
}

export async function setPossession(p: { bookingId: number; stage: 'LETTER_ISSUED' | 'HANDED_OVER'; date: string; notes: string | null; user: string }) {
  return tx(async (c) => {
    const b = await one<{ status: string; reg_no: string; possession_stage: string }>('SELECT status, reg_no, possession_stage FROM bookings WHERE id = ? FOR UPDATE', [p.bookingId], c);
    if (!b || b.status !== 'APPROVED') throw new Error('Possession is only for approved files');
    const r = await one<{ due: number | null; paid: number | null }>('SELECT SUM(amount) AS due, SUM(paid_amount) AS paid FROM installments WHERE booking_id = ?', [p.bookingId], c);
    const left = round2(Number(r?.due || 0) - Number(r?.paid || 0));
    if (left > 0.009) throw new Error(`Not eligible yet: Rs ${left.toLocaleString('en-US')} is still due (including possession fee)`);
    if (p.stage === 'LETTER_ISSUED') {
      await exec("UPDATE bookings SET possession_stage = 'LETTER_ISSUED', possession_letter_date = ?, possession_notes = COALESCE(?, possession_notes) WHERE id = ?", [p.date, p.notes, p.bookingId], c);
    } else {
      if (b.possession_stage === 'NONE') throw new Error('Issue the possession letter first');
      await exec("UPDATE bookings SET possession_stage = 'HANDED_OVER', possession_handover_date = ?, possession_notes = COALESCE(?, possession_notes) WHERE id = ?", [p.date, p.notes, p.bookingId], c);
    }
    await log(c, p.user, p.stage === 'LETTER_ISSUED' ? 'Possession letter issued' : 'Possession handed over', b.reg_no);
  });
}

// ───────────────────────── Change the instalment plan (e.g. for a new owner after transfer) ─────────────────────────

/** What a new plan has to cover: everything not yet paid, except the down payment, which always stays as it is. */
export async function replanInfo(bookingId: number) {
  const rows = await q<{ id: number; seq: number; kind: string; description: string; due_date: string; amount: number; paid_amount: number }>(
    "SELECT id, seq, kind, description, DATE_FORMAT(due_date, '%Y-%m-%d') AS due_date, amount, paid_amount FROM installments WHERE booking_id = ? ORDER BY seq", [bookingId]);
  const keep = rows.filter((r) => r.kind === 'DOWN_PAYMENT' || Number(r.paid_amount) > 0.009);
  const open = rows.filter((r) => r.kind !== 'DOWN_PAYMENT');
  const toPlan = round2(open.reduce((a, r) => a + Number(r.amount) - Number(r.paid_amount), 0));
  const possession = round2(rows.filter((r) => r.kind === 'POSSESSION').reduce((a, r) => a + Number(r.amount) - Number(r.paid_amount), 0));
  const unpaidMonthly = open.filter((r) => r.kind === 'INSTALLMENT' && Number(r.amount) - Number(r.paid_amount) > 0.009).length;
  return { rows, keep, toPlan, possession, unpaidMonthly, instDone: keep.filter((r) => r.kind === 'INSTALLMENT').length, halfDone: keep.filter((r) => r.kind === 'HALF_YEARLY').length };
}

export async function replanBooking(p: { bookingId: number; startDate: string; advance: number; months: number; halfYearly: number; possessionFee: number; installmentOverride: number | null; reason: string | null; user: string;
  custom?: import('./plan').CustomRow[] | null }) {
  const { buildPlan, customPlan } = await import('./plan');
  return tx(async (c) => {
    const b = await one<{ status: string; reg_no: string }>('SELECT status, reg_no FROM bookings WHERE id = ? FOR UPDATE', [p.bookingId], c);
    if (!b || b.status !== 'APPROVED') throw new Error('Only approved files can get a new plan');
    const info = await replanInfo(p.bookingId);
    if (info.toPlan <= 0.009) throw new Error('Nothing is left to pay on this file, so there is nothing to plan');
    // custom: the payments typed in, which must cover exactly what is left
    const plan = p.custom
      ? customPlan(p.custom, info.toPlan)
      : buildPlan({ plotPrice: info.toPlan, featurePct: 0, discount: 0, developmentCharges: 0, startDate: p.startDate, months: p.months,
        downPayment: p.advance, halfYearly: p.halfYearly, possessionFee: p.possessionFee, installmentOverride: p.installmentOverride });
    if (plan.error) throw new Error(plan.error);
    // Part-paid rows are closed at what was paid; rows with nothing paid are replaced by the new plan
    for (const r of info.rows) {
      if (r.kind === 'DOWN_PAYMENT') continue;
      if (Number(r.paid_amount) > 0.009) {
        if (Number(r.amount) - Number(r.paid_amount) > 0.009) await exec('UPDATE installments SET amount = paid_amount WHERE id = ?', [r.id], c);
      } else {
        await exec('DELETE FROM installments WHERE id = ?', [r.id], c);
      }
    }
    let seq = info.rows.length ? Math.max(...info.keep.map((r) => r.seq), -1) + 1 : 0;
    let inst = info.instDone, half = info.halfDone;
    for (const r of plan.rows) {
      const kind = r.kind === 'DOWN_PAYMENT' ? 'INSTALLMENT' : r.kind; // the original down payment row stays the only DOWN_PAYMENT
      const typed = p.custom && !/^(Down Payment|Installment # \d+|Half-yearly # \d+|Possession Fee)$/.test(r.description); // keep descriptions typed in a custom plan
      const description = typed ? r.description
        : r.kind === 'DOWN_PAYMENT' ? 'Advance (new plan)' : r.kind === 'INSTALLMENT' ? `Installment # ${++inst}` : r.kind === 'HALF_YEARLY' ? `Half-yearly # ${++half}` : r.description;
      if (typed && r.kind === 'INSTALLMENT') ++inst;
      if (typed && r.kind === 'HALF_YEARLY') ++half;
      await exec('INSERT INTO installments (booking_id, seq, kind, description, due_date, amount, paid_amount) VALUES (?,?,?,?,?,?,0)', [p.bookingId, seq++, kind, description, r.dueDate, r.amount], c);
    }
    await log(c, p.user, 'Plan changed', `${b.reg_no} · Rs ${info.toPlan.toLocaleString('en-US')} ${p.custom ? `custom plan, ${plan.rows.length} payments` : `over ${p.months} months`} from ${p.custom ? plan.rows[0]?.dueDate : p.startDate}${p.reason ? ' · ' + p.reason : ''}`);
    return { rows: plan.rows.length, toPlan: info.toPlan };
  });
}

// ───────────── Reverse a wrong receipt ─────────────

/**
 * Cancel a receipt that was entered wrongly (wrong amount, account, mode or file).
 * - A minus receipt is added (linked to the original), taking back exactly what the original paid on each installment.
 * - Its voucher: still pending → moved to Deleted Logs; already authenticated → a reversal JV (lines swapped) is sent
 *   to Authenticate Vouchers. The correct payment is then received again as normal.
 */
export async function reversePayment(p: { paymentId: number; reason: string; user: string }) {
  return tx(async (c) => {
    const pay = await one<{ id: number; booking_id: number; receipt_no: number; amount: number; mode: string; bank_gsl_code: number | null; drawn_bank: string | null; instrument_no: string | null;
      is_registration_fee: number; is_transfer_fee: number; received_from: string | null; voucher_id: number | null; adj_gsl_code: number | null; adj_description: string | null; from_voucher: number; reverses_id: number | null }>(
      'SELECT * FROM payments WHERE id = ? FOR UPDATE', [p.paymentId], c);
    if (!pay) throw new Error('Receipt not found');
    const rno = String(pay.receipt_no).padStart(4, '0');
    if (pay.reverses_id) throw new Error(`Receipt ${rno} is itself a reversal`);
    if (Number(pay.amount) <= 0) throw new Error(`Receipt ${rno} is not money received`);
    if (pay.from_voucher) throw new Error(`Receipt ${rno} came from a voucher made in Accounts. Reopen or trash that voucher in Accounts instead; the file follows it.`);
    const done = await one<{ receipt_no: number }>('SELECT receipt_no FROM payments WHERE reverses_id = ?', [pay.id], c);
    if (done) throw new Error(`Receipt ${rno} was already reversed (receipt ${String(done.receipt_no).padStart(4, '0')})`);
    const b = await one<{ status: string; reg_no: string }>('SELECT status, reg_no FROM bookings WHERE id = ? FOR UPDATE', [pay.booking_id], c);
    if (!b || !['PENDING', 'APPROVED'].includes(b.status)) throw new Error('Receipts can only be reversed on pending or approved files');
    const reason = p.reason.trim().slice(0, 200);
    if (reason.length < 3) throw new Error('Write why this receipt is being reversed');

    // the voucher
    let vNote = 'it had no voucher';
    let revVoucher: number | null = null;
    if (pay.voucher_id) {
      const v = await one<{ RefNo: string; vchr_type: string; A_T: string | null; VoucherDate: string }>('SELECT RefNo, vchr_type, A_T, VoucherDate FROM fin_vch_mas WHERE mas_vch_id = ? FOR UPDATE', [pay.voucher_id], c);
      const lines = await q<{ GSL_code: number; GSL: string; Department: number | null; Description: string; Debit: number; Credit: number }>(
        'SELECT GSL_code, GSL, Department, Description, Debit, Credit FROM fin_vch_chld WHERE mas_vch_id = ? ORDER BY chld_vch_id', [pay.voucher_id], c);
      if (!v || v.A_T === 'Trashed') vNote = `its voucher ${v?.RefNo ?? ''} was already in Deleted Logs`.trim();
      else if (v.A_T === 'Yes') {
        const r = await createVoucher(c, { type: 'JV', date: todayIso(), payee: pay.received_from, user: p.user, source: 'REVERSAL' });
        for (const l of lines) {
          const amt = Number(l.Debit) || Number(l.Credit);
          if (!(amt > 0)) continue;
          await exec('INSERT INTO fin_vch_chld (mas_vch_id, GSL_code, RefNo, Department, GSL, Description, Debit, Credit, payee, pair_id, user) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [
            r.id, l.GSL_code, r.refNo, l.Department, l.GSL, `Reversal of ${v.RefNo} (receipt ${rno}): ${reason}`.slice(0, 250),
            Number(l.Credit) || 0, Number(l.Debit) || 0, pay.received_from, 1, p.user], c);
        }
        await exec("UPDATE fin_vch_mas SET A_T = 'Forward', complete_submition = NOW() WHERE mas_vch_id = ?", [r.id], c);
        revVoucher = r.id;
        vNote = `reversal voucher ${r.refNo} sent to Authenticate Vouchers`;
      } else {
        await exec("UPDATE fin_vch_mas SET A_T = 'Trashed', Authenticate = ?, complete_submition = NOW() WHERE mas_vch_id = ?", [p.user, pay.voucher_id], c);
        await exec('INSERT INTO fin_vch_deleted_log (mas_vch_id, RefNo, vchr_type, action, details, by_user) VALUES (?,?,?,?,?,?)', [
          pay.voucher_id, v.RefNo, v.vchr_type, 'Trashed (receipt reversed)',
          `Receipt ${rno} reversed: ${reason}\n` + lines.map((l) => `${l.GSL_code} ${l.GSL} | ${l.Description} | Dr ${l.Debit} Cr ${l.Credit}`).join('\n'), p.user], c);
        vNote = `its voucher ${v.RefNo} was not authenticated yet, so it was moved to Deleted Logs`;
      }
    }

    // the minus receipt, taking back exactly what the original paid
    const receiptNo = await nextCounter('receipt', c);
    const { insertId } = await exec(
      `INSERT INTO payments (receipt_no, booking_id, date, amount, mode, bank_gsl_code, drawn_bank, instrument_no, on_account, is_registration_fee, is_transfer_fee,
         received_from, received_by_name, voucher_id, adj_gsl_code, adj_description, from_voucher, reverses_id, reverse_reason)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?)`,
      [receiptNo, pay.booking_id, todayIso(), -Number(pay.amount), pay.mode, pay.bank_gsl_code, pay.drawn_bank, pay.instrument_no,
        `Reversal of receipt ${rno}: ${reason}`.slice(0, 200), pay.is_registration_fee, pay.is_transfer_fee, pay.received_from, p.user, revVoucher,
        pay.adj_gsl_code, pay.adj_description, pay.id, reason], c);
    const allocs = await q<{ installment_id: number; amount: number }>('SELECT installment_id, amount FROM payment_allocations WHERE payment_id = ?', [pay.id], c);
    for (const a of allocs) {
      await exec('UPDATE installments SET paid_amount = GREATEST(0, paid_amount - ?) WHERE id = ?', [a.amount, a.installment_id], c);
      await exec('INSERT INTO payment_allocations (payment_id, installment_id, amount) VALUES (?,?,?)', [insertId, a.installment_id, -Number(a.amount)], c);
    }
    // Receipts saved before this version did not record their instalments: take the rest back from the newest paid
    // instalments first (receipts pay the oldest first, so this mirrors them). Fees never paid instalments.
    let rest = round2(Number(pay.amount) - allocs.reduce((t, a) => t + Number(a.amount), 0));
    if (rest > 0.009 && !pay.is_registration_fee && !pay.is_transfer_fee) {
      const insts = await q<{ id: number; paid_amount: number }>('SELECT id, paid_amount FROM installments WHERE booking_id = ? ORDER BY seq DESC FOR UPDATE', [pay.booking_id], c);
      for (const i of insts) {
        if (rest <= 0.009) break;
        const take = round2(Math.min(rest, Number(i.paid_amount)));
        if (take <= 0.009) continue;
        await exec('UPDATE installments SET paid_amount = paid_amount - ? WHERE id = ?', [take, i.id], c);
        await exec('INSERT INTO payment_allocations (payment_id, installment_id, amount) VALUES (?,?,?)', [insertId, i.id, -take], c);
        rest = round2(rest - take);
      }
    }
    await log(c, p.user, 'Receipt reversed', `${b.reg_no} · receipt ${rno} · Rs ${Number(pay.amount).toLocaleString('en-US')} · ${reason}`);
    return { receiptNo, original: rno, amount: Number(pay.amount), vNote };
  });
}
