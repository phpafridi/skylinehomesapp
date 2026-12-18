import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, requireUser } from '@/lib/auth';
import { updateCustomer, updatePictures } from '../actions';
import { one, q } from '@/lib/db';
import { fdate, money } from '@/lib/format';
import { instStatus } from '@/lib/society';
import { Badge, Msg, PageHeader } from '@/components/ui';
import PhotoInput from '@/components/PhotoInput';
import CnicInput from '@/components/CnicInput';

export default async function CustomerFile({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string; err?: string; ok?: string }> }) {
  const user = await requireUser('customers.view');
  const sp = await searchParams;
  const id = Number((await params).id);
  const c = await one<Record<string, string | number | null>>('SELECT * FROM customers WHERE id = ?', [id]);
  if (!c) notFound();
  const pics = await q<{ kind: string; v: string }>("SELECT kind, DATE_FORMAT(updated_at, '%Y%m%d%H%i%s') AS v FROM customer_photos WHERE customer_id = ?", [id]);
  const ph = pics.find((x) => x.kind === 'PHOTO'), cp = pics.find((x) => x.kind === 'CNIC');
  const photoUrl = ph ? `/photo/customer/${id}?v=${ph.v}` : null;
  const cnicUrl = cp ? `/photo/customer/${id}?kind=cnic&v=${cp.v}` : null;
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
      <div className="flex items-start gap-4">
        {photoUrl && <img src={photoUrl} alt={`Photo of ${c.name}`} className="w-[72px] h-[86px] rounded-xl object-cover border border-[#D0D5DD] shrink-0 mt-1" />}
        <div className="grow min-w-0">
          <PageHeader title={String(c.name)} sub={`CNIC ${c.cnic}`} back={{ href: '/customers', label: 'Customers' }}>
          </PageHeader>
        </div>
      </div>
      <Msg sp={sp} />
      <section id="pictures" className="card-pad flex flex-col gap-3">
        <h2>Pictures</h2>
        {can(user, 'customers.edit') ? (
          <form action={updatePictures} className="flex flex-col gap-3">
            <input type="hidden" name="id" value={id} />
            <div className="flex flex-wrap gap-x-10 gap-y-4">
              <PhotoInput current={photoUrl} hint="Shown on the customer page and printed on the Application form." />
              <PhotoInput current={cnicUrl} name="cnic_photo" label="CNIC picture" removeName="remove_cnic_photo" maxPx={1200} wide hint="Printed in the CNIC box of the Membership form." />
            </div>
            <button className="btn btn-primary self-start">Save pictures</button>
          </form>
        ) : (
          <div className="flex gap-4">
            {photoUrl ? <img src={photoUrl} alt="Profile picture" className="w-[88px] h-[104px] rounded-xl object-cover border border-[#D0D5DD]" /> : <span className="muted text-sm">No profile picture</span>}
            {cnicUrl && <img src={cnicUrl} alt="CNIC picture" className="w-[150px] h-[96px] rounded-xl object-contain border border-[#D0D5DD]" />}
          </div>
        )}
      </section>
      {can(user, 'customers.edit') && (
        <details className="card-pad" open={!!sp.edit}>
          <summary className="cursor-pointer font-semibold">Edit customer details</summary>
          <form action={updateCustomer} className="flex flex-col gap-4 mt-4">
            <input type="hidden" name="id" value={id} />
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <label className="label">Name *<input name="name" className="input" defaultValue={String(c.name ?? '')} required /></label>
              <label className="label">Father / husband name<input name="father_name" className="input" defaultValue={String(c.father_name ?? '')} /></label>
              <label className="label">CNIC *<CnicInput name="cnic" defaultValue={String(c.cnic ?? '')} required /></label>
              <label className="label">Gender<select name="gender" className="input" defaultValue={String(c.gender ?? 'Male')}><option>Male</option><option>Female</option></select></label>
              <label className="label">Age<input name="age" className="input" inputMode="numeric" defaultValue={c.age ? String(c.age) : ''} /></label>
              <label className="label">Contact 1 *<input name="phone1" className="input" defaultValue={String(c.phone1 ?? '')} required /></label>
              <label className="label">Contact 2<input name="phone2" className="input" defaultValue={String(c.phone2 ?? '')} /></label>
              <label className="label">Address *<input name="address" className="input" defaultValue={String(c.address ?? '')} required /></label>
              <label className="label">Address 2<input name="address2" className="input" defaultValue={String(c.address2 ?? '')} /></label>
              <label className="label">Next of kin<input name="kin_name" className="input" defaultValue={String(c.kin_name ?? '')} /></label>
              <label className="label">Kin father name<input name="kin_father" className="input" defaultValue={String(c.kin_father ?? '')} /></label>
              <label className="label">Kin relation<input name="kin_relation" className="input" defaultValue={String(c.kin_relation ?? '')} /></label>
              <label className="label">Kin CNIC<CnicInput name="kin_cnic" defaultValue={String(c.kin_cnic ?? '')} optional /></label>
              <label className="label">Kin contact<input name="kin_phone" className="input" defaultValue={String(c.kin_phone ?? '')} /></label>
            </div>
            <label className="flex gap-2 items-center text-sm"><input type="checkbox" name="rename_accounts" defaultChecked className="w-4 h-4 accent-brand" />If the name changes, rename this customer’s file accounts too (their history stays)</label>
            <button className="btn btn-primary self-start">Save customer</button>
          </form>
        </details>
      )}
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
