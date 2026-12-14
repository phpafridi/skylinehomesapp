import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { one } from '@/lib/db';
import { dmy, money, todayIso } from '@/lib/format';
import { replanInfo } from '@/lib/files';
import { Msg, PageHeader } from '@/components/ui';
import { replanAction } from '../../file-actions';
import PlanForm from './PlanForm';

export default async function ChangePlan({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; ok?: string; transfer?: string }> }) {
  const user = await requireUser(['files.transfer', 'bookings.price']);
  const id = Number((await params).id);
  const sp = await searchParams;
  const transfer = Number(sp.transfer || 0);
  const b = await one<{ reg_no: string; status: string; total_price: number; cust: string; plot_no: string; block: string }>(
    'SELECT b.reg_no, b.status, b.total_price, cu.name AS cust, p.plot_no, bl.name AS block FROM bookings b JOIN customers cu ON cu.id = b.customer_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id WHERE b.id = ?', [id]);
  if (!b) notFound();
  const info = await replanInfo(id);
  const paid = info.rows.reduce((a, r) => a + Number(r.paid_amount), 0);
  const firstOpen = info.rows.find((r) => r.kind !== 'DOWN_PAYMENT' && Number(r.amount) - Number(r.paid_amount) > 0.009);
  const start = firstOpen && firstOpen.due_date > todayIso() ? firstOpen.due_date : todayIso();
  const months = Math.max(1, info.unpaidMonthly);
  const dpLeft = info.rows.filter((r) => r.kind === 'DOWN_PAYMENT').reduce((a, r) => a + Number(r.amount) - Number(r.paid_amount), 0);
  return (
    <>
      <PageHeader title={`New instalment plan · ${b.reg_no}`} sub={`Plot ${b.plot_no} ${b.block} · owner ${b.cust}`}
        back={transfer ? { href: `/print/transfer/${transfer}?new=1`, label: 'Skip, keep the same plan and print the transfer letter' } : { href: `/bookings/${id}`, label: 'Booking' }} />
      <Msg sp={sp} />
      {b.status !== 'APPROVED' ? <div className="alert-err">Only approved files can get a new plan.</div> : info.toPlan <= 0.009 ? (
        <div className="alert-ok">Nothing is left to pay on this file. <Link href={transfer ? `/print/transfer/${transfer}?new=1` : `/bookings/${id}`} className="link">Continue</Link></div>
      ) : (
        <div className="flex flex-wrap gap-5 items-start">
          <section className="card-pad basis-[420px] grow flex flex-col gap-3">
            <h2>What stays as it is</h2>
            <div className="text-sm flex flex-col gap-1.5 rounded-xl bg-[#F6F7F9] p-3">
              <div className="flex justify-between"><span>Total price</span><b>{money(b.total_price)}</b></div>
              <div className="flex justify-between"><span>Paid so far</span><b>{money(paid)}</b></div>
              {dpLeft > 0.009 && <div className="flex justify-between"><span>Down payment still due (kept)</span><b>{money(dpLeft)}</b></div>}
              <div className="flex justify-between text-brand"><span>New plan covers</span><b>{money(info.toPlan)}</b></div>
            </div>
            {info.keep.length > 0 && (
              <table className="tbl w-full text-sm">
                <thead><tr><th>Kept</th><th>Due</th><th className="text-right">Amount</th><th className="text-right">Paid</th></tr></thead>
                <tbody>{info.keep.map((r) => (
                  <tr key={r.id}><td>{r.description}</td><td>{dmy(r.due_date)}</td><td className="text-right tabular-nums">{money(Number(r.amount) > Number(r.paid_amount) && r.kind !== 'DOWN_PAYMENT' ? r.paid_amount : r.amount)}</td><td className="text-right tabular-nums">{money(r.paid_amount)}</td></tr>
                ))}</tbody>
              </table>
            )}
            <p className="text-xs muted">Paid instalments and the down payment are never changed. A part-paid instalment is closed at what was paid, and the rest moves into the new plan. Every unpaid instalment is replaced.</p>
          </section>
          <form action={replanAction} className="card-pad basis-[520px] grow-[2] flex flex-col gap-4">
            <input type="hidden" name="id" value={id} />
            {transfer > 0 && <input type="hidden" name="transfer" value={transfer} />}
            <PlanForm toPlan={info.toPlan} start={start} months={months} possession={info.possession} transfer={transfer > 0} />
          </form>
        </div>
      )}
    </>
  );
}
