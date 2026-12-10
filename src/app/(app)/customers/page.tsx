import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { q } from '@/lib/db';
import { money } from '@/lib/format';
import { Empty, PageHeader } from '@/components/ui';

export default async function Customers({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireUser('customers.view');
  const sp = await searchParams;
  const t = (sp.q || '').trim();
  const rows = await q<{ id: number; name: string; father_name: string | null; cnic: string; phone1: string | null; plots: string | null; total: number; paid: number }>(
    `SELECT cu.id, cu.name, cu.father_name, cu.cnic, cu.phone1,
            GROUP_CONCAT(CONCAT(p.plot_no, ' ', bl.name) ORDER BY b.id SEPARATOR ', ') AS plots,
            COALESCE(SUM(CASE WHEN b.status IN ('PENDING','APPROVED') THEN b.total_price END),0) AS total,
            COALESCE(SUM((SELECT SUM(paid_amount) FROM installments i WHERE i.booking_id = b.id)),0) AS paid
       FROM customers cu LEFT JOIN bookings b ON b.customer_id = cu.id LEFT JOIN plots p ON p.id = b.plot_id LEFT JOIN blocks bl ON bl.id = p.block_id
      ${t ? 'WHERE cu.name LIKE ? OR cu.cnic LIKE ? OR cu.phone1 LIKE ? OR b.reg_no LIKE ? OR p.plot_no = ?' : ''}
      GROUP BY cu.id ORDER BY cu.name LIMIT 500`,
    t ? [`%${t}%`, `%${t}%`, `%${t}%`, `%${t}%`, t] : [],
  );
  return (
    <>
      <PageHeader title="Customers" sub={t ? `Results for “${t}”` : 'Everyone who has booked a plot.'} />
      <form><input name="q" defaultValue={t} className="input max-w-md" placeholder="Search name, CNIC, phone, reg #, plot #" aria-label="Search customers" /></form>
      <section className="card">
        <div className="overflow-x-auto">
          <table className="tbl min-w-[800px]">
            <thead><tr><th>Name</th><th>CNIC</th><th>Contact</th><th>Plots</th><th className="num">Total</th><th className="num">Paid</th><th className="num">Balance</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><Link href={`/customers/${r.id}`} className="link">{r.name}</Link><div className="text-xs muted">{r.father_name}</div></td>
                  <td>{r.cnic}</td><td>{r.phone1}</td><td>{r.plots}</td>
                  <td className="num">{money(r.total)}</td><td className="num">{money(r.paid)}</td><td className="num">{money(Number(r.total) - Number(r.paid))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <Empty>No customers found.</Empty>}
      </section>
    </>
  );
}
