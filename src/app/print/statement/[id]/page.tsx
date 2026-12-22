import { q } from '@/lib/db';
import { PAYMENT_MODES, dmy, fdate, money, todayIso } from '@/lib/format';
import { instStatus } from '@/lib/society';
import PrintBar from '../../PrintBar';
import { DocSheet, Letterhead, bookingForPrint, installmentsOf } from '../../data';

// Account statement of one file: what was agreed, what was paid (receipt by receipt) and what is still due.
export default async function Statement({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const [b, insts, receipts] = await Promise.all([
    bookingForPrint(id),
    installmentsOf(id),
    q<{ id: number; receipt_no: number; date: string; amount: number; mode: string; instrument_no: string | null; on_account: string; is_registration_fee: number; is_transfer_fee: number; reverses_id: number | null; reversed: number }>(
      `SELECT p.*, (SELECT COUNT(*) FROM payments x WHERE x.reverses_id = p.id) AS reversed FROM payments p WHERE p.booking_id = ? ORDER BY p.date, p.id`, [id]),
  ]);
  const today = todayIso();
  const total = Number(b.total_price);
  const paid = insts.reduce((t, i) => t + Number(i.paid_amount), 0);
  const overdue = insts.filter((i) => i.due_date < today).reduce((t, i) => t + Math.max(0, Number(i.amount) - Number(i.paid_amount)), 0);
  const next = insts.find((i) => Number(i.amount) - Number(i.paid_amount) > 0.009 && i.due_date >= today);
  const other = receipts.filter((r) => r.is_registration_fee || r.is_transfer_fee).reduce((t, r) => t + Number(r.amount), 0);
  const td = 'border border-[#101828] px-2 py-1';
  const Box = ({ l, v, strong }: { l: string; v: string; strong?: boolean }) => (
    <div className="border border-[#101828] px-3 py-2"><div className="text-[11px] uppercase">{l}</div><div className={strong ? 'text-lg font-extrabold' : 'text-base font-bold'}>{v}</div></div>
  );
  return (
    <>
      <PrintBar share={{ kind: 'statement', id }} back={{ href: `/bookings/${id}`, label: 'Booking' }} />
      <DocSheet group="files" className="p-10 my-6 print:my-0 print:p-0 text-[13px] flex flex-col gap-4">
        <Letterhead b={b} title="Account Statement" />
        <div className="grid grid-cols-2 gap-x-8 gap-y-1">
          <div>Customer: <b>{b.name}</b></div><div className="text-right">Registration #: <b>{b.reg_no}</b></div>
          <div>Father/Husband: <b>{b.father_name || '—'}</b></div><div className="text-right">Plot: <b>{b.plot_no} · {b.block} · {b.cat}{b.feature && Number(b.charge_pct) > 0 ? ` · ${b.feature}` : ''}</b></div>
          <div>CNIC: <b>{b.cnic}</b></div><div className="text-right">Statement date: <b>{dmy(today)}</b></div>
        </div>
        <div className="grid grid-cols-4 gap-2">
          <Box l="Total price" v={money(total)} />
          <Box l="Paid" v={money(paid)} />
          <Box l="Balance" v={money(Math.max(0, total - paid))} strong />
          <Box l="Overdue now" v={overdue > 0.009 ? money(overdue) : 'Nothing'} />
        </div>
        {next && <div>Next due: <b>{next.description}</b> · {dmy(next.due_date)} · <b>{money(Number(next.amount) - Number(next.paid_amount))}</b></div>}

        <div className="font-bold uppercase text-xs tracking-wider mt-1">Payment schedule</div>
        <table className="w-full border-collapse">
          <thead><tr className="bg-[#F2F4F7]">{['#', 'Due', 'Description', 'Amount', 'Paid', 'Left', 'Status'].map((h) => <th key={h} className={`${td} text-left`}>{h}</th>)}</tr></thead>
          <tbody>
            {insts.map((i) => {
              const left = Math.max(0, Number(i.amount) - Number(i.paid_amount));
              return (
                <tr key={i.id}>
                  <td className={td}>{i.seq}</td><td className={td}>{fdate(i.due_date)}</td><td className={td}>{i.description}</td>
                  <td className={`${td} text-right tabular-nums`}>{money(i.amount, { rs: false })}</td>
                  <td className={`${td} text-right tabular-nums`}>{Number(i.paid_amount) ? money(i.paid_amount, { rs: false }) : ''}</td>
                  <td className={`${td} text-right tabular-nums`}>{left > 0.009 ? money(left, { rs: false }) : ''}</td>
                  <td className={td}>{instStatus(i, today)}</td>
                </tr>
              );
            })}
            <tr className="font-bold"><td className={td} colSpan={3}>Total</td><td className={`${td} text-right`}>{money(insts.reduce((t, i) => t + Number(i.amount), 0), { rs: false })}</td><td className={`${td} text-right`}>{money(paid, { rs: false })}</td><td className={`${td} text-right`}>{money(Math.max(0, total - paid), { rs: false })}</td><td className={td}></td></tr>
          </tbody>
        </table>

        <div className="font-bold uppercase text-xs tracking-wider mt-1">Receipts</div>
        {receipts.length === 0 ? <p>No payments received yet.</p> : (
          <table className="w-full border-collapse">
            <thead><tr className="bg-[#F2F4F7]">{['Receipt #', 'Date', 'On account of', 'Mode', 'Amount'].map((h) => <th key={h} className={`${td} text-left`}>{h}</th>)}</tr></thead>
            <tbody>
              {receipts.map((r) => (
                <tr key={r.id} className={Number(r.reversed) ? 'line-through text-[#667085]' : ''}>
                  <td className={td}>{String(r.receipt_no).padStart(4, '0')}{Number(r.reversed) ? ' (reversed)' : r.reverses_id ? ' (reversal)' : ''}</td>
                  <td className={td}>{fdate(r.date)}</td><td className={td}>{r.on_account}</td>
                  <td className={td}>{PAYMENT_MODES[r.mode]}{r.instrument_no ? ` # ${r.instrument_no}` : ''}</td>
                  <td className={`${td} text-right tabular-nums`}>{money(r.amount, { rs: false })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {other > 0 && <p className="text-[12px]">Registration and transfer fees ({money(other)}) are not part of the plot price.</p>}
        <p className="text-[11px] italic mt-2">This statement is made by the society&apos;s system on {dmy(today)}. Please report any difference to the office.</p>
      </DocSheet>
    </>
  );
}
