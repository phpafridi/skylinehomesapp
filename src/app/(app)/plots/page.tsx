import Link from 'next/link';
import { can, requireUser } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { currentProject } from '@/lib/project';
import { money } from '@/lib/format';
import { Badge, Msg, PageHeader } from '@/components/ui';
import { addPlots, cancelReservation, deletePlot, extendReservation, reservePlot, setPlotBlocked, updatePlot } from './actions';
import { addDays, todayIso } from '@/lib/format';
import CnicInput from '@/components/CnicInput';

type SP = { block?: string; cat?: string; type?: string; feat?: string; status?: string; sel?: string; err?: string; ok?: string };
type P = { id: number; plot_no: string; street: string | null; type: string; status: string; block_id: number; category_id: number; feature_id: number | null; cat: string; feature: string | null; charge_pct: number | null; base_price: number; dev: number;
  res_id: number | null; res_name: string | null; res_cnic: string | null; res_phone: string | null; res_until: string | null; res_token: number | null; res_notes: string | null; res_by: string | null };

const TILE: Record<string, string> = {
  AVAILABLE: 'bg-brand-soft text-brand',
  BOOKED: 'bg-[#FEF0C7] text-[#93370D]',
  SOLD: 'bg-[#1E3A8A] text-white',
  BLOCKED: 'bg-[#EAECF0] text-[#475467] line-through',
  RESERVED: 'bg-[#EBE9FE] text-[#5925DC]',
};

