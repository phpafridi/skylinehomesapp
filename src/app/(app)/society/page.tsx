import Link from 'next/link';
import { redirect } from 'next/navigation';
import { can, canAny, requireUser } from '@/lib/auth';
import { q } from '@/lib/db';
import { purchases } from '@/lib/land';
import { currentProject } from '@/lib/project';
import { accountOptions, cashCode } from '@/lib/suggest-server';
import { fdate, money, todayIso } from '@/lib/format';
import { UNIT_LABEL, areaText, kanalMarlaText, toMarla, type AreaUnit, type Measures } from '@/lib/units';
import { Msg, PageHeader } from '@/components/ui';
import LandUses, { type LandUse } from '@/components/LandUses';
import PurchaseForm from './PurchaseForm';
import { addLandPurchase, deleteLandPurchase, saveLandProfile, updateLandPurchase } from './actions';

const UNITS: AreaUnit[] = ['KANAL', 'MARLA', 'ACRE', 'SQFT'];

export default async function SocietyProfile({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const user = await requireUser();
  if (!canAny(user, 'settings.manage', 'reports.view')) redirect('/no-access');
  const p = await currentProject();
  if (!p) redirect('/setup');
  const sp = await searchParams;
  const edit = can(user, 'settings.manage');
  const m: Measures = { marlaSqft: Number(p.marla_sqft) || 225, kanalMarla: Number(p.kanal_marla) || 20 };
  const [list, uses, plotArea, stat, cats, blocks, accounts, cash] = await Promise.all([
    purchases(p.id),
    q<{ name: string; kind: LandUse['kind']; area_kanal: number; area_value: number | null; area_unit: AreaUnit; notes: string | null; purchase_id: number | null }>(
      'SELECT name, kind, area_kanal, area_value, area_unit, notes, purchase_id FROM project_land_uses WHERE project_id = ? ORDER BY id', [p.id]),
    q<{ marla: number; cnt: number }>('SELECT COALESCE(SUM(pc.size_marla), 0) AS marla, COUNT(*) AS cnt FROM plots pl JOIN plot_categories pc ON pc.id = pl.category_id WHERE pl.project_id = ?', [p.id]),
    q<{ sold: number; left_: number }>("SELECT SUM(status = 'SOLD') AS sold, SUM(status = 'AVAILABLE') AS left_ FROM plots WHERE project_id = ?", [p.id]),
    q<{ id: number; name: string; size: number }>('SELECT id, name, size_marla AS size FROM plot_categories WHERE project_id = ? ORDER BY size_marla', [p.id]),
    q<{ id: number; name: string; phase: string }>('SELECT id, name, phase FROM blocks WHERE project_id = ? ORDER BY phase, name', [p.id]),
    edit ? accountOptions() : Promise.resolve([]),
    edit ? cashCode() : Promise.resolve(null),
  ]);
  const totalMarla = list.reduce((a, x) => a + toMarla(Number(x.area_value), x.area_unit, m), 0);
  const totalCost = list.reduce((a, x) => a + Number(x.cost), 0);
  const plotsMarla = Number(plotArea[0]?.marla || 0);
  const plotCount = Number(plotArea[0]?.cnt || 0);
  return (
    <>
      <PageHeader title="Society profile" sub={`${p.name} · land, its purchases and how it is used`}>
        <Link href="/reports?r=inventory" className="btn btn-sm">Plot inventory report</Link>
      </PageHeader>
      <Msg sp={sp} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card-pad !p-4"><div className="text-xs muted">Total land</div><b className="text-lg">{kanalMarlaText(totalMarla, m)}</b><div className="text-xs muted">{areaText(totalMarla, m).split(' · ').slice(1).join(' · ')}</div></div>
        <div className="card-pad !p-4"><div className="text-xs muted">Land cost ({list.length} purchase{list.length === 1 ? '' : 's'})</div><b className="text-lg">{money(totalCost)}</b><div className="text-xs muted">{totalMarla ? `Rs ${Math.round(totalCost / (totalMarla / m.kanalMarla)).toLocaleString('en-US')} per Kanal on average` : ''}</div></div>
        <div className="card-pad !p-4"><div className="text-xs muted">Plots</div><b className="text-lg">{plotCount}</b><div className="text-xs muted">{kanalMarlaText(plotsMarla, m)} · {Number(stat[0]?.sold || 0)} sold · {Number(stat[0]?.left_ || 0)} left</div></div>
        <div className="card-pad !p-4"><div className="text-xs muted">Measures</div><b className="text-lg">1 Marla = {m.marlaSqft} sq ft</b><div className="text-xs muted">1 Kanal = {m.kanalMarla} Marla</div></div>
      </div>

      <section className="card overflow-hidden">
        <div className="p-4 flex flex-wrap justify-between items-center gap-3"><div><h2>Land purchases</h2><p className="text-sm muted">Every piece of land bought, at its own price. Total land and land cost are their sum.</p></div></div>
        <div className="overflow-x-auto">
          <table className="tbl min-w-[1000px]">
            <thead><tr><th>Date</th><th>Purchase</th><th>Area</th><th className="num">Price paid</th><th className="num">Per Kanal</th><th className="num">Plots added</th><th>Seller</th><th></th></tr></thead>
            <tbody>
              {list.map((x) => {
                const marla = toMarla(Number(x.area_value), x.area_unit, m);
                return (
                  <tr key={x.id}>
                    <td className="whitespace-nowrap">{fdate(x.purchase_date)}</td>
                    <td><b>{x.title}</b>{x.notes && <div className="text-xs muted">{x.notes}</div>}{x.voucher_id && <div><Link href={`/print/voucher/${x.voucher_id}`} target="_blank" className="link text-xs">voucher</Link></div>}</td>
                    <td className="whitespace-nowrap">{Number(x.area_value).toLocaleString('en-US')} {UNIT_LABEL[x.area_unit]}{x.area_unit !== 'KANAL' && <div className="text-xs muted">{kanalMarlaText(marla, m)}</div>}</td>
                    <td className="num">{money(x.cost)}</td>
                    <td className="num">{marla ? money(Math.round(Number(x.cost) / (marla / m.kanalMarla))) : '—'}</td>
                    <td className="num">{Number(x.plots) || (x.title === 'Original land' ? '—' : 0)}</td>
                    <td>{x.seller || '—'}</td>
                    <td className="whitespace-nowrap">
                      {edit && (
                        <details className="relative inline-block">
                          <summary className="btn btn-sm list-none">Edit</summary>
                          <div className="absolute right-0 z-10 mt-1 w-[420px] card p-4 shadow-lg flex flex-col gap-3">
                            <form action={updateLandPurchase} className="grid grid-cols-2 gap-2">
                              <input type="hidden" name="id" value={x.id} />
                              <label className="label">Date<input type="date" name="date" className="input-sm" defaultValue={x.purchase_date} /></label>
                              <label className="label">Name<input name="title" className="input-sm" defaultValue={x.title} /></label>
                              <label className="label">Area<input name="area_value" className="input-sm" defaultValue={Number(x.area_value)} /></label>
                              <label className="label">Unit<select name="area_unit" className="input-sm" defaultValue={x.area_unit}>{UNITS.map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}</select></label>
                              <label className="label">Price paid<input name="cost" className="input-sm" defaultValue={Number(x.cost)} /></label>
                              <label className="label">Seller<input name="seller" className="input-sm" defaultValue={x.seller || ''} /></label>
                              <label className="label col-span-2">Notes<input name="notes" className="input-sm" defaultValue={x.notes || ''} /></label>
                              <button className="btn btn-primary btn-sm col-span-2">Save</button>
                            </form>
                            {list.length > 1 && <form action={deleteLandPurchase}><input type="hidden" name="id" value={x.id} /><button className="btn btn-danger btn-sm w-full">Delete this purchase</button></form>}
                          </div>
                        </details>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr className="font-bold border-t-2 border-[#101828]"><td className="px-3 py-3" colSpan={2}>Total</td><td className="px-3">{kanalMarlaText(totalMarla, m)}</td><td className="num px-3">{money(totalCost)}</td><td className="num px-3">{totalMarla ? money(Math.round(totalCost / (totalMarla / m.kanalMarla))) : '—'}</td><td colSpan={3}></td></tr></tfoot>
          </table>
        </div>
      </section>

      {edit && (
        <details id="buy" className="card-pad" open={!!sp.err && /area|price|purchase|block|plot|date|name/i.test(sp.err)}>
          <summary className="cursor-pointer font-bold text-[15px]">+ Buy more land</summary>
          <p className="text-sm muted mt-1 mb-4">Record land bought later, at its own price. You can add its new plots (into an existing or a new block) and its roads and wastage in the same step.</p>
          <PurchaseForm action={addLandPurchase} measures={m} cats={cats.map((c) => ({ ...c, size: Number(c.size) }))} blocks={blocks} totalMarla={totalMarla} plotCount={plotCount}
            number={list.length + 1} today={todayIso()} accounts={accounts} cashCode={cash} canEdit={can(user, 'acc.vouchers')} />
        </details>
      )}

      <form id="land" action={saveLandProfile} className="card-pad flex flex-col gap-4">
        <div><h2>Land profile</h2><p className="text-sm muted">Your measures and what the land is used for: plots, masjid, park, roads, wastage. Enter each area in Kanal, Marla, Acre or Sq ft. Plot area comes from the plots and their sizes.</p></div>
        <LandUses
          initial={{
            marlaSqft: m.marlaSqft, kanalMarla: m.kanalMarla, landValue: String(Number(p.land_area_value ?? p.total_area_kanal)), landUnit: (p.land_area_unit || 'KANAL') as AreaUnit,
            landCost: Number(p.land_cost) ? String(Number(p.land_cost)) : '',
            uses: uses.map((u) => ({ name: u.name, kind: u.kind, area: String(Number(u.area_value ?? u.area_kanal)), unit: u.area_unit || 'KANAL', notes: u.notes || '', purchaseId: u.purchase_id })),
          }}
          plotsMarla={plotsMarla} plotCount={plotCount} fixedLand={list.length ? { purchases: list.map((x) => ({ area_value: Number(x.area_value), area_unit: x.area_unit, cost: Number(x.cost) })) } : undefined} />
        {edit && <button className="btn btn-primary self-start">Save land profile</button>}
      </form>
    </>
  );
}
