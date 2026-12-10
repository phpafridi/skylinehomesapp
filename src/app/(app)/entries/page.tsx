import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { money, fdate, PAYMENT_MODES } from '@/lib/format';
import { cancelEntry, receiptLabel, type ELine } from '@/lib/suggest';
import { accountOptions, cancelPreviewForLater, suggestCommission, suggestCommissionPay, suggestReceipt, suggestRefund, suggestSale } from '@/lib/suggest-server';
import { Msg, PageHeader } from '@/components/ui';
import EntryBox from '@/components/EntryBox';
import { postLaterAction } from './actions';

/** Post the accounting entry for a record that was saved without one. */
export default async function PostLater({ searchParams }: { searchParams: Promise<{ kind?: string; id?: string; back?: string; err?: string }> }) {
  await requireUser('acc.vouchers');
  const sp = await searchParams;
  const kind = sp.kind || '';
  const id = Number(sp.id || 0);
  const back = sp.back || '/dashboard';
  let title = '';
  let detail = '';
  let suggestion: ELine[] = [];
  if (kind === 'payment') {
    const p = await one<{ booking_id: number; amount: number; mode: string; bank_gsl_code: number | null; adj_gsl_code: number | null; adj_description: string | null; is_registration_fee: number; is_transfer_fee: number; receipt_no: number; date: string; on_account: string; reg_no: string }>(
      'SELECT p.*, b.reg_no FROM payments p JOIN bookings b ON b.id = p.booking_id WHERE p.id = ?', [id]);
    if (p) {
      title = `Receipt ${String(p.receipt_no).padStart(4, '0')}`;
      detail = `${p.reg_no} · ${fdate(p.date)} · ${money(p.amount)} · ${PAYMENT_MODES[p.mode]} · ${p.on_account}`;
      suggestion = await suggestReceipt(p.booking_id, { amount: Number(p.amount), mode: p.mode, bank: p.bank_gsl_code, adj: p.adj_gsl_code, label: receiptLabel(p.reg_no, p.is_registration_fee ? 'registration' : p.is_transfer_fee ? 'transfer' : 'installment', p.mode, p.adj_description) });
    }
  } else if (kind === 'refund') {
    const r = await one<{ booking_id: number; amount: number; mode: string; bank_gsl_code: number | null; date: string; reg_no: string }>('SELECT r.*, b.reg_no FROM refunds r JOIN bookings b ON b.id = r.booking_id WHERE r.id = ?', [id]);
    if (r) { title = 'Refund'; detail = `${r.reg_no} · ${fdate(r.date)} · ${money(r.amount)} · ${PAYMENT_MODES[r.mode]}`; suggestion = await suggestRefund(r.booking_id, { amount: Number(r.amount), mode: r.mode, bank: r.bank_gsl_code, label: `Refund · ${r.reg_no} cancelled` }); }
  } else if (kind === 'commission_payment') {
    const r = await one<{ agent_id: number; amount: number; mode: string; bank_gsl_code: number | null; date: string; name: string }>('SELECT p.*, a.name FROM commission_payments p JOIN agents a ON a.id = p.agent_id WHERE p.id = ?', [id]);
    if (r) { title = 'Commission payment'; detail = `${r.name} · ${fdate(r.date)} · ${money(r.amount)} · ${PAYMENT_MODES[r.mode]}`; suggestion = await suggestCommissionPay(r.agent_id, { amount: Number(r.amount), mode: r.mode, bank: r.bank_gsl_code, label: `Commission paid · ${r.name}` }); }
  } else if (kind === 'sale') {
    const b = await one<{ reg_no: string; total_price: number }>('SELECT reg_no, total_price FROM bookings WHERE id = ?', [id]);
    if (b) { title = 'Sale entry'; detail = `${b.reg_no} · total price ${money(b.total_price)}`; suggestion = await suggestSale(id); }
  } else if (kind === 'commission') {
    const rows = await q<{ name: string; amount: number }>('SELECT a.name, c.amount FROM commissions c JOIN agents a ON a.id = c.agent_id WHERE c.booking_id = ? AND c.reversed = 0 AND c.voucher_id IS NULL', [id]);
    title = 'Commission earned'; detail = rows.map((r) => `${r.name} ${money(r.amount)}`).join(' · '); suggestion = await suggestCommission(id);
  } else if (kind === 'cancel') {
    const pv = await cancelPreviewForLater(id);
    if (pv) {
      title = 'Cancellation entry';
      detail = `${pv.reg_no} · deduction ${money(pv.cancel_deduction)} · registration fees ${money(pv.regFees)} · transfer fees ${money(pv.transferFees)}`;
      suggestion = cancelEntry({ file: pv.gsl_code, deduction: Number(pv.cancel_deduction), regFees: pv.regFees, transferFees: pv.transferFees, label: `${pv.reg_no} cancelled`, saleReverse: pv.saleAmount > 0 ? { commercial: pv.plot_type === 'COMMERCIAL', amount: pv.saleAmount } : null, commission: pv.reversedComms });
    }
  }
  const accounts = await accountOptions();
  return (
    <>
      <PageHeader title={`Post entry · ${title || 'record'}`} sub={detail} back={{ href: back, label: 'Back' }} />
      <Msg sp={sp} />
      {!title ? <div className="alert-err">Record not found.</div> : (
        <form action={postLaterAction} className="card-pad flex flex-col gap-4 max-w-4xl">
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="back" value={back} />
          <EntryBox suggestion={suggestion} accounts={accounts} canEdit defaultPost />
          <div className="flex gap-2"><button className="btn btn-primary">Post entry</button><Link href={back} className="btn">Cancel</Link></div>
        </form>
      )}
    </>
  );
}
