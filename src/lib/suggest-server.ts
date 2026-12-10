import 'server-only';
import { one, q } from './db';
import { RANGE, SYS } from './accounts';
import { cancelPreview } from './files';
import { cancelEntry, commissionEntry, paymentEntry, receiptEntry, saleEntry, type ELine } from './suggest';
import type { GslOpt } from '@/components/GslSearch';

/** Cash in Hand code to suggest (2001001, or the first cash account), or null when none exists. */
export async function cashCode(): Promise<number | null> {
  const r = await one<{ c: number }>('SELECT GSL_code AS c FROM fin_gsl WHERE GSL_code BETWEEN ? AND ? ORDER BY GSL_code = ? DESC, GSL_code LIMIT 1', [RANGE.cash[0], RANGE.cash[1], SYS.cash]);
  return r?.c ?? null;
}

export async function accountOptions(): Promise<GslOpt[]> {
  return q<GslOpt>('SELECT s.GSL_code AS code, s.GSL_name AS name, g.GL_name AS gl FROM fin_gsl s JOIN fin_gl g ON g.GL_id = s.GL_id ORDER BY s.GSL_code');
}

export async function fileInfo(bookingId: number) {
  return one<{ gsl_code: number | null; reg_no: string; plot_no: string; block: string; type: string; cust: string; plot_price: number; feature_charge: number; discount: number; total_price: number }>(
    `SELECT b.gsl_code, b.reg_no, p.plot_no, bl.name AS block, p.type, cu.name AS cust, b.plot_price, b.feature_charge, b.discount, b.total_price
       FROM bookings b JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id JOIN customers cu ON cu.id = b.customer_id WHERE b.id = ?`,
    [bookingId],
  );
}

export async function suggestReceipt(bookingId: number, p: { amount: number; mode: string; bank: number | null; adj: number | null; label: string }): Promise<ELine[]> {
  const f = await fileInfo(bookingId);
  return receiptEntry({ amount: p.amount, mode: p.mode, cash: await cashCode(), bank: p.bank, adj: p.adj, file: f?.gsl_code ?? null, label: p.label });
}

export async function suggestRefund(bookingId: number, p: { amount: number; mode: string; bank: number | null; label: string }): Promise<ELine[]> {
  const f = await fileInfo(bookingId);
  return paymentEntry({ amount: p.amount, mode: p.mode, cash: await cashCode(), bank: p.bank, to: f?.gsl_code ?? null, label: p.label });
}

export async function suggestCommissionPay(agentId: number, p: { amount: number; mode: string; bank: number | null; label: string }): Promise<ELine[]> {
  const a = await one<{ gsl_code: number | null }>('SELECT gsl_code FROM agents WHERE id = ?', [agentId]);
  return paymentEntry({ amount: p.amount, mode: p.mode, cash: await cashCode(), bank: p.bank, to: a?.gsl_code ?? null, label: p.label });
}

export async function suggestSale(bookingId: number): Promise<ELine[]> {
  const f = await fileInfo(bookingId);
  if (!f) return [];
  return saleEntry({ file: f.gsl_code, commercial: f.type === 'COMMERCIAL', amount: Number(f.total_price), label: `Plot ${f.plot_no} ${f.block} sold · ${f.reg_no} · ${f.cust}` });
}

export async function suggestCommission(bookingId: number): Promise<ELine[]> {
  const rows = await q<{ amount: number; pct: number; type: string; gsl_code: number | null; name: string; reg_no: string }>(
    'SELECT c.amount, c.pct, a.type, a.gsl_code, a.name, b.reg_no FROM commissions c JOIN agents a ON a.id = c.agent_id JOIN bookings b ON b.id = c.booking_id WHERE c.booking_id = ? AND c.reversed = 0 AND c.voucher_id IS NULL',
    [bookingId],
  );
  return commissionEntry(rows.map((r) => ({ company: r.type === 'COMPANY', agent: r.gsl_code, amount: Number(r.amount), label: `Commission ${Number(r.pct)}% on ${r.reg_no} · ${r.name}` })));
}

export async function suggestCancel(bookingId: number, deduction: number, reverseCommission: boolean): Promise<ELine[]> {
  const pv = await cancelPreview(bookingId);
  if (!pv) return [];
  return cancelEntry({
    file: pv.gsl_code, deduction, regFees: pv.regFees, transferFees: pv.transferFees, label: `${pv.reg_no} cancelled`,
    saleReverse: pv.saleAmount > 0 ? { commercial: pv.plot_type === 'COMMERCIAL', amount: pv.saleAmount } : null,
    commission: reverseCommission ? pv.comms.filter((c) => !c.reversed && c.voucher_id).map((c) => ({ company: c.type === 'COMPANY', agent: c.gsl_code, amount: Number(c.amount) })) : [],
  });
}

/** Data for posting a cancellation entry after the file was cancelled. */
export async function cancelPreviewForLater(bookingId: number) {
  const pv = await cancelPreview(bookingId);
  if (!pv) return null;
  const b = await one<{ cancel_deduction: number }>('SELECT cancel_deduction FROM bookings WHERE id = ?', [bookingId]);
  return {
    ...pv,
    cancel_deduction: Number(b?.cancel_deduction || 0),
    reversedComms: pv.comms.filter((c) => c.reversed && c.voucher_id).map((c) => ({ company: c.type === 'COMPANY', agent: c.gsl_code, amount: Number(c.amount) })),
  };
}
