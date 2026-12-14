'use client';
import { useState } from 'react';
import EntryBox from '@/components/EntryBox';
import type { GslOpt } from '@/components/GslSearch';
import { paymentEntry } from '@/lib/suggest';
import { UNIT_LABEL, kanalMarlaText, toMarla, type AreaUnit, type Measures } from '@/lib/units';
import { KIND_LABEL, type LandUse } from '@/components/LandUses';

type Cat = { id: number; name: string; size: number };
type Block = { id: number; name: string; phase: string };
type PlotRow = { catId: string; count: string; block: string; type: string };
const UNITS: AreaUnit[] = ['KANAL', 'MARLA', 'ACRE', 'SQFT'];
const num = (s: string) => parseFloat(String(s).replace(/,/g, '')) || 0;
const f = (x: number, d = 0) => x.toLocaleString('en-US', { maximumFractionDigits: d });

/**
 * Buy more land: area and price, the plots it adds (into an existing or a new block) and its roads, wastage …
 * Sends: date, title, area_value, area_unit, cost, seller, notes, plots (JSON), uses (JSON), new_block_* and the entry.
 */
export default function PurchaseForm({ action, measures, cats, blocks, totalMarla, plotCount, number, today, accounts, cashCode, canEdit }: {
  action: (fd: FormData) => void | Promise<void>; measures: Measures; cats: Cat[]; blocks: Block[]; totalMarla: number; plotCount: number;
  number: number; today: string; accounts: GslOpt[]; cashCode: number | null; canEdit: boolean;
}) {
  const [value, setValue] = useState('');
  const [unit, setUnit] = useState<AreaUnit>('KANAL');
  const [cost, setCost] = useState('');
  const [plots, setPlots] = useState<PlotRow[]>([{ catId: String(cats[0]?.id ?? ''), count: '', block: String(blocks[0]?.id ?? 'new'), type: 'RESIDENTIAL' }]);
  const [uses, setUses] = useState<LandUse[]>([{ name: 'Roads & streets', kind: 'ROAD', area: '', unit: 'KANAL' }, { name: 'Wastage', kind: 'WASTAGE', area: '', unit: 'MARLA' }]);
  const [newBlock, setNewBlock] = useState({ phase: blocks[blocks.length - 1]?.phase || 'A', name: '', code: '' });
  const marla = toMarla(num(value), unit, measures);
  const kanal = marla / measures.kanalMarla;
  const price = num(cost);
  const addCount = plots.reduce((a, r) => a + Math.max(0, Math.round(num(r.count))), 0);
  const plotsMarla = plots.reduce((a, r) => a + Math.max(0, num(r.count)) * (cats.find((c) => String(c.id) === r.catId)?.size || 0), 0);
  const usesMarla = uses.reduce((a, u) => a + toMarla(num(u.area), u.unit || 'KANAL', measures), 0);
  const spare = marla - plotsMarla - usesMarla;
  const needsNewBlock = plots.some((r) => r.block === 'new' && num(r.count) > 0);
  const setP = (i: number, patch: Partial<PlotRow>) => setPlots(plots.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const setU = (i: number, patch: Partial<LandUse>) => setUses(uses.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const suggestion = paymentEntry({ amount: price, mode: 'CASH', cash: cashCode, bank: null, to: 1001001, label: `Land purchase ${number}${value ? ` · ${value} ${UNIT_LABEL[unit]}` : ''}` });

  return (
    <form action={action} className="flex flex-col gap-5">
      <input type="hidden" name="plots" value={JSON.stringify(plots.filter((r) => num(r.count) > 0))} />
      <input type="hidden" name="uses" value={JSON.stringify(uses.filter((u) => u.name.trim() && num(u.area) > 0))} />
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <label className="label">Date<input type="date" name="date" className="input" defaultValue={today} required /></label>
        <label className="label lg:col-span-1">Name<input name="title" className="input" defaultValue={`Land purchase ${number}`} required /></label>
        <label className="label">Seller<input name="seller" className="input" placeholder="optional" /></label>
        <label className="label">Notes<input name="notes" className="input" placeholder="e.g. khasra no." /></label>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <label className="label">Area bought
          <span className="flex gap-2">
            <input name="area_value" className="input" value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" required aria-label="Area bought" placeholder="e.g. 50" />
            <select name="area_unit" className="input w-28" value={unit} onChange={(e) => setUnit(e.target.value as AreaUnit)} aria-label="Area unit">{UNITS.map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}</select>
          </span>
          {marla > 0 && <span className="text-xs font-normal muted">= {kanalMarlaText(marla, measures)} · {f(marla * measures.marlaSqft)} sq ft</span>}
        </label>
        <label className="label">Price paid (Rs)<input name="cost" className="input" value={cost} onChange={(e) => setCost(e.target.value)} inputMode="numeric" required aria-label="Price paid" placeholder="e.g. 40000000" />
          {price > 0 && kanal > 0 && <span className="text-xs font-normal muted">= Rs {f(price / kanal)} per Kanal · Rs {f(price / marla)} per Marla</span>}
        </label>
        <div className="rounded-xl bg-[#F6F7F9] p-3 text-sm self-end">
          <div className="text-xs muted">After this purchase</div>
          <b>{kanalMarlaText(totalMarla + marla, measures)}</b> land · <b>{plotCount + addCount}</b> plots
          <div className="text-xs muted">now {kanalMarlaText(totalMarla, measures)} · {plotCount} plots</div>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="font-bold text-sm">New plots on this land <span className="font-normal muted">(optional, can also be added later in categories)</span></h3>
        {plots.map((r, i) => (
          <div key={i} className="flex flex-wrap gap-2 items-center">
            <select className="input-sm w-36" value={r.catId} onChange={(e) => setP(i, { catId: e.target.value })} aria-label="Plot size">{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            <input className="input-sm w-24 text-right" value={r.count} onChange={(e) => setP(i, { count: e.target.value })} inputMode="numeric" placeholder="0" aria-label="Number of new plots" />
            <span className="text-sm muted">plots in</span>
            <select className="input-sm w-48" value={r.block} onChange={(e) => setP(i, { block: e.target.value })} aria-label="Block for new plots">
              {blocks.map((b) => <option key={b.id} value={b.id}>{b.phase} · {b.name}</option>)}
              <option value="new">+ New block…</option>
            </select>
            <select className="input-sm w-36" value={r.type} onChange={(e) => setP(i, { type: e.target.value })} aria-label="Plot type"><option value="RESIDENTIAL">Residential</option><option value="COMMERCIAL">Commercial</option></select>
            {plots.length > 1 && <button type="button" className="btn btn-sm" aria-label="Remove row" onClick={() => setPlots(plots.filter((_, j) => j !== i))}>×</button>}
          </div>
        ))}
        <button type="button" className="btn btn-sm border-dashed self-start" onClick={() => setPlots([...plots, { catId: String(cats[0]?.id ?? ''), count: '', block: plots[plots.length - 1]?.block || String(blocks[0]?.id ?? 'new'), type: 'RESIDENTIAL' }])}>+ Another size</button>
        {needsNewBlock && (
          <div className="flex flex-wrap gap-2 items-end rounded-xl border border-dashed border-[#D0D5DD] p-3">
            <label className="label w-24">Phase<input name="new_block_phase" className="input-sm" value={newBlock.phase} onChange={(e) => setNewBlock({ ...newBlock, phase: e.target.value })} required /></label>
            <label className="label grow">New block name<input name="new_block_name" className="input-sm" value={newBlock.name} onChange={(e) => setNewBlock({ ...newBlock, name: e.target.value })} placeholder="e.g. Block C" required /></label>
            <label className="label w-24">Code<input name="new_block_code" className="input-sm uppercase" value={newBlock.code} onChange={(e) => setNewBlock({ ...newBlock, code: e.target.value })} placeholder="auto" /></label>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="font-bold text-sm">Roads, wastage … on this land <span className="font-normal muted">(optional)</span></h3>
        {uses.map((u, i) => (
          <div key={i} className="flex flex-wrap gap-2 items-center">
            <input className="input-sm w-44" value={u.name} onChange={(e) => setU(i, { name: e.target.value })} aria-label="Land use name" placeholder="e.g. Park" />
            <select className="input-sm w-48" value={u.kind} onChange={(e) => setU(i, { kind: e.target.value as LandUse['kind'] })} aria-label="Land use kind">{Object.entries(KIND_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <input className="input-sm w-24 text-right" value={u.area} onChange={(e) => setU(i, { area: e.target.value })} inputMode="decimal" placeholder="0" aria-label={`${u.name || 'Land use'} area`} />
            <select className="input-sm w-28" value={u.unit || 'KANAL'} onChange={(e) => setU(i, { unit: e.target.value as AreaUnit })} aria-label={`${u.name || 'Land use'} unit`}>{UNITS.map((x) => <option key={x} value={x}>{UNIT_LABEL[x]}</option>)}</select>
            <button type="button" className="btn btn-sm" aria-label="Remove row" onClick={() => setUses(uses.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
        <button type="button" className="btn btn-sm border-dashed self-start" onClick={() => setUses([...uses, { name: '', kind: 'AMENITY', area: '', unit: 'KANAL' }])}>+ Add land use</button>
        {marla > 0 && (
          <p className={`text-xs font-semibold ${spare < -0.01 ? 'text-[#B42318]' : 'text-[#475467]'}`}>
            This land: {kanalMarlaText(marla, measures)} · new plots {kanalMarlaText(plotsMarla, measures)} · roads/wastage {kanalMarlaText(usesMarla, measures)} · {spare < -0.01 ? `${kanalMarlaText(-spare, measures)} more than bought!` : `${kanalMarlaText(spare, measures)} not yet planned`}
          </p>
        )}
      </div>

      <EntryBox suggestion={suggestion} accounts={accounts} canEdit={canEdit} defaultPost={false} note="Dr Land, Cr Cash or Bank. Goes to Authenticate Vouchers." offNote="No voucher now. If you pay later, make it in Accounts → CPV or BPV (Dr Land)." />
      <button className="btn btn-primary self-start">Save land purchase</button>
    </form>
  );
}
