import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { fdate, money } from '@/lib/format';
import { instStatus } from '@/lib/society';
import { Badge, PageHeader } from '@/components/ui';

export default async function CustomerFile({ params }: { params: Promise<{ id: string }> }) {
  await requireUser('customers.view');
  const id = Number((await params).id);
  const c = await one<Record<string, string | number | null>>('SELECT * FROM customers WHERE id = ?', [id]);
  if (!c) notFound();
  const bookings = await q<{ id: number; reg_no: string; status: string; plot_no: string; block: string; cat: string; total_price: number; created_at: string; gsl_code: number | null }>(
    `SELECT b.id, b.gsl_code, b.reg_no, b.status, p.plot_no, bl.name AS block, pc.name AS cat, b.total_price, b.created_at FROM bookings b
       JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id JOIN plot_categories pc ON pc.id = p.category_id WHERE b.customer_id = ? ORDER BY b.id DESC`,
    [id],
  );
  const insts = bookings.length
    ? await q<{ booking_id: number; amount: number; paid_amount: number; due_date: string }>(`SELECT booking_id, amount, paid_amount, due_date FROM installments WHERE booking_id IN (${bookings.map(() => '?').join(',')})`, bookings.map((b) => b.id))
    : [];
  const transferredOut = await q<{ id: number; booking_id: number; reg_no: string; date: string; to_name: string }>(
    'SELECT t.id, t.booking_id, b.reg_no, t.date, n.name AS to_name FROM booking_transfers t JOIN bookings b ON b.id = t.booking_id JOIN customers n ON n.id = t.to_customer_id WHERE t.from_customer_id = ? ORDER BY t.id DESC',
    [id],
  );
  const field = (l: string, v: unknown) => <div><div className="text-xs muted">{l}</div><div className="font-medium">{(v as string) || '—'}</div></div>;
  return (
    <>
      <PageHeader title={String(c.name)} sub={`CNIC ${c.cnic}`} back={{ href: '/customers', label: 'Customers' }}>
      </PageHeader>
      <section className="card-pad grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
        {field('Father / husband', c.father_name)}{field('Gender / age', [c.gender, c.age].filter(Boolean).join(' · '))}{field('Contact 1', c.phone1)}{field('Contact 2', c.phone2)}
        {field('Address', c.address)}{field('Address 2', c.address2)}{field('Next of kin', [c.kin_name, c.kin_relation].filter(Boolean).join(' · '))}{field('Kin CNIC / contact', [c.kin_cnic, c.kin_phone].filter(Boolean).join(' · '))}
      </section>
      <div className="flex flex-col gap-3">
        {bookings.map((b) => {
          const mine = insts.filter((i) => i.booking_id === b.id);
          const paid = mine.reduce((t, i) => t + Number(i.paid_amount), 0);
          const od = mine.filter((i) => instStatus(i) === 'Overdue');
          return (
            <Link key={b.id} href={`/bookings/${b.id}`} className="card p-4 flex flex-wrap gap-x-8 gap-y-2 items-center hover:border-brand">
              <div><div className="font-bold">{b.reg_no}</div><div className="text-xs muted">{fdate(b.created_at)}</div></div>
              <div><div className="font-semibold">Plot {b.plot_no} · {b.block}</div><div className="text-xs muted">{b.cat}</div></div>
              <div className="text-sm">Total <b>{money(b.total_price)}</b></div>
              <div className="text-sm">Paid <b className="text-[#05603A]">{money(paid)}</b></div>
              <div className="text-sm">Balance <b>{money(Number(b.total_price) - paid)}</b></div>
              {od.length > 0 && <span className="badge b-red">{od.length} overdue</span>}
              <span className="text-xs muted">{b.gsl_code ? `A/c ${b.gsl_code}` : 'No account linked'}</span>
              <span className="ml-auto"><Badge s={b.status} /></span>
            </Link>
          );
        })}
      </div>
      {transferredOut.length > 0 && (
        <section className="card-pad flex flex-col gap-2 text-sm">
          <h2>Files transferred out</h2>
          {transferredOut.map((t) => <div key={t.id} className="flex justify-between"><span><Link href={`/bookings/${t.booking_id}`} className="link">{t.reg_no}</Link> → {t.to_name}</span><span className="muted">{fdate(t.date)} · <Link href={`/print/transfer/${t.id}`} target="_blank" className="link">Letter</Link></span></div>)}
        </section>
      )}
    </>
  );
}
