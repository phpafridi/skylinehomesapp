import { addMonths, dmy, fdate, money } from '@/lib/format';
import PrintBar from '../../PrintBar';
import { DocSheet, Letterhead, bookingForPrint, installmentsOf } from '../../data';

export default async function Plan({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const [b, insts] = await Promise.all([bookingForPrint(id), installmentsOf(id)]);
  const dpPct = Number(b.total_price) ? (Number(b.down_payment) / Number(b.total_price)) * 100 : 0;
  let bal = Number(b.total_price);
  const Cell = ({ l, v }: { l: string; v: React.ReactNode }) => <div className="flex gap-2"><span className="font-semibold">{l}</span><span className="border-b border-[#101828] grow px-1">{v}</span></div>;
  return (
    <>
      <PrintBar share={{ kind: 'plan', id }} back={{ href: `/bookings/${id}`, label: 'Booking' }} />
      <DocSheet group="files" className="p-10 my-6 print:my-0 print:p-0 text-[13px] flex flex-col gap-4">
        <Letterhead b={b} title="Payment Plan" />
        <div className="grid grid-cols-3 gap-x-6 gap-y-2.5">
          <Cell l="Plot Type:" v={b.type === 'COMMERCIAL' ? 'Commercial' : 'Residential'} /><Cell l="Plot Size:" v={b.cat} /><Cell l="Plot No:" v={`${b.plot_no} · ${b.block}`} />
          <Cell l="Plot Category:" v={b.feature || 'Normal'} /><Cell l="Street:" v={b.street} /><Cell l="Reg #:" v={b.reg_no} />
          <Cell l="Plot Price:" v={money(b.total_price, { rs: false })} /><Cell l="Discount:" v={money(b.discount, { rs: false })} /><Cell l="Extra Charges:" v={money(b.feature_charge, { rs: false })} />
          <Cell l="Down Pay:" v={`${money(b.down_payment, { rs: false })} (${dpPct.toFixed(1)}%)`} /><Cell l="Installment:" v={money(b.installment_amount, { rs: false })} /><Cell l="Half Year:" v={money(b.half_yearly_amount, { rs: false })} />
          <Cell l="Possession:" v={money(b.possession_fee, { rs: false })} /><Cell l="Customer:" v={b.name} /><Cell l="Father/Husband:" v={b.father_name} />
          <Cell l="Duration:" v={`${b.duration_months} Months`} /><Cell l="Starts:" v={dmy(b.start_date)} /><Cell l="Ends:" v={dmy(addMonths(b.start_date, b.duration_months))} />
        </div>
        <table className="w-full border-collapse mt-2" style={{ border: '1px solid #101828' }}>
          <thead><tr className="bg-[#F2F4F7]">{['Serial #', 'Month', 'Description', 'Amount', 'Balance'].map((h) => <th key={h} className="border border-[#101828] px-2 py-1.5 text-left">{h}</th>)}</tr></thead>
          <tbody>
            <tr><td className="border border-[#101828] px-2 py-1"></td><td className="border border-[#101828] px-2 py-1"></td><td className="border border-[#101828] px-2 py-1">Opening Balance</td><td className="border border-[#101828] px-2 py-1 text-right">0</td><td className="border border-[#101828] px-2 py-1 text-right">{money(bal, { rs: false })}</td></tr>
            {insts.map((i) => {
              bal -= Number(i.amount);
              return (
                <tr key={i.id}>
                  <td className="border border-[#101828] px-2 py-1">{i.seq}</td>
                  <td className="border border-[#101828] px-2 py-1">{fdate(i.due_date).slice(3)}</td>
                  <td className="border border-[#101828] px-2 py-1">{i.description}</td>
                  <td className="border border-[#101828] px-2 py-1 text-right tabular-nums">{money(i.amount, { rs: false })}</td>
                  <td className="border border-[#101828] px-2 py-1 text-right tabular-nums">{money(Math.max(0, bal), { rs: false })}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="flex justify-between mt-12 px-6">
          <div className="border-t border-[#101828] w-48 text-center pt-1">Customer Signature</div>
          <div className="border-t border-[#101828] w-48 text-center pt-1">{b.project} Representative</div>
        </div>
      </DocSheet>
    </>
  );
}
