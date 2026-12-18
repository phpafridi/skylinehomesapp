import 'server-only';
import type { PoolConnection } from 'mysql2/promise';
import { exec, nextCounter, one, q, tx } from './db';
import { RANGE, gsl } from './accounts';
import { PAYMENT_MODES, monthYear, round2, todayIso } from './format';
import type { PlanRow } from './plan';
import { maybeEarnCommission } from './files';
import { postEntry } from './entries';
import type { Entry } from './suggest';

export type BookingRow = {
  id: number; reg_no: string; project_id: number; plot_id: number; customer_id: number; status: string;
  plot_price: number; feature_charge: number; discount: number; development_charges: number; total_price: number; registration_fee: number;
  duration_months: number; start_date: string; down_payment: number; installment_amount: number; half_yearly_amount: number; possession_fee: number;
  notes: string | null; created_by_name: string | null; approved_by_name: string | null; approved_at: string | null; decision_note: string | null; created_at: string;
};

export type InstRow = { id: number; booking_id: number; seq: number; kind: string; description: string; due_date: string; amount: number; paid_amount: number };

export function instStatus(i: Pick<InstRow, 'amount' | 'paid_amount' | 'due_date'>, today = todayIso()): 'Paid' | 'Partial' | 'Overdue' | 'Due' | 'Upcoming' {
  const left = round2(Number(i.amount) - Number(i.paid_amount));
  if (left <= 0.009) return 'Paid';
  if (i.due_date < today) return 'Overdue';
  const week = new Date(today + 'T00:00:00Z');
  week.setUTCDate(week.getUTCDate() + 7);
  if (i.due_date <= week.toISOString().slice(0, 10)) return Number(i.paid_amount) > 0 ? 'Partial' : 'Due';
  return Number(i.paid_amount) > 0 ? 'Partial' : 'Upcoming';
}

export async function insertPlan(conn: PoolConnection, bookingId: number, rows: PlanRow[]) {
  for (const r of rows) {
    await exec('INSERT INTO installments (booking_id, seq, kind, description, due_date, amount) VALUES (?,?,?,?,?,?)', [bookingId, r.seq, r.kind, r.description, r.dueDate, r.amount], conn);
  }
}

/** Approve: plot → SOLD. An optional sale entry (chosen by the user) goes to Authenticate Vouchers. */
export async function approveBooking(bookingId: number, userName: string, note: string | null, entry: Entry) {
  return tx(async (c) => {
    const b = await one<BookingRow & { plot_no: string; block: string; cust_name: string }>(
      `SELECT b.*, p.plot_no, bl.name AS block, cu.name AS cust_name FROM bookings b JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id
         JOIN customers cu ON cu.id = b.customer_id WHERE b.id = ? FOR UPDATE`,
      [bookingId],
      c,
    );
    if (!b) throw new Error('Booking not found');
    if (b.status !== 'PENDING') throw new Error('This booking is already ' + b.status.toLowerCase());
    const v = await postEntry(c, entry, { date: todayIso(), payee: b.cust_name, user: userName, source: 'BOOKING' });
    await exec("UPDATE bookings SET status = 'APPROVED', approved_by_name = ?, approved_at = NOW(), decision_note = ?, sale_voucher_id = ? WHERE id = ?", [userName, note, v?.id ?? null, bookingId], c);
    await exec("UPDATE plots SET status = 'SOLD' WHERE id = ?", [b.plot_id], c);
    await maybeEarnCommission(c, bookingId, userName, todayIso());
    await exec('INSERT INTO activity_log (user_name, action, message) VALUES (?,?,?)', [userName, 'Booking approved', `${b.reg_no} · Plot ${b.plot_no} ${b.block} · ${b.cust_name}${v ? ' · ' + v.refNo : ''}`], c);
    return { regNo: b.reg_no, voucher: v?.refNo ?? null };
  });
}

export async function rejectBooking(bookingId: number, userName: string, note: string | null, status: 'REJECTED' | 'CANCELLED') {
  return tx(async (c) => {
    const b = await one<{ status: string; plot_id: number; reg_no: string }>('SELECT status, plot_id, reg_no FROM bookings WHERE id = ? FOR UPDATE', [bookingId], c);
    if (!b) throw new Error('Booking not found');
    if (status === 'REJECTED' && b.status !== 'PENDING') throw new Error('Only pending bookings can be rejected');
    if (status === 'CANCELLED') {
      const paid = await one<{ s: number }>('SELECT COALESCE(SUM(amount),0) AS s FROM payments WHERE booking_id = ? AND is_registration_fee = 0', [bookingId], c);
      if (Number(paid?.s) > 0) throw new Error('This booking has payments. Refund / adjust them in Accounts with a JV first, then cancel.');
      if (b.status === 'APPROVED') throw new Error('Approved bookings with a sale entry must be reversed in Accounts by a JV. Ask your accountant.');
    }
    await exec('UPDATE bookings SET status = ?, approved_by_name = ?, approved_at = NOW(), decision_note = ? WHERE id = ?', [status, userName, note, bookingId], c);
    await exec("UPDATE plots SET status = 'AVAILABLE' WHERE id = ?", [b.plot_id], c);
    await exec('INSERT INTO activity_log (user_name, action, message) VALUES (?,?,?)', [userName, status === 'REJECTED' ? 'Booking rejected' : 'Booking cancelled', b.reg_no], c);
  });
}

