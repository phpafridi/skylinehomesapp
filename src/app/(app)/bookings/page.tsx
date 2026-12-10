import Link from 'next/link';
import { can, requireUser } from '@/lib/auth';
import { q } from '@/lib/db';
import { currentProject } from '@/lib/project';
import { fdate, money } from '@/lib/format';
import { Badge, Empty, Msg, PageHeader } from '@/components/ui';

const TABS = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'ALL'];

export default async function Bookings({ searchParams }: { searchParams: Promise<{ s?: string; q?: string; err?: string; ok?: string }> }) {
  const user = await requireUser('customers.view');
  const project = await currentProject();
  const sp = await searchParams;
  const s = TABS.includes(sp.s || '') ? sp.s! : 'PENDING';
  const params: (string | number)[] = [project?.id ?? 0];
  let where = 'b.project_id = ?';
  if (s !== 'ALL') { where += ' AND b.status = ?'; params.push(s); }
  if (sp.q) { where += ' AND (cu.name LIKE ? OR cu.cnic LIKE ? OR b.reg_no LIKE ? OR p.plot_no = ?)'; params.push(`%${sp.q}%`, `%${sp.q}%`, `%${sp.q}%`, sp.q); }
  const rows = await q<{ id: number; reg_no: string; status: string; cust: string; cnic: string; plot_no: string; block: string; cat: string; total_price: number; paid: number; created_at: string; created_by_name: string }>(
    `SELECT b.id, b.reg_no, b.status, cu.name AS cust, cu.cnic, p.plot_no, bl.name AS block, pc.name AS cat, b.total_price, b.created_at, b.created_by_name,
            (SELECT COALESCE(SUM(paid_amount),0) FROM installments i WHERE i.booking_id = b.id) AS paid
       FROM bookings b JOIN customers cu ON cu.id = b.customer_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id JOIN plot_categories pc ON pc.id = p.category_id
      WHERE ${where} ORDER BY b.id DESC LIMIT 500`,
    params,
  );
  const counts = await q<{ status: string; c: number }>('SELECT status, COUNT(*) AS c FROM bookings WHERE project_id = ? GROUP BY status', [project?.id ?? 0]);
  const cnt = (t: string) => (t === 'ALL' ? counts.reduce((a, x) => a + Number(x.c), 0) : Number(counts.find((x) => x.status === t)?.c || 0));
  return (
    <>
      <PageHeader title="Bookings" sub={can(user, 'bookings.approve') ? 'Open a pending booking to approve or reject it.' : undefined}>
        {can(user, 'bookings.create') && <Link href="/bookings/new" className="btn btn-primary">+ New booking</Link>}
      </PageHeader>
      <Msg sp={sp} />
      <div className="flex flex-wrap gap-2 items-center">
        {TABS.map((t) => (
          <Link key={t} href={`/bookings?s=${t}`} className={`pill ${s === t ? 'pill-on' : ''}`}>{t === 'ALL' ? 'All' : t.charAt(0) + t.slice(1).toLowerCase()} <span className="text-xs opacity-80">{cnt(t)}</span></Link>
        ))}
        <form className="ml-auto"><input type="hidden" name="s" value={s} /><input name="q" defaultValue={sp.q} className="input h-9 w-64" placeholder="Name, CNIC, reg #, plot #" aria-label="Search bookings" /></form>
      </div>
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
                  <td><Badge s={r.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <Empty>No bookings here.</Empty>}
      </section>
    </>
  );
}
