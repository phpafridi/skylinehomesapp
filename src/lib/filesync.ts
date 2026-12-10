import 'server-only';
import type { PoolConnection } from 'mysql2/promise';
import { exec, nextCounter, one, q, tx } from './db';
import { RANGE } from './accounts';
import { round2 } from './format';
import { maybeEarnCommission } from './files';

/**
 * Vouchers made directly in Accounts (Source = MANUAL) that touch a file's account
 * are reflected in that file's payment schedule once they are authenticated:
 *   credit to the file  → a receipt, installments marked paid (oldest first)
 *   debit to the file   → money taken back, installments un-paid (newest first)
 * If the voucher is reopened, cancelled or changed, its effect is undone and redone.
 */

type VNet = { voucher_id: number; RefNo: string; vchr_type: string; VoucherDate: string; net: number; other_code: number | null; descr: string | null };

const modeFor = (type: string, other: number | null) => {
  if (type === 'CRV' || type === 'CPV') return 'CASH';
  if ((type === 'BRV' || type === 'BPV') && other && other >= RANGE.bank[0] && other <= RANGE.bank[1]) return 'BANK_TRANSFER';
  return 'ADJUSTMENT';
};

async function undo(c: PoolConnection, paymentId: number) {
  const allocs = await q<{ installment_id: number; amount: number }>('SELECT installment_id, amount FROM payment_allocations WHERE payment_id = ?', [paymentId], c);
  for (const a of allocs) await exec('UPDATE installments SET paid_amount = GREATEST(0, paid_amount - ?) WHERE id = ?', [a.amount, a.installment_id], c);
  await exec('DELETE FROM payment_allocations WHERE payment_id = ?', [paymentId], c);
  await exec('DELETE FROM payments WHERE id = ?', [paymentId], c);
}

/** Spread an amount over installments: positive pays oldest first, negative takes back newest first. */
async function allocate(c: PoolConnection, bookingId: number, paymentId: number, amount: number) {
  const insts = await q<{ id: number; amount: number; paid_amount: number }>('SELECT id, amount, paid_amount FROM installments WHERE booking_id = ? ORDER BY seq FOR UPDATE', [bookingId], c);
  let left = Math.abs(amount);
  const list = amount > 0 ? insts : [...insts].reverse();
  for (const i of list) {
    if (left <= 0.009) break;
    const room = amount > 0 ? Number(i.amount) - Number(i.paid_amount) : Number(i.paid_amount);
    if (room <= 0.009) continue;
    const take = round2(Math.min(left, room));
    const signed = amount > 0 ? take : -take;
    await exec('UPDATE installments SET paid_amount = paid_amount + ? WHERE id = ?', [signed, i.id], c);
    await exec('INSERT INTO payment_allocations (payment_id, installment_id, amount) VALUES (?,?,?)', [paymentId, i.id, signed], c);
    left = round2(left - take);
  }
}

export async function syncBookingFromLedger(bookingId: number, user = 'system') {
  return tx(async (c) => {
    const b = await one<{ id: number; status: string; gsl_code: number | null }>('SELECT id, status, gsl_code FROM bookings WHERE id = ? FOR UPDATE', [bookingId], c);
    if (!b) return { changed: 0 };
    const existing = await q<{ id: number; voucher_id: number; amount: number; alloc: number }>(
      'SELECT p.id, p.voucher_id, p.amount, COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.payment_id = p.id), 0) AS alloc FROM payments p WHERE p.booking_id = ? AND p.from_voucher = 1',
      [bookingId], c);
    // authenticated manual vouchers on this file's account, net per voucher (credit − debit)
    const wanted: VNet[] = b.gsl_code && ['APPROVED', 'PENDING'].includes(b.status)
      ? await q<VNet>(
          `SELECT m.mas_vch_id AS voucher_id, m.RefNo, m.vchr_type, m.VoucherDate,
                  ROUND(SUM(CASE WHEN c.GSL_code = ? THEN c.Credit - c.Debit ELSE 0 END), 2) AS net,
                  MAX(CASE WHEN c.GSL_code <> ? THEN c.GSL_code END) AS other_code,
                  MAX(CASE WHEN c.GSL_code = ? THEN c.Description END) AS descr
             FROM fin_vch_mas m JOIN fin_vch_chld c ON c.mas_vch_id = m.mas_vch_id
            WHERE m.A_T = 'Yes' AND m.Source = 'MANUAL'
              AND m.mas_vch_id IN (SELECT mas_vch_id FROM fin_vch_chld WHERE GSL_code = ?)
            GROUP BY m.mas_vch_id HAVING ABS(net) > 0.009`,
          [b.gsl_code, b.gsl_code, b.gsl_code, b.gsl_code], c)
      : [];
    let changed = 0;
    // undo anything no longer authenticated, or whose amount changed
    for (const e of existing) {
      const w = wanted.find((x) => x.voucher_id === e.voucher_id);
      if (!w || Math.abs(Number(w.net) - Number(e.amount)) > 0.009) { await undo(c, e.id); changed++; }
    }
    const kept = await q<{ id: number; voucher_id: number; amount: number; alloc: number }>(
      'SELECT p.id, p.voucher_id, p.amount, COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.payment_id = p.id), 0) AS alloc FROM payments p WHERE p.booking_id = ? AND p.from_voucher = 1',
      [bookingId], c);
    for (const w of wanted) {
      if (kept.some((k) => k.voucher_id === w.voucher_id)) continue;
      const net = Number(w.net);
      const mode = modeFor(w.vchr_type, w.other_code);
      const receiptNo = await nextCounter('receipt', c);
      const desc = (w.descr || '').slice(0, 180);
      const { insertId } = await exec(
        `INSERT INTO payments (receipt_no, booking_id, date, amount, mode, bank_gsl_code, on_account, is_registration_fee, received_by_name, voucher_id, adj_gsl_code, adj_description, from_voucher)
         VALUES (?,?,?,?,?,?,?,0,?,?,?,?,1)`,
        [receiptNo, bookingId, String(w.VoucherDate).slice(0, 10), net, mode, mode === 'BANK_TRANSFER' ? w.other_code : null,
          (net > 0 ? 'Received by voucher ' : 'Paid back by voucher ') + w.RefNo + (desc ? ' · ' + desc : ''), user, w.voucher_id,
          mode === 'ADJUSTMENT' ? w.other_code : null, mode === 'ADJUSTMENT' ? desc || `Voucher ${w.RefNo}` : null],
        c);
      kept.push({ id: insertId, voucher_id: w.voucher_id, amount: net, alloc: 0 });
      await exec('INSERT INTO activity_log (user_name, action, message) VALUES (?,?,?)', [user, 'Voucher applied to file', `${w.RefNo} · Rs ${net.toLocaleString('en-US')} on booking #${bookingId}`], c);
      changed++;
    }
    // installments: apply what is not yet spread (also after a pending booking is approved)
    if (b.status === 'APPROVED') {
      for (const k of kept) {
        const rest = round2(Number(k.amount) - Number(k.alloc));
        if (Math.abs(rest) > 0.009) { await allocate(c, bookingId, k.id, rest); changed++; }
      }
      if (changed) await maybeEarnCommission(c, bookingId, user, new Date().toISOString().slice(0, 10));
    }
    return { changed };
  });
}