export type PaymentInput = {
  bookingId: number;
  date: string;
  amount: number;
  mode: keyof typeof PAYMENT_MODES;
  bankGslCode: number | null;
  drawnBank: string | null;
  instrumentNo: string | null;
  onAccount: string | null;
  isRegistrationFee: boolean;
  isTransferFee?: boolean;
  receivedFrom?: string | null; // who paid, when not the file owner (e.g. seller paying a transfer fee)
  installmentId: number | null; // pay this one first; the rest goes oldest-first
  adjGslCode?: number | null; // ADJUSTMENT: account the asset goes into (e.g. Vehicles)
  adjDescription?: string | null; // ADJUSTMENT: what was received
  userName: string;
  entry: Entry;
};

/** Receive money (cash, bank or adjustment): receipt number, installments marked paid (oldest first), and the user's accounting entry. */
export async function receivePayment(p: PaymentInput) {
  return tx((c) => receivePaymentTx(c, p));
}

export async function receivePaymentTx(c: PoolConnection, p: PaymentInput) {
  {
    const b = await one<BookingRow & { cust_name: string; plot_no: string; block: string }>(
      `SELECT b.*, cu.name AS cust_name, p.plot_no, bl.name AS block FROM bookings b JOIN customers cu ON cu.id = b.customer_id
         JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id WHERE b.id = ? FOR UPDATE`,
      [p.bookingId],
      c,
    );
    if (!b) throw new Error('Booking not found');
    if (['REJECTED', 'CANCELLED'].includes(b.status) && !p.isTransferFee) throw new Error('This booking is ' + b.status.toLowerCase());
    const amount = round2(p.amount);
    if (!(amount > 0)) throw new Error('Amount must be more than zero');

    let onAccount = p.onAccount?.trim() || '';
    const alloc: { id: number; amt: number; desc: string }[] = [];
    const isFee = p.isRegistrationFee || !!p.isTransferFee;
    if (!isFee) {
      if (b.status !== 'APPROVED') throw new Error('Installments can be received after the booking is approved. Registration fee can be received now.');
      const insts = await q<InstRow>('SELECT * FROM installments WHERE booking_id = ? ORDER BY seq FOR UPDATE', [p.bookingId], c);
      const open = insts.filter((i) => Number(i.amount) - Number(i.paid_amount) > 0.009);
      const balance = round2(open.reduce((t, i) => t + Number(i.amount) - Number(i.paid_amount), 0));
      if (amount > balance + 0.009) throw new Error(`Amount is more than the balance due (${balance.toLocaleString('en-US')})`);
      const ordered = p.installmentId ? [...open.filter((i) => i.id === p.installmentId), ...open.filter((i) => i.id !== p.installmentId)] : open;
      let left = amount;
      for (const i of ordered) {
        if (left <= 0.009) break;
        const take = round2(Math.min(left, Number(i.amount) - Number(i.paid_amount)));
        alloc.push({ id: i.id, amt: take, desc: i.description });
        left = round2(left - take);
      }
      for (const a of alloc) await exec('UPDATE installments SET paid_amount = paid_amount + ? WHERE id = ?', [a.amt, a.id], c);
      if (!onAccount) {
        const first = ordered[0];
        onAccount = first?.kind === 'INSTALLMENT' ? `Installment for the month of ${monthYear(first.due_date)}` : alloc.map((a) => a.desc).join(', ');
      }
    } else if (!onAccount) onAccount = p.isTransferFee ? 'Transfer fee' : 'Registration fee';

    if (p.mode === 'ADJUSTMENT' && !p.adjDescription?.trim()) throw new Error('Describe what was received (e.g. Toyota Corolla LEA-1234, valued Rs …)');
    if (p.mode !== 'CASH' && p.mode !== 'ADJUSTMENT' && p.bankGslCode) {
      const bank = await gsl(p.bankGslCode, c);
      if (!bank || bank.GSL_code < RANGE.bank[0] || bank.GSL_code > RANGE.bank[1]) throw new Error('Bank account not valid');
    }
    const receiptNo = await nextCounter('receipt', c);
    const payer = p.receivedFrom?.trim() || b.cust_name;
    const v = await postEntry(c, p.entry, { date: p.date, payee: payer, bookNo: 'R-' + String(receiptNo).padStart(4, '0'), user: p.userName, source: 'PAYMENT' });
    const { insertId } = await exec(
      `INSERT INTO payments (receipt_no, booking_id, date, amount, mode, bank_gsl_code, drawn_bank, instrument_no, on_account, is_registration_fee, is_transfer_fee, received_from, received_by_name, voucher_id, adj_gsl_code, adj_description)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [receiptNo, p.bookingId, p.date, amount, p.mode, p.mode === 'CASH' || p.mode === 'ADJUSTMENT' ? null : p.bankGslCode, p.drawnBank, p.instrumentNo, onAccount,
        p.isRegistrationFee ? 1 : 0, p.isTransferFee ? 1 : 0, p.receivedFrom?.trim() || null, p.userName, v?.id ?? null, p.mode === 'ADJUSTMENT' ? p.adjGslCode ?? null : null, p.mode === 'ADJUSTMENT' ? p.adjDescription?.trim() ?? null : null],
      c,
    );
    // remember which instalments this receipt paid (needed to reverse it exactly)
    for (const x of alloc) await exec('INSERT INTO payment_allocations (payment_id, installment_id, amount) VALUES (?,?,?)', [insertId, x.id, x.amt], c);
    await exec('INSERT INTO activity_log (user_name, action, message) VALUES (?,?,?)', [
      p.userName, 'Payment received', `Receipt ${String(receiptNo).padStart(4, '0')} · Rs ${amount.toLocaleString('en-US')} ${PAYMENT_MODES[p.mode]} · ${payer} (${b.reg_no})${v ? ' · ' + v.refNo : ' · not posted yet'}`,
    ], c);
    if (!isFee) await maybeEarnCommission(c, p.bookingId, p.userName, p.date);
    return { paymentId: insertId, receiptNo, voucher: v?.refNo ?? null };
  }
}
