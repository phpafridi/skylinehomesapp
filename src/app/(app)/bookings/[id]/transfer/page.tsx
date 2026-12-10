import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { one } from '@/lib/db';
import { bankAccounts } from '@/lib/accounts';
import { money } from '@/lib/format';
import { Msg, PageHeader } from '@/components/ui';
import { can } from '@/lib/auth';
import { accountOptions, cashCode } from '@/lib/suggest-server';
import FeeBox from './FeeBox';
import { transferAction } from '../../file-actions';

export default async function TransferFile({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string }> }) {
  const user = await requireUser('files.transfer');
  const id = Number((await params).id);
  const sp = await searchParams;
  const b = await one<{ gsl_code: number | null; reg_no: string; status: string; total_price: number; name: string; cnic: string; plot_no: string; block: string; paid: number; overdue: number }>(
    `SELECT b.gsl_code, b.reg_no, b.status, b.total_price, cu.name, cu.cnic, p.plot_no, bl.name AS block,
            (SELECT COALESCE(SUM(paid_amount),0) FROM installments i WHERE i.booking_id = b.id) AS paid,
            (SELECT COALESCE(SUM(amount - paid_amount),0) FROM installments i WHERE i.booking_id = b.id AND i.due_date < CURDATE()) AS overdue
       FROM bookings b JOIN customers cu ON cu.id = b.customer_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id WHERE b.id = ?`, [id]);
  if (!b) notFound();
  const banks = await bankAccounts();
  const outstanding = Number(b.total_price) - Number(b.paid);
  return (
    <>
      <PageHeader title={`Transfer file ${b.reg_no}`} sub={`Plot ${b.plot_no} ${b.block} · current owner ${b.name} (${b.cnic})`} back={{ href: `/bookings/${id}`, label: 'Booking' }} />
      <Msg sp={sp} />
      {b.status !== 'APPROVED' ? <div className="alert-err">Only approved files can be transferred.</div> : (
        <form action={transferAction} className="flex flex-wrap gap-5 items-start">
          <input type="hidden" name="id" value={id} />
          <section className="card-pad basis-[520px] grow-[2] flex flex-col gap-4">
            <h2>New owner (buyer)</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="label">Name *<input name="name" className="input" required /></label>
              <label className="label">Father / husband name<input name="father_name" className="input" /></label>
              <label className="label">CNIC * <span className="font-normal muted">(if already a customer, their record is used)</span><input name="cnic" className="input" required inputMode="numeric" placeholder="17301-1234567-1" /></label>
              <label className="label">Contact<input name="phone1" className="input" inputMode="tel" /></label>
            </div>
            <label className="label">Address<input name="address" className="input" /></label>
            <div className="grid sm:grid-cols-3 gap-3">
              <label className="label">Next of kin<input name="kin_name" className="input" /></label>
              <label className="label">Relation<input name="kin_relation" className="input" /></label>
              <label className="label">Kin CNIC<input name="kin_cnic" className="input" /></label>
            </div>
            <label className="label">Notes<input name="notes" className="input" /></label>
          </section>
          <section className="card-pad basis-[340px] grow flex flex-col gap-3">
            <h2>Summary</h2>
            <div className="text-sm flex flex-col gap-1.5 rounded-xl bg-[#F6F7F9] p-3">
              <div className="flex justify-between"><span>Total price</span><b>{money(b.total_price)}</b></div>
              <div className="flex justify-between"><span>Paid so far (stays on the file)</span><b>{money(b.paid)}</b></div>
              <div className="flex justify-between"><span>Balance the buyer will pay</span><b>{money(outstanding)}</b></div>
            </div>
            {Number(b.overdue) > 0 && <div className="alert-err">Overdue on this file: {money(b.overdue)}. Collect it before transferring, or the buyer takes it over.</div>}
            <p className="text-xs muted">The plot, payments and schedule stay on this file; only the owner changes.</p>
            <FeeBox seller={b.name} regNo={b.reg_no} fileCode={b.gsl_code} cashCode={await cashCode()} banks={banks.map((x) => ({ code: x.GSL_code, name: x.GSL_name }))} accounts={await accountOptions()} canEdit={can(user, 'acc.vouchers')} />
            <button className="btn btn-primary h-12">Transfer &amp; print letter</button>
          </section>
        </form>
      )}
    </>
  );
}
