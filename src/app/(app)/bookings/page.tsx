import Link from 'next/link';
import { can, requireUser } from '@/lib/auth';
import { q } from '@/lib/db';
import { currentProject } from '@/lib/project';
import { addDays, fdate, money, todayIso } from '@/lib/format';
import { cancelReservation, extendReservation } from '../plots/actions';
import { Badge, Empty, Msg, PageHeader } from '@/components/ui';

const TABS = ['ALL', 'RESERVED', 'PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'];
const TAB_LABEL: Record<string, string> = { ALL: 'All', RESERVED: 'Reservations', PENDING: 'Awaiting approval', APPROVED: 'Approved', REJECTED: 'Rejected', CANCELLED: 'Cancelled' };

export default async function Bookings({ searchParams }: { searchParams: Promise<{ s?: string; q?: string; err?: string; ok?: string }> }) {
  const user = await requireUser('customers.view');
  const project = await currentProject();
  const sp = await searchParams;
  const s = TABS.includes(sp.s || '') ? sp.s! : 'ALL';
  const params: (string | number)[] = [project?.id ?? 0];
  let where = 'b.project_id = ?';
  if (s !== 'ALL' && s !== 'RESERVED') { where += ' AND b.status = ?'; params.push(s); }
  if (sp.q) { where += ' AND (cu.name LIKE ? OR cu.cnic LIKE ? OR b.reg_no LIKE ? OR p.plot_no = ?)'; params.push(`%${sp.q}%`, `%${sp.q}%`, `%${sp.q}%`, sp.q); }
  const rows = await q<{ id: number; reg_no: string; status: string; cust: string; cnic: string; plot_no: string; block: string; cat: string; total_price: number; paid: number; created_at: string; created_by_name: string }>(
    `SELECT b.id, b.reg_no, b.status, cu.name AS cust, cu.cnic, p.plot_no, bl.name AS block, pc.name AS cat, b.total_price, b.created_at, b.created_by_name,
            (SELECT COALESCE(SUM(paid_amount),0) FROM installments i WHERE i.booking_id = b.id) AS paid
       FROM bookings b JOIN customers cu ON cu.id = b.customer_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id JOIN plot_categories pc ON pc.id = p.category_id
      WHERE ${where} ORDER BY b.id DESC LIMIT 500`,
    params,
  );
  const counts = await q<{ status: string; c: number }>('SELECT status, COUNT(*) AS c FROM bookings WHERE project_id = ? GROUP BY status', [project?.id ?? 0]);
  const reservations = await q<{ id: number; plot_id: number; plot_no: string; block: string; cat: string; name: string; cnic: string | null; phone: string | null; until: string; token_amount: number; notes: string | null; status: string; booking_id: number | null; created_by_name: string; created_at: string; expired: number; plot_status: string; closed_by_name: string | null }>(
    `SELECT r.*, DATE_FORMAT(r.reserved_until, '%Y-%m-%d') AS until, (r.status = 'ACTIVE' AND r.reserved_until < CURDATE()) AS expired,
            p.plot_no, p.status AS plot_status, bl.name AS block, pc.name AS cat
       FROM plot_reservations r JOIN plots p ON p.id = r.plot_id JOIN blocks bl ON bl.id = p.block_id JOIN plot_categories pc ON pc.id = p.category_id
      WHERE r.project_id = ? ${sp.q ? 'AND (r.name LIKE ? OR r.cnic LIKE ? OR p.plot_no = ?)' : ''}
      ORDER BY (r.status = 'ACTIVE' AND r.reserved_until >= CURDATE()) DESC, r.id DESC LIMIT 300`,
    sp.q ? [project?.id ?? 0, `%${sp.q}%`, `%${sp.q}%`, sp.q] : [project?.id ?? 0]);
  const activeRes = reservations.filter((r) => r.status === 'ACTIVE' && !Number(r.expired)).length;
  const cnt = (t: string) => (t === 'ALL' ? counts.reduce((a, x) => a + Number(x.c), 0) : t === 'RESERVED' ? activeRes : Number(counts.find((x) => x.status === t)?.c || 0));
  const canRes = can(user, 'plots.reserve');
  return (
    <>
      <PageHeader title="Bookings" sub={can(user, 'bookings.approve') ? 'Open a pending booking to approve or reject it.' : undefined}>
        {can(user, 'bookings.create') && <Link href="/bookings/new" className="btn btn-primary">+ New booking</Link>}
      </PageHeader>
      <Msg sp={sp} />
      <div className="flex flex-wrap gap-2 items-center">
        {TABS.map((t) => (
          <Link key={t} href={`/bookings?s=${t}`} className={`pill ${s === t ? 'pill-on' : ''}`}>{TAB_LABEL[t]} <span className="text-xs opacity-80">{cnt(t)}</span></Link>
        ))}
        <form className="ml-auto"><input type="hidden" name="s" value={s} /><input name="q" defaultValue={sp.q} className="input h-9 w-64" placeholder="Name, CNIC, reg #, plot #" aria-label="Search bookings" /></form>
      </div>
      {s === 'RESERVED' ? (
        <section className="card">
          <div className="p-4 text-sm muted">A reservation holds a plot for one person until a date. Reserve a plot from the <Link href="/plots" className="link">plot map</Link>. When the date passes, the plot is free again by itself.</div>
          <div className="overflow-x-auto">
            <table className="tbl min-w-[960px]">
              <thead><tr><th>Plot</th><th>Reserved for</th><th>Until</th><th className="num">Token</th><th>By</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {reservations.map((r) => {
                  const live = r.status === 'ACTIVE' && !Number(r.expired);
                  return (
                    <tr key={r.id} className={live ? '' : 'opacity-60'}>
                      <td><Link href={`/plots?sel=${r.plot_id}`} className="link">{r.plot_no} · {r.block}</Link><div className="text-xs muted">{r.cat}</div></td>
                      <td><b>{r.name}</b><div className="text-xs muted">{[r.cnic, r.phone].filter(Boolean).join(' · ')}{r.notes ? ` · ${r.notes}` : ''}</div></td>
                      <td className="whitespace-nowrap">{fdate(r.until)}</td>
                      <td className="num">{Number(r.token_amount) ? money(r.token_amount) : '—'}</td>
                      <td>{r.created_by_name}<div className="text-xs muted">{fdate(r.created_at)}</div></td>
                      <td>{live ? <span className="badge b-blue">Reserved</span> : r.status === 'BOOKED' ? <Link href={`/bookings/${r.booking_id}`} className="badge b-green">Booked</Link> : Number(r.expired) ? <span className="badge b-gray">Expired</span> : <span className="badge b-gray">Cancelled{r.closed_by_name && r.closed_by_name !== 'expired' ? ` by ${r.closed_by_name}` : ''}</span>}</td>
                      <td className="whitespace-nowrap">
                        {live && can(user, 'bookings.create') && <Link href={`/bookings/new?plot=${r.plot_id}&res=${r.id}`} className="btn btn-sm btn-primary">Book</Link>}
                        {live && canRes && (
                          <details className="relative inline-block ml-1.5">
                            <summary className="btn btn-sm list-none">Extend / cancel</summary>
                            <div className="absolute right-0 z-10 mt-1 w-72 card p-3 flex flex-col gap-2 shadow-lg">
                              <form action={extendReservation} className="flex gap-2"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="back" value="/bookings?s=RESERVED" />
                                <input type="date" name="until" className="input-sm grow" defaultValue={addDays(r.until, 7)} min={todayIso()} aria-label="New date" /><button className="btn btn-sm">Extend</button></form>
                              <form action={cancelReservation}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="back" value="/bookings?s=RESERVED" /><button className="btn btn-sm btn-danger w-full">Cancel reservation</button></form>
                            </div>
                          </details>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {reservations.length === 0 && <Empty>No reservations yet.</Empty>}
        </section>
      ) : (
      <section className="card">
        <div className="overflow-x-auto">
          <table className="tbl min-w-[900px]">
            <thead><tr><th>Reg #</th><th>Customer</th><th>Plot</th><th className="num">Total</th><th className="num">Paid</th><th>Created</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><Link href={`/bookings/${r.id}`} className="link">{r.reg_no}</Link></td>
                  <td>{r.cust}<div className="text-xs muted">{r.cnic}</div></td>
                  <td>{r.plot_no} · {r.block}<div className="text-xs muted">{r.cat}</div></td>
                  <td className="num">{money(r.total_price)}</td><td className="num">{money(r.paid)}</td>
                  <td>{fdate(r.created_at)}<div className="text-xs muted">{r.created_by_name}</div></td>
                  <td><Badge s={r.status} label={r.status === 'PENDING' ? 'Awaiting approval' : undefined} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <Empty>No bookings here.</Empty>}
      </section>
      )}
    </>
  );
}