/**
 * Commission paid by a voucher made in Accounts (e.g. CPV: Dr agent account / Cr cash) counts as paid on the agent.
 * Credits to the agent account made in Accounts are not commission records (those come from bookings).
 */
export async function syncAgentFromLedger(agentId: number, user = 'system') {
  return tx(async (c) => {
    const ag = await one<{ id: number; gsl_code: number | null }>('SELECT id, gsl_code FROM agents WHERE id = ? FOR UPDATE', [agentId], c);
    if (!ag) return { changed: 0 };
    const existing = await q<{ id: number; voucher_id: number; amount: number }>('SELECT id, voucher_id, amount FROM commission_payments WHERE agent_id = ? AND from_voucher = 1', [agentId], c);
    const wanted = ag.gsl_code
      ? await q<{ voucher_id: number; RefNo: string; vchr_type: string; VoucherDate: string; net: number; other_code: number | null; descr: string | null }>(
          `SELECT m.mas_vch_id AS voucher_id, m.RefNo, m.vchr_type, m.VoucherDate,
                  ROUND(SUM(CASE WHEN c.GSL_code = ? THEN c.Debit - c.Credit ELSE 0 END), 2) AS net,
                  MAX(CASE WHEN c.GSL_code <> ? THEN c.GSL_code END) AS other_code,
                  MAX(CASE WHEN c.GSL_code = ? THEN c.Description END) AS descr
             FROM fin_vch_mas m JOIN fin_vch_chld c ON c.mas_vch_id = m.mas_vch_id
            WHERE m.A_T = 'Yes' AND m.Source = 'MANUAL'
              AND m.mas_vch_id IN (SELECT mas_vch_id FROM fin_vch_chld WHERE GSL_code = ?)
            GROUP BY m.mas_vch_id HAVING net > 0.009`,
          [ag.gsl_code, ag.gsl_code, ag.gsl_code, ag.gsl_code], c)
      : [];
    let changed = 0;
    for (const e of existing) {
      const w = wanted.find((x) => x.voucher_id === e.voucher_id);
      if (!w || Math.abs(Number(w.net) - Number(e.amount)) > 0.009) { await exec('DELETE FROM commission_payments WHERE id = ?', [e.id], c); changed++; }
    }
    const kept = await q<{ voucher_id: number }>('SELECT voucher_id FROM commission_payments WHERE agent_id = ? AND from_voucher = 1', [agentId], c);
    for (const w of wanted) {
      if (kept.some((k) => k.voucher_id === w.voucher_id)) continue;
      const mode = modeFor(w.vchr_type, w.other_code);
      await exec(
        'INSERT INTO commission_payments (agent_id, date, amount, mode, bank_gsl_code, notes, voucher_id, paid_by_name, from_voucher) VALUES (?,?,?,?,?,?,?,?,1)',
        [agentId, String(w.VoucherDate).slice(0, 10), Number(w.net), mode, mode === 'BANK_TRANSFER' ? w.other_code : null,
          `Paid by voucher ${w.RefNo}${w.descr ? ' · ' + w.descr.slice(0, 180) : ''}`, w.voucher_id, user], c);
      changed++;
    }
    return { changed };
  });
}

/** Re-check every file whose account appears on this voucher (after authenticate / reopen / cancel). */
export async function syncFilesForVoucher(voucherId: number, user = 'system') {
  const rows = await q<{ id: number }>(
    'SELECT DISTINCT b.id FROM bookings b JOIN fin_vch_chld c ON c.GSL_code = b.gsl_code WHERE c.mas_vch_id = ?', [voucherId]);
  for (const r of rows) await syncBookingFromLedger(r.id, user);
  const agents = await q<{ id: number }>('SELECT DISTINCT a.id FROM agents a JOIN fin_vch_chld c ON c.GSL_code = a.gsl_code WHERE c.mas_vch_id = ?', [voucherId]);
  for (const a of agents) await syncAgentFromLedger(a.id, user);
  return rows.length;
}
