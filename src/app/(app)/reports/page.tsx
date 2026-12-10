import { syncAgentFromLedger } from '@/lib/filesync';
import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { q } from '@/lib/db';
import { currentProject } from '@/lib/project';
import { fdate, money, todayIso } from '@/lib/format';
import { Empty, PageHeader } from '@/components/ui';
import ExportButtons from '@/components/ExportButtons';

const R = [['overdue', 'Overdue installments'], ['balances', 'Customer balances'], ['inventory', 'Plot inventory'], ['sales', 'Plot sales'], ['commission', 'Commission'], ['refunds', 'Cancellations & refunds'], ['transfers', 'Transfers'], ['possession', 'Possession']] as const;

export default async function SocietyReports({ searchParams }: { searchParams: Promise<{ r?: string; asof?: string; from?: string; to?: string }> }) {
  const user = await requireUser('reports.view');
  const project = await currentProject();
  const pid = project?.id ?? 0;
  const sp = await searchParams;
  const r = R.some(([k]) => k === sp.r) ? sp.r! : 'overdue';
  const asof = sp.asof || todayIso();
  const to = sp.to || todayIso();
  const from = sp.from || to.slice(0, 5) + '01-01';

  let body: React.ReactNode = null;
  if (r === 'overdue') {
    const rows = await q<{ booking_id: number; name: string; phone1: string | null; reg_no: string; plot_no: string; block: string; n: number; amt: number; oldest: string }>(
      `SELECT b.id AS booking_id, cu.name, cu.phone1, b.reg_no, p.plot_no, bl.name AS block, COUNT(*) AS n, SUM(i.amount - i.paid_amount) AS amt, MIN(i.due_date) AS oldest
         FROM installments i JOIN bookings b ON b.id = i.booking_id JOIN customers cu ON cu.id = b.customer_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id
        WHERE b.project_id = ? AND b.status = 'APPROVED' AND i.due_date < ? AND i.amount - i.paid_amount > 0.009
        GROUP BY b.id ORDER BY oldest`,
      [pid, asof],
    );
    const tot = rows.reduce((t, x) => t + Number(x.amt), 0);
    body = (
      <>
        <form className="flex gap-3 items-end no-print"><input type="hidden" name="r" value="overdue" /><label className="label">As of<input type="date" name="asof" className="input" defaultValue={asof} /></label><button className="btn">Show</button></form>
        <section className="card overflow-x-auto">
          <table className="tbl min-w-[800px]" data-export>
            <thead><tr><th>Customer</th><th>Contact</th><th>Reg #</th><th>Plot</th><th className="num">Installments</th><th>Oldest due</th><th className="num">Amount overdue</th></tr></thead>
            <tbody>{rows.map((x) => <tr key={x.booking_id}><td><Link href={`/bookings/${x.booking_id}`} className="link">{x.name}</Link></td><td>{x.phone1}</td><td>{x.reg_no}</td><td>{x.plot_no} · {x.block}</td><td className="num">{x.n}</td><td>{fdate(x.oldest)}</td><td className="num font-semibold text-[#B42318]">{money(x.amt)}</td></tr>)}</tbody>
            <tfoot><tr className="font-bold border-t-2 border-[#101828]"><td colSpan={6} className="px-3 py-3">Total ({rows.length} customers)</td><td className="num px-3">{money(tot)}</td></tr></tfoot>
          </table>
          {rows.length === 0 && <Empty>Nothing overdue.</Empty>}
        </section>
      </>
    );
  } else if (r === 'balances') {
    const rows = await q<{ id: number; name: string; reg_no: string; plot_no: string; block: string; total_price: number; paid: number; next_due: string | null }>(
      `SELECT b.id, cu.name, b.reg_no, p.plot_no, bl.name AS block, b.total_price,
              (SELECT COALESCE(SUM(paid_amount),0) FROM installments i WHERE i.booking_id = b.id) AS paid,
              (SELECT MIN(due_date) FROM installments i WHERE i.booking_id = b.id AND i.amount - i.paid_amount > 0.009) AS next_due
         FROM bookings b JOIN customers cu ON cu.id = b.customer_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id
        WHERE b.project_id = ? AND b.status = 'APPROVED' ORDER BY cu.name`,
      [pid],
    );
    const t = rows.reduce((a, x) => ({ total: a.total + Number(x.total_price), paid: a.paid + Number(x.paid) }), { total: 0, paid: 0 });
    body = (
      <section className="card overflow-x-auto">
        <table className="tbl min-w-[800px]" data-export>
          <thead><tr><th>Customer</th><th>Reg #</th><th>Plot</th><th className="num">Total price</th><th className="num">Paid</th><th className="num">Balance</th><th>Next due</th></tr></thead>
          <tbody>{rows.map((x) => <tr key={x.id}><td><Link href={`/bookings/${x.id}`} className="link">{x.name}</Link></td><td>{x.reg_no}</td><td>{x.plot_no} · {x.block}</td><td className="num">{money(x.total_price)}</td><td className="num">{money(x.paid)}</td><td className="num font-semibold">{money(Number(x.total_price) - Number(x.paid))}</td><td>{x.next_due ? fdate(x.next_due) : 'Fully paid'}</td></tr>)}</tbody>
          <tfoot><tr className="font-bold border-t-2 border-[#101828]"><td colSpan={3} className="px-3 py-3">Total</td><td className="num px-3">{money(t.total)}</td><td className="num px-3">{money(t.paid)}</td><td className="num px-3">{money(t.total - t.paid)}</td><td></td></tr></tfoot>
        </table>
        {rows.length === 0 && <Empty>No approved bookings yet.</Empty>}
      </section>
    );
  } else if (r === 'inventory') {
    const rows = await q<{ block: string; phase: string; cat: string; type: string; total: number; available: number; booked: number; sold: number; held: number }>(
      `SELECT bl.name AS block, bl.phase, pc.name AS cat, p.type, COUNT(*) AS total, SUM(p.status = 'AVAILABLE') AS available, SUM(p.status = 'BOOKED') AS booked, SUM(p.status = 'SOLD') AS sold, SUM(p.status = 'BLOCKED') AS held
         FROM plots p JOIN blocks bl ON bl.id = p.block_id JOIN plot_categories pc ON pc.id = p.category_id WHERE p.project_id = ?
        GROUP BY bl.id, pc.id, p.type ORDER BY bl.phase, bl.name, pc.size_marla, p.type`,
      [pid],
    );
    body = (
      <section className="card overflow-x-auto">
        <table className="tbl min-w-[700px]" data-export>
          <thead><tr><th>Phase / block</th><th>Size</th><th>Type</th><th className="num">Total</th><th className="num">Available</th><th className="num">Booked</th><th className="num">Sold</th><th className="num">On hold</th></tr></thead>
          <tbody>{rows.map((x, i) => <tr key={i}><td>{x.phase} · {x.block}</td><td>{x.cat}</td><td>{x.type === 'COMMERCIAL' ? 'Commercial' : 'Residential'}</td><td className="num">{x.total}</td><td className="num">{Number(x.available)}</td><td className="num">{Number(x.booked)}</td><td className="num">{Number(x.sold)}</td><td className="num">{Number(x.held)}</td></tr>)}</tbody>
        </table>
      </section>
    );
  } else if (r === 'commission') {
    for (const ag of await q<{ id: number }>('SELECT id FROM agents WHERE gsl_code IS NOT NULL')) await syncAgentFromLedger(ag.id, user.username);
    const rows = await q<{ id: number; type: string; name: string; earned: number; reversed: number; paid: number; balance: number }>(
      `SELECT a.id, a.type, a.name,
              (SELECT COALESCE(SUM(amount),0) FROM commissions c WHERE c.agent_id = a.id AND c.earned_at BETWEEN ? AND ?) AS earned,
              (SELECT COALESCE(SUM(amount),0) FROM commissions c WHERE c.agent_id = a.id AND c.reversed = 1 AND c.reversed_at BETWEEN ? AND ?) AS reversed,
              (SELECT COALESCE(SUM(amount),0) FROM commission_payments p WHERE p.agent_id = a.id AND p.date BETWEEN ? AND ?) AS paid,
              ((SELECT COALESCE(SUM(amount),0) FROM commissions c WHERE c.agent_id = a.id AND c.reversed = 0) - (SELECT COALESCE(SUM(amount),0) FROM commission_payments p WHERE p.agent_id = a.id)) AS balance
         FROM agents a ORDER BY a.type, a.name`,
      [from, to, from, to, from, to],
    );
    const t = rows.reduce((a, x) => ({ e: a.e + Number(x.earned), r: a.r + Number(x.reversed), p: a.p + Number(x.paid), b: a.b + Number(x.balance) }), { e: 0, r: 0, p: 0, b: 0 });
    body = (
      <>
        <form className="flex gap-3 items-end no-print"><input type="hidden" name="r" value="commission" /><label className="label">From<input type="date" name="from" className="input" defaultValue={from} /></label><label className="label">To<input type="date" name="to" className="input" defaultValue={to} /></label><button className="btn">Show</button></form>
        <section className="card overflow-x-auto">
          <table className="tbl min-w-[760px]" data-export>
            <thead><tr><th>Agent</th><th>Type</th><th className="num">Earned (period)</th><th className="num">Reversed (period)</th><th className="num">Paid (period)</th><th className="num">Still to pay</th></tr></thead>
            <tbody>{rows.map((x) => <tr key={x.id}><td><Link href={`/agents/${x.id}`} className="link">{x.name}</Link></td><td>{x.type === 'COMPANY' ? 'Marketing company' : 'Sales executive'}</td><td className="num">{money(x.earned)}</td><td className="num">{money(x.reversed)}</td><td className="num">{money(x.paid)}</td><td className="num font-semibold">{money(x.balance)}</td></tr>)}</tbody>
            <tfoot><tr className="font-bold border-t-2 border-[#101828]"><td colSpan={2} className="px-3 py-3">Total</td><td className="num px-3">{money(t.e)}</td><td className="num px-3">{money(t.r)}</td><td className="num px-3">{money(t.p)}</td><td className="num px-3">{money(t.b)}</td></tr></tfoot>
          </table>
          {rows.length === 0 && <Empty>No agents yet.</Empty>}
        </section>
      </>
    );
  } else if (r === 'refunds') {
    const rows = await q<{ id: number; reg_no: string; name: string; plot_no: string; block: string; cancelled_at: string; cancel_paid: number; cancel_deduction: number; refund_due: number; refunded: number; cancel_reason: string }>(
      `SELECT b.id, b.reg_no, cu.name, p.plot_no, bl.name AS block, b.cancelled_at, b.cancel_paid, b.cancel_deduction, b.refund_due, b.cancel_reason,
              (SELECT COALESCE(SUM(amount),0) FROM refunds rf WHERE rf.booking_id = b.id) AS refunded
         FROM bookings b JOIN customers cu ON cu.id = b.customer_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id
        WHERE b.project_id = ? AND b.status = 'CANCELLED' AND b.cancelled_at IS NOT NULL ORDER BY b.cancelled_at DESC`, [pid]);
    const t = rows.reduce((a, x) => ({ p: a.p + Number(x.cancel_paid), d: a.d + Number(x.cancel_deduction), r: a.r + Number(x.refund_due), f: a.f + Number(x.refunded) }), { p: 0, d: 0, r: 0, f: 0 });
    body = (
      <section className="card overflow-x-auto">
        <table className="tbl min-w-[900px]" data-export>
          <thead><tr><th>Reg #</th><th>Customer</th><th>Plot</th><th>Cancelled</th><th className="num">Paid</th><th className="num">Deduction</th><th className="num">Refund due</th><th className="num">Refunded</th><th className="num">Left</th></tr></thead>
          <tbody>{rows.map((x) => <tr key={x.id}><td><Link href={`/bookings/${x.id}`} className="link">{x.reg_no}</Link></td><td>{x.name}<div className="text-xs muted">{x.cancel_reason}</div></td><td>{x.plot_no} · {x.block}</td><td>{fdate(x.cancelled_at)}</td><td className="num">{money(x.cancel_paid)}</td><td className="num">{money(x.cancel_deduction)}</td><td className="num">{money(x.refund_due)}</td><td className="num">{money(x.refunded)}</td><td className="num font-semibold">{money(Number(x.refund_due) - Number(x.refunded))}</td></tr>)}</tbody>
          <tfoot><tr className="font-bold border-t-2 border-[#101828]"><td colSpan={4} className="px-3 py-3">Total</td><td className="num px-3">{money(t.p)}</td><td className="num px-3">{money(t.d)}</td><td className="num px-3">{money(t.r)}</td><td className="num px-3">{money(t.f)}</td><td className="num px-3">{money(t.r - t.f)}</td></tr></tfoot>
        </table>
        {rows.length === 0 && <Empty>No cancelled files.</Empty>}
      </section>
    );
  } else if (r === 'transfers') {
    const rows = await q<{ id: number; booking_id: number; reg_no: string; date: string; from_name: string; to_name: string; plot_no: string; block: string; balance_moved: number; fee: number; fee_paid_by: string }>(
      `SELECT t.id, t.booking_id, b.reg_no, t.date, f.name AS from_name, n.name AS to_name, p.plot_no, bl.name AS block, t.balance_moved, t.fee, t.fee_paid_by
         FROM booking_transfers t JOIN bookings b ON b.id = t.booking_id JOIN customers f ON f.id = t.from_customer_id JOIN customers n ON n.id = t.to_customer_id
         JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id WHERE b.project_id = ? AND t.date BETWEEN ? AND ? ORDER BY t.date DESC`, [pid, from, to]);
    body = (
      <>
        <form className="flex gap-3 items-end no-print"><input type="hidden" name="r" value="transfers" /><label className="label">From<input type="date" name="from" className="input" defaultValue={from} /></label><label className="label">To<input type="date" name="to" className="input" defaultValue={to} /></label><button className="btn">Show</button></form>
        <section className="card overflow-x-auto">
          <table className="tbl min-w-[860px]" data-export>
            <thead><tr><th>Date</th><th>Reg #</th><th>Plot</th><th>From</th><th>To</th><th className="num">Balance moved</th><th className="num">Fee</th><th></th></tr></thead>
            <tbody>{rows.map((x) => <tr key={x.id}><td>{fdate(x.date)}</td><td><Link href={`/bookings/${x.booking_id}`} className="link">{x.reg_no}</Link></td><td>{x.plot_no} · {x.block}</td><td>{x.from_name}</td><td>{x.to_name}</td><td className="num">{money(x.balance_moved)}</td><td className="num">{money(x.fee)} <span className="text-xs muted">({x.fee_paid_by.toLowerCase()})</span></td><td><Link href={`/print/transfer/${x.id}`} target="_blank" className="link">Letter</Link></td></tr>)}</tbody>
            <tfoot><tr className="font-bold border-t-2 border-[#101828]"><td colSpan={6} className="px-3 py-3">Transfer fees ({rows.length})</td><td className="num px-3">{money(rows.reduce((a, x) => a + Number(x.fee), 0))}</td><td></td></tr></tfoot>
          </table>
          {rows.length === 0 && <Empty>No transfers in this period.</Empty>}
        </section>
      </>
    );
  } else if (r === 'possession') {
    const rows = await q<{ id: number; reg_no: string; name: string; plot_no: string; block: string; possession_stage: string; possession_letter_date: string | null; possession_handover_date: string | null; due: number; paid: number }>(
      `SELECT b.id, b.reg_no, cu.name, p.plot_no, bl.name AS block, b.possession_stage, b.possession_letter_date, b.possession_handover_date,
              (SELECT COALESCE(SUM(amount),0) FROM installments i WHERE i.booking_id = b.id) AS due, (SELECT COALESCE(SUM(paid_amount),0) FROM installments i WHERE i.booking_id = b.id) AS paid
         FROM bookings b JOIN customers cu ON cu.id = b.customer_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id
        WHERE b.project_id = ? AND b.status = 'APPROVED' ORDER BY b.possession_stage DESC, b.reg_no`, [pid]);
    const st = (x: (typeof rows)[number]) => x.possession_stage === 'HANDED_OVER' ? ['Handed over', 'b-green'] : x.possession_stage === 'LETTER_ISSUED' ? ['Letter issued', 'b-blue'] : Number(x.due) - Number(x.paid) <= 0.009 ? ['Eligible', 'b-amber'] : ['Not eligible', 'b-gray'];
    body = (
      <section className="card overflow-x-auto">
        <table className="tbl min-w-[860px]" data-export>
          <thead><tr><th>Reg #</th><th>Owner</th><th>Plot</th><th className="num">Still due</th><th>Status</th><th>Letter</th><th>Handed over</th></tr></thead>
          <tbody>{rows.map((x) => { const [l, c] = st(x); return <tr key={x.id}><td><Link href={`/bookings/${x.id}`} className="link">{x.reg_no}</Link></td><td>{x.name}</td><td>{x.plot_no} · {x.block}</td><td className="num">{money(Math.max(0, Number(x.due) - Number(x.paid)))}</td><td><span className={`badge ${c}`}>{l}</span></td><td>{x.possession_letter_date ? fdate(x.possession_letter_date) : ''}</td><td>{x.possession_handover_date ? fdate(x.possession_handover_date) : ''}</td></tr>; })}</tbody>
        </table>
        {rows.length === 0 && <Empty>No approved files.</Empty>}
      </section>
    );
  } else {
    const rows = await q<{ id: number; reg_no: string; created_at: string; name: string; plot_no: string; block: string; cat: string; total_price: number; discount: number; status: string; created_by_name: string }>(
      `SELECT b.id, b.reg_no, b.created_at, cu.name, p.plot_no, bl.name AS block, pc.name AS cat, b.total_price, b.discount, b.status, b.created_by_name
         FROM bookings b JOIN customers cu ON cu.id = b.customer_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id JOIN plot_categories pc ON pc.id = p.category_id
        WHERE b.project_id = ? AND b.status = 'APPROVED' AND DATE(b.approved_at) BETWEEN ? AND ? ORDER BY b.approved_at`,
      [pid, from, to],
    );
    const tot = rows.reduce((t, x) => t + Number(x.total_price), 0);
    body = (
      <>
        <form className="flex gap-3 items-end no-print"><input type="hidden" name="r" value="sales" /><label className="label">From<input type="date" name="from" className="input" defaultValue={from} /></label><label className="label">To<input type="date" name="to" className="input" defaultValue={to} /></label><button className="btn">Show</button></form>
        <section className="card overflow-x-auto">
          <table className="tbl min-w-[800px]" data-export>
            <thead><tr><th>Reg #</th><th>Customer</th><th>Plot</th><th>Size</th><th className="num">Discount</th><th className="num">Total price</th><th>Sales officer</th></tr></thead>
            <tbody>{rows.map((x) => <tr key={x.id}><td><Link href={`/bookings/${x.id}`} className="link">{x.reg_no}</Link></td><td>{x.name}</td><td>{x.plot_no} · {x.block}</td><td>{x.cat}</td><td className="num">{money(x.discount)}</td><td className="num">{money(x.total_price)}</td><td>{x.created_by_name}</td></tr>)}</tbody>
            <tfoot><tr className="font-bold border-t-2 border-[#101828]"><td colSpan={5} className="px-3 py-3">Total ({rows.length} plots)</td><td className="num px-3">{money(tot)}</td><td></td></tr></tfoot>
          </table>
          {rows.length === 0 && <Empty>No approved sales in this period.</Empty>}
        </section>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Society reports" sub={project?.name}><ExportButtons filename={`${r}_${todayIso()}`} /></PageHeader>
      <div className="flex flex-wrap gap-2 no-print">{R.map(([k, l]) => <Link key={k} href={`/reports?r=${k}`} className={`pill ${r === k ? 'pill-on' : ''}`}>{l}</Link>)}</div>
      <h2 className="hidden print:block text-xl">{R.find(([k]) => k === r)?.[1]}</h2>
      {body}
      <p className="text-sm muted no-print">Collections by date are on the <Link href="/collections" className="link">Collections</Link> page. Ledgers, trial balance and P&amp;L are in <Link href="/accounts/reports" className="link">Finance Reports</Link>.</p>
    </>
  );
}