export default async function Plots({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser('plots.view');
  const project = await currentProject();
  if (!project) return <div className="card-pad">No project yet.</div>;
  const sp = await searchParams;
  const [blocks, cats, feats] = await Promise.all([
    q<{ id: number; phase: string; name: string; n: number }>('SELECT b.*, (SELECT COUNT(*) FROM plots p WHERE p.block_id = b.id) AS n FROM blocks b WHERE b.project_id = ? ORDER BY b.phase, b.name', [project.id]),
    q<{ id: number; name: string }>('SELECT id, name FROM plot_categories WHERE project_id = ? ORDER BY size_marla', [project.id]),
    q<{ id: number; name: string; charge_pct: number }>('SELECT * FROM plot_features WHERE project_id = ? ORDER BY charge_pct, id', [project.id]),
  ]);
  // open the first block that actually has plots (an empty block first in the list showed "No plots match")
  const blockId = (blocks.find((b) => b.id === Number(sp.block)) || blocks.find((b) => Number(b.n) > 0) || blocks[0])?.id || 0;
  const where = ['p.block_id = ?'];
  const params: (string | number)[] = [blockId];
  if (sp.cat) { where.push('p.category_id = ?'); params.push(Number(sp.cat)); }
  if (sp.type) { where.push('p.type = ?'); params.push(sp.type); }
  if (sp.feat) { where.push('p.feature_id = ?'); params.push(Number(sp.feat)); }
  const plots = await q<P>(
    `SELECT p.*, pc.name AS cat, pc.base_price, pc.development_charges AS dev, f.name AS feature, f.charge_pct,
            r.id AS res_id, r.name AS res_name, r.cnic AS res_cnic, r.phone AS res_phone, DATE_FORMAT(r.reserved_until, '%Y-%m-%d') AS res_until,
            r.token_amount AS res_token, r.notes AS res_notes, r.created_by_name AS res_by
       FROM plots p JOIN plot_categories pc ON pc.id = p.category_id LEFT JOIN plot_features f ON f.id = p.feature_id
       LEFT JOIN plot_reservations r ON r.id = (SELECT MAX(x.id) FROM plot_reservations x WHERE x.plot_id = p.id AND x.status = 'ACTIVE' AND x.reserved_until >= CURDATE())
      WHERE ${where.join(' AND ')} ORDER BY CAST(p.plot_no AS UNSIGNED), p.plot_no`,
    params,
  );
  // an available plot with a running reservation shows as Reserved
  for (const p of plots) if (p.status === 'AVAILABLE' && p.res_id) p.status = 'RESERVED';
  const counts = { AVAILABLE: 0, RESERVED: 0, BOOKED: 0, SOLD: 0, BLOCKED: 0 } as Record<string, number>;
  plots.forEach((p) => counts[p.status]++);
  const shown = sp.status ? plots.filter((p) => p.status === sp.status) : plots;
  const sel = plots.find((p) => p.id === Number(sp.sel)) || null;
  const booking = sel && sel.status !== 'AVAILABLE' && sel.status !== 'BLOCKED' && sel.status !== 'RESERVED'
    ? await one<{ id: number; reg_no: string; cust: string }>("SELECT b.id, b.reg_no, cu.name AS cust FROM bookings b JOIN customers cu ON cu.id = b.customer_id WHERE b.plot_id = ? AND b.status IN ('PENDING','APPROVED') ORDER BY b.id DESC LIMIT 1", [sel.id])
    : null;
  const qs = (extra: Record<string, string | number | undefined>) => {
    const o = { block: blockId, cat: sp.cat, type: sp.type, feat: sp.feat, status: sp.status, ...extra };
    return '/plots?' + new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && v !== 0).map(([k, v]) => [k, String(v)])).toString();
  };
  const back = qs({ sel: sel?.id });
  const manage = can(user, 'plots.manage');
  const price = sel ? Number(sel.base_price) * (1 + Number(sel.charge_pct || 0) / 100) + Number(sel.dev) : 0;

  return (
    <>
      <PageHeader title="Plots" sub="Click a plot to see details, edit it or book it." />
      <Msg sp={sp} />
      <form className="flex flex-wrap gap-2" autoComplete="off" key={qs({})}>
        <select name="block" defaultValue={blockId} className="input h-10 w-auto" aria-label="Block">{blocks.map((b) => <option key={b.id} value={b.id}>Phase {b.phase} · {b.name} ({Number(b.n)} plots)</option>)}</select>
        <select name="cat" defaultValue={sp.cat || ''} className="input h-10 w-auto" aria-label="Size"><option value="">All sizes</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select name="type" defaultValue={sp.type || ''} className="input h-10 w-auto" aria-label="Type"><option value="">Residential + Commercial</option><option value="RESIDENTIAL">Residential</option><option value="COMMERCIAL">Commercial</option></select>
        <select name="feat" defaultValue={sp.feat || ''} className="input h-10 w-auto" aria-label="Feature"><option value="">All features</option>{feats.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select>
        <button className="btn h-10">Filter</button>
      </form>
      <div className="flex flex-wrap gap-2">
        <Link href={qs({ status: undefined })} className={`pill ${!sp.status ? 'pill-on' : ''}`}>All <span className="text-xs opacity-80">{plots.length}</span></Link>
        {(['AVAILABLE', 'RESERVED', 'BOOKED', 'SOLD', 'BLOCKED'] as const).map((s) => (
          <Link key={s} href={qs({ status: s })} className={`pill ${sp.status === s ? 'pill-on' : ''}`}>{s === 'BLOCKED' ? 'On hold' : s.charAt(0) + s.slice(1).toLowerCase()} <span className="text-xs opacity-80">{counts[s]}</span></Link>
        ))}
      </div>

      <div className="flex flex-wrap gap-5 items-start">
        <section className="card-pad basis-[480px] grow-[2] min-w-0 flex flex-col gap-3">
          <div className="flex flex-wrap gap-4 text-xs text-[#344054]">
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-brand-soft border border-brand" />Available</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-[#EBE9FE] border border-[#7A5AF8]" />Reserved for someone</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-[#FEF0C7] border border-[#B54708]" />Booked (awaiting approval)</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-[#1E3A8A]" />Sold</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded border-2 border-dashed border-[#344054]" />Has a feature (corner etc.)</span>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(54px,1fr))] gap-1.5">
            {shown.map((p) => (
              <Link
                key={p.id}
                href={qs({ sel: p.id })}
                scroll={false}
                title={`Plot ${p.plot_no} · ${p.cat} · ${p.status === 'RESERVED' ? `reserved for ${p.res_name} until ${p.res_until}` : p.status}`}
                className={`h-11 rounded-lg text-[13px] font-semibold flex items-center justify-center ${TILE[p.status]} ${p.charge_pct && Number(p.charge_pct) > 0 ? 'border-2 border-dashed border-[#344054]' : 'border border-transparent'} ${sel?.id === p.id ? 'outline outline-[3px] outline-[#F79009] outline-offset-1' : ''}`}
              >
                {p.plot_no}
              </Link>
            ))}
          </div>
          {shown.length === 0 && <p className="muted text-sm">No plots match.</p>}
        </section>

        <aside className="basis-[300px] grow min-w-0 flex flex-col gap-4">
          {sel ? (
            <section className="card-pad flex flex-col gap-3">
              <div className="flex justify-between items-center"><h2 className="text-lg font-bold">Plot {sel.plot_no}</h2><Badge s={sel.status === 'RESERVED' ? 'PENDING' : sel.status} label={sel.status === 'BLOCKED' ? 'On hold' : sel.status === 'RESERVED' ? 'Reserved' : undefined} /></div>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div><div className="text-xs muted">Size</div><b>{sel.cat}</b></div>
                <div><div className="text-xs muted">Type</div><b>{sel.type === 'COMMERCIAL' ? 'Commercial' : 'Residential'}</b></div>
                <div><div className="text-xs muted">Feature</div><b>{sel.feature || 'Standard'}</b></div>
                <div><div className="text-xs muted">Street</div><b>{sel.street || '—'}</b></div>
              </div>
              <div className="rounded-xl bg-[#F6F7F9] p-3 text-sm flex flex-col gap-1">
                <div className="flex justify-between"><span className="muted">Base price</span><span>{money(sel.base_price)}</span></div>
                <div className="flex justify-between"><span className="muted">Feature charge</span><span>{Number(sel.charge_pct) ? money(Number(sel.base_price) * Number(sel.charge_pct) / 100) : '—'}</span></div>
                <div className="flex justify-between"><span className="muted">Development</span><span>{money(sel.dev)}</span></div>
                <div className="flex justify-between font-bold border-t border-[#E4E7EC] pt-1.5"><span>Total</span><span>{money(price)}</span></div>
              </div>
              {sel.status === 'RESERVED' && (
                <div className="rounded-xl border-2 border-[#BDB4FE] bg-[#F4F3FF] p-3 flex flex-col gap-2 text-sm">
                  <div><b>Reserved for {sel.res_name}</b> until <b>{sel.res_until}</b></div>
                  <div className="text-xs text-[#475467]">{[sel.res_cnic, sel.res_phone].filter(Boolean).join(' · ')}{Number(sel.res_token) > 0 ? ` · token ${money(sel.res_token)}` : ''}{sel.res_notes ? ` · ${sel.res_notes}` : ''}<br />by {sel.res_by}</div>
                  {can(user, 'bookings.create') && <Link href={`/bookings/new?plot=${sel.id}&res=${sel.res_id}`} className="btn btn-primary">Book for {sel.res_name}</Link>}
                  {can(user, 'plots.reserve') && (
                    <div className="flex gap-2 flex-wrap">
                      <form action={extendReservation} className="flex gap-1.5 grow"><input type="hidden" name="id" value={sel.res_id!} /><input type="hidden" name="back" value={back} />
                        <input type="date" name="until" className="input-sm grow" defaultValue={addDays(sel.res_until!, 7)} min={todayIso()} aria-label="New reserved-until date" /><button className="btn btn-sm">Extend</button></form>
                      <form action={cancelReservation}><input type="hidden" name="id" value={sel.res_id!} /><input type="hidden" name="back" value={back} /><button className="btn btn-sm btn-danger">Cancel reservation</button></form>
                    </div>
                  )}
                </div>
              )}
              {sel.status === 'AVAILABLE' && can(user, 'bookings.create') && <Link href={`/bookings/new?plot=${sel.id}`} className="btn btn-primary">Book this plot</Link>}
              {sel.status === 'AVAILABLE' && can(user, 'plots.reserve') && (
                <details className="rounded-xl border border-[#E4E7EC] p-3">
                  <summary className="cursor-pointer text-sm font-semibold">Reserve for someone</summary>
                  <form action={reservePlot} className="flex flex-col gap-2.5 mt-3">
                    <input type="hidden" name="plot_id" value={sel.id} /><input type="hidden" name="back" value={back} />
                    <label className="label">Reserved for *<input name="name" className="input" required placeholder="e.g. Salman Khan" /></label>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="label">CNIC<CnicInput name="cnic" placeholder="optional" optional /></label>
                      <label className="label">Phone<input name="phone" className="input" placeholder="optional" /></label>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="label">Until *<input type="date" name="until" className="input" defaultValue={addDays(todayIso(), 7)} min={todayIso()} required /></label>
                      <label className="label">Token (Rs)<input name="token" className="input" inputMode="numeric" placeholder="0" /></label>
                    </div>
                    <label className="label">Notes<input name="notes" className="input" placeholder="optional" /></label>
                    <button className="btn btn-primary btn-sm">Reserve plot</button>
                    <p className="text-xs muted">Only this person can book the plot until the date. After it, the plot is free again by itself.</p>
                  </form>
                </details>
              )}
              {booking && <Link href={`/bookings/${booking.id}`} className="btn">Open booking {booking.reg_no} · {booking.cust}</Link>}
              {manage && (sel.status === 'AVAILABLE' || sel.status === 'BLOCKED') && sel.status !== ('RESERVED' as string) && (
                <form action={setPlotBlocked}><input type="hidden" name="id" value={sel.id} /><input type="hidden" name="back" value={back} /><input type="hidden" name="to" value={sel.status === 'AVAILABLE' ? 'BLOCKED' : 'AVAILABLE'} />
                  <button className="btn btn-sm w-full">{sel.status === 'AVAILABLE' ? 'Put on hold (not for sale)' : 'Make available again'}</button>
                </form>
              )}
              {manage && (
                <details>
                  <summary className="link text-sm cursor-pointer">Edit plot</summary>
                  <form action={updatePlot} className="flex flex-col gap-3 mt-3">
                    <input type="hidden" name="id" value={sel.id} /><input type="hidden" name="back" value={back} />
                    <div className="grid grid-cols-2 gap-3">
                      <label className="label">Plot #<input name="plot_no" className="input" defaultValue={sel.plot_no} /></label>
                      <label className="label">Street<input name="street" className="input" defaultValue={sel.street || ''} /></label>
                    </div>
                    {sel.status === 'AVAILABLE' || sel.status === 'BLOCKED' || sel.status === 'RESERVED' ? (
                      <>
                        <label className="label">Block<select name="block_id" className="input" defaultValue={sel.block_id}>{blocks.map((b) => <option key={b.id} value={b.id}>{b.phase} · {b.name}</option>)}</select></label>
                        <label className="label">Size<select name="category_id" className="input" defaultValue={sel.category_id}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
                        <div className="grid grid-cols-2 gap-3">
                          <label className="label">Type<select name="type" className="input" defaultValue={sel.type}><option value="RESIDENTIAL">Residential</option><option value="COMMERCIAL">Commercial</option></select></label>
                          <label className="label">Feature<select name="feature_id" className="input" defaultValue={sel.feature_id ?? ''}><option value="">Standard</option>{feats.filter((f) => Number(f.charge_pct) > 0).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
                        </div>
                      </>
                    ) : <p className="text-xs muted">Size, type and feature are locked because this plot is booked.</p>}
                    <button className="btn btn-primary btn-sm">Save plot</button>
                  </form>
                  {(sel.status === 'AVAILABLE' || sel.status === 'BLOCKED') && (
                    <form action={deletePlot} className="mt-3 pt-3 border-t border-[#EAECF0] flex items-center gap-2">
                      <input type="hidden" name="id" value={sel.id} /><input type="hidden" name="back" value={qs({})} />
                      <label className="text-xs flex items-center gap-1.5 grow"><input type="checkbox" name="confirm" required />Delete plot {sel.plot_no} (never booked)</label>
                      <button className="btn btn-sm btn-danger">Delete</button>
                    </form>
                  )}
                </details>
              )}
            </section>
          ) : (
            <section className="card-pad text-sm muted">Select a plot to see its details.</section>
          )}
          {manage && (
            <details className="card-pad">
              <summary className="font-semibold cursor-pointer">+ Add more plots</summary>
              <form action={addPlots} className="flex flex-col gap-3 mt-3">
                <label className="label">Block<select name="block_id" className="input" defaultValue={blockId}>{blocks.map((b) => <option key={b.id} value={b.id}>{b.phase} · {b.name}</option>)}</select></label>
                <label className="label">Size<select name="category_id" className="input">{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="label">Type<select name="type" className="input"><option value="RESIDENTIAL">Residential</option><option value="COMMERCIAL">Commercial</option></select></label>
                  <label className="label">Feature<select name="feature_id" className="input"><option value="">Standard</option>{feats.filter((f) => Number(f.charge_pct) > 0).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <label className="label">Prefix<input name="prefix" className="input" placeholder="C-" /></label>
                  <label className="label">From #<input name="from" className="input" inputMode="numeric" required /></label>
                  <label className="label">To #<input name="to" className="input" inputMode="numeric" required /></label>
                </div>
                <button className="btn btn-primary btn-sm">Add plots</button>
              </form>
            </details>
          )}
        </aside>
      </div>
    </>
  );
}
