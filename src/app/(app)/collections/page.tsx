import Link from 'next/link';
import { can, requireUser } from '@/lib/auth';
import { q } from '@/lib/db';
import { currentProject } from '@/lib/project';
import { PAYMENT_MODES, fdate, money, todayIso } from '@/lib/format';
import { Empty, PageHeader, Stat } from '@/components/ui';
import ExportButtons from '@/components/ExportButtons';

export default async function Collections({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; find?: string }> }) {
  const user = await requireUser(['payments.view', 'payments.receive']);
  const project = await currentProject();
  const sp = await searchParams;
  const to = sp.to || todayIso();
  const from = sp.from || to.slice(0, 8) + '01';
  const find = (sp.find || '').trim();
  const [rows, found] = await Promise.all([
    q<{ id: number; receipt_no: number; date: string; amount: number; mode: string; on_account: string; received_by_name: string; booking_id: number; reg_no: string; name: string; plot_no: string; block: string; RefNo: string | null }>(
      `SELECT pm.*, b.reg_no, cu.name, p.plot_no, bl.name AS block, m.RefNo FROM payments pm JOIN bookings b ON b.id = pm.booking_id JOIN customers cu ON cu.id = b.customer_id
         JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id LEFT JOIN fin_vch_mas m ON m.mas_vch_id = pm.voucher_id
        WHERE b.project_id = ? AND pm.date BETWEEN ? AND ? ORDER BY pm.date DESC, pm.id DESC`,
      [project?.id ?? 0, from, to],
    ),
    find
      ? q<{ id: number; reg_no: string; name: string; cnic: string; plot_no: string; block: string; status: string }>(
          `SELECT b.id, b.reg_no, cu.name, cu.cnic, p.plot_no, bl.name AS block, b.status FROM bookings b JOIN customers cu ON cu.id = b.customer_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id
            WHERE b.project_id = ? AND b.status IN ('PENDING','APPROVED') AND (cu.name LIKE ? OR cu.cnic LIKE ? OR b.reg_no LIKE ? OR p.plot_no = ?) LIMIT 20`,
          [project?.id ?? 0, `%${find}%`, `%${find}%`, `%${find}%`, find],
        )
      : Promise.resolve([]),
  ]);
  const total = rows.reduce((t, r) => t + Number(r.amount), 0);
  const byMode = Object.keys(PAYMENT_MODES).map((k) => ({ k, v: rows.filter((r) => r.mode === k).reduce((t, r) => t + Number(r.amount), 0) })).filter((x) => x.v);
  return (
    <>
      <PageHeader title="Collections" sub="Receipts received from customers." />
      {can(user, 'payments.receive') && (
        <section className="card-pad flex flex-col gap-3">
          <h2>Receive payment</h2>
          <form className="flex gap-2 flex-wrap"><input name="find" defaultValue={find} className="input max-w-md" placeholder="Customer name, CNIC, reg # or plot #" aria-label="Find booking" /><button className="btn btn-primary">Find</button></form>
          {find && (found.length ? (
            <div className="flex flex-col gap-1.5">
              {found.map((f) => (
                <Link key={f.id} href={`/bookings/${f.id}`} className="flex flex-wrap gap-x-6 gap-y-1 items-center p-3 rounded-xl border border-[#E4E7EC] hover:border-brand">
                  <b>{f.reg_no}</b><span>{f.name} <span className="muted text-xs">{f.cnic}</span></span><span>Plot {f.plot_no} · {f.block}</span>
                  <span className="ml-auto link">{f.status === 'APPROVED' ? 'Receive →' : 'Pending approval · reg. fee only →'}</span>
                </Link>
              ))}
            </div>
          ) : <p className="muted text-sm">No active booking found.</p>)}
        </section>
      )}
      <form className="flex flex-wrap gap-3 items-end">
        <label className="label">From<input type="date" name="from" className="input" defaultValue={from} /></label>
        <label className="label">To<input type="date" name="to" className="input" defaultValue={to} /></label>
        <button className="btn">Show</button>
        <span className="ml-auto"><ExportButtons filename={`collections_${from}_${to}`} /></span>
      </form>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label="Total collected" value={money(total)} sub={`${rows.length} receipts · ${fdate(from)} – ${fdate(to)}`} />
        {byMode.map((m) => <Stat key={m.k} label={PAYMENT_MODES[m.k]} value={money(m.v)} />)}
      </div>
      <section className="card">
        <div className="overflow-x-auto">
          <table className="tbl min-w-[900px]" data-export>
            <thead><tr><th>Receipt #</th><th>Date</th><th>Customer</th><th>Plot</th><th>On account of</th><th>Mode</th><th className="num">Amount</th><th>Voucher</th><th>By</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><Link href={`/print/receipt/${r.id}`} target="_blank" className="link">{String(r.receipt_no).padStart(4, '0')}</Link></td>
                  <td>{fdate(r.date)}</td><td><Link href={`/bookings/${r.booking_id}`} className="hover:underline">{r.name}</Link><div className="text-xs muted">{r.reg_no}</div></td>
                  <td>{r.plot_no} · {r.block}</td><td>{r.on_account}</td><td>{PAYMENT_MODES[r.mode]}</td><td className="num">{money(r.amount)}</td><td>{r.RefNo || <span className="badge b-amber">Not posted</span>}</td><td>{r.received_by_name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <Empty>No receipts in this period.</Empty>}
      </section>
    </>
  );
}
