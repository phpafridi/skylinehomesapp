'use client';
import { useEffect, useState } from 'react';
import { ACRE_SQFT, MARLA_PRESETS, UNIT_LABEL, areaText, fromMarla, kanalMarlaText, measuresText, toMarla, type AreaUnit, type Measures } from '@/lib/units';

export type LandUse = { name: string; kind: 'AMENITY' | 'ROAD' | 'WASTAGE' | 'OTHER'; area: string; unit?: AreaUnit; notes?: string; purchaseId?: number | null };
export const KIND_LABEL: Record<LandUse['kind'], string> = { AMENITY: 'Amenity (masjid, park …)', ROAD: 'Roads & streets', WASTAGE: 'Wastage', OTHER: 'Other' };
export const DEFAULT_USES: LandUse[] = [
  { name: 'Masjid', kind: 'AMENITY', area: '', unit: 'MARLA' },
  { name: 'Park', kind: 'AMENITY', area: '', unit: 'KANAL' },
  { name: 'Roads & streets', kind: 'ROAD', area: '', unit: 'KANAL' },
  { name: 'Wastage', kind: 'WASTAGE', area: '', unit: 'KANAL' },
];
const UNITS: AreaUnit[] = ['KANAL', 'MARLA', 'ACRE', 'SQFT'];

const num = (s: string | number) => parseFloat(String(s).replace(/,/g, '')) || 0;
const f = (x: number, d = 2) => x.toLocaleString('en-US', { maximumFractionDigits: d });

export type LandInitial = { marlaSqft: number; kanalMarla: number; landValue: string; landUnit: AreaUnit; landCost: string; uses: LandUse[] };

/**
 * Land profile: the measures (sq ft in a Marla, Marla in a Kanal), the total land, the land cost and what the land
 * is used for besides plots, each in any unit, with the breakdown worked out live.
 * Sends: marla_sqft, kanal_marla, land_value, land_unit, land_cost, uses (JSON).
 * `show` picks the parts to display (the setup wizard shows them on different steps; hidden parts still send their values).
 */
export default function LandUses({ initial, plotsMarla, plotCount, show = 'all', onChange, fixedLand }: {
  initial: LandInitial; plotsMarla: number; plotCount: number;
  show?: 'all' | 'measures' | 'uses' | 'none'; onChange?: (x: { totalMarla: number; measures: Measures }) => void;
  /** total land and cost come from land purchases: shown, not typed */
  fixedLand?: { purchases: { area_value: number; area_unit: AreaUnit; cost: number }[] };
}) {
  const [marlaSqft, setMarlaSqft] = useState(String(initial.marlaSqft));
  const [kanalMarla, setKanalMarla] = useState(String(initial.kanalMarla));
  const [landValue, setLandValue] = useState(initial.landValue);
  const [landUnit, setLandUnit] = useState<AreaUnit>(initial.landUnit);
  const [landCost, setLandCost] = useState(initial.landCost);
  const [rows, setRows] = useState<LandUse[]>(initial.uses.length ? initial.uses : DEFAULT_USES);
  const m: Measures = { marlaSqft: num(marlaSqft) || 225, kanalMarla: num(kanalMarla) || 20 };
  const totalMarla = fixedLand ? fixedLand.purchases.reduce((a, x) => a + toMarla(Number(x.area_value), x.area_unit, m), 0) : toMarla(num(landValue), landUnit, m);
  const usesMarla = rows.reduce((a, r) => a + toMarla(num(r.area), r.unit || 'KANAL', m), 0);
  const left = totalMarla - plotsMarla - usesMarla;
  const cost = fixedLand ? fixedLand.purchases.reduce((a, x) => a + Number(x.cost), 0) : num(landCost);
  const preset = MARLA_PRESETS.some((p) => p.sqft === num(marlaSqft)) ? String(num(marlaSqft)) : 'custom';
  const set = (i: number, patch: Partial<LandUse>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const pct = (x: number) => (totalMarla > 0 ? `${f((x / totalMarla) * 100, 1)}%` : '');

  useEffect(() => { onChange?.({ totalMarla, measures: m }); }, [totalMarla, m.marlaSqft, m.kanalMarla]); // eslint-disable-line react-hooks/exhaustive-deps

  const showMeasures = show === 'all' || show === 'measures';
  const showUses = show === 'all' || show === 'uses';
  return (
    <div className="flex flex-col gap-4">
      <input type="hidden" name="marla_sqft" value={marlaSqft} />
      <input type="hidden" name="kanal_marla" value={kanalMarla} />
      <input type="hidden" name="land_value" value={landValue} />
      <input type="hidden" name="land_unit" value={landUnit} />
      <input type="hidden" name="land_cost" value={landCost} />
      <input type="hidden" name="uses" value={JSON.stringify(rows.filter((r) => r.name.trim()).map((r) => ({ ...r, unit: r.unit || 'KANAL' })))} />

      {showMeasures && (
        <div className="flex flex-col gap-3">
          <div className="grid sm:grid-cols-[1.4fr_1fr] gap-3">
            <label className="label">1 Marla =
              <span className="flex gap-2">
                <select className="input" value={preset} onChange={(e) => e.target.value !== 'custom' && setMarlaSqft(e.target.value)} aria-label="Marla size">
                  {MARLA_PRESETS.map((p) => <option key={p.sqft} value={p.sqft}>{p.label}</option>)}
                  <option value="custom">Other…</option>
                </select>
                <input className="input w-28" value={marlaSqft} onChange={(e) => setMarlaSqft(e.target.value)} inputMode="decimal" aria-label="Square feet in one Marla" />
                <span className="self-center text-sm muted whitespace-nowrap">sq ft</span>
              </span>
            </label>
            <label className="label">1 Kanal =
              <span className="flex gap-2"><input className="input" value={kanalMarla} onChange={(e) => setKanalMarla(e.target.value)} inputMode="decimal" aria-label="Marla in one Kanal" /><span className="self-center text-sm muted">Marla</span></span>
            </label>
          </div>
          <p className="text-xs muted">{measuresText(m)} · 1 acre = {f(ACRE_SQFT)} sq ft. All areas below use these measures.</p>
          {fixedLand ? (
            <div className="grid sm:grid-cols-[1.4fr_1fr] gap-3">
              <div className="label">Total land<span className="input flex items-center bg-[#F6F7F9] font-semibold">{kanalMarlaText(totalMarla, m)}</span>
                <span className="text-xs font-normal muted">= {areaText(totalMarla, m)} · from {fixedLand.purchases.length} purchase{fixedLand.purchases.length === 1 ? '' : 's'} below</span></div>
              <div className="label">Land cost (all purchases)<span className="input flex items-center bg-[#F6F7F9] font-semibold">Rs {f(cost, 0)}</span></div>
            </div>
          ) : (
          <div className="grid sm:grid-cols-[1.4fr_1fr] gap-3">
            <label className="label">Total land
              <span className="flex gap-2">
                <input className="input" value={landValue} onChange={(e) => setLandValue(e.target.value)} inputMode="decimal" aria-label="Total land" placeholder="e.g. 500" />
                <select className="input w-32" value={landUnit} onChange={(e) => setLandUnit(e.target.value as AreaUnit)} aria-label="Total land unit">{UNITS.map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}</select>
              </span>
              {totalMarla > 0 && <span className="text-xs font-normal muted">= {areaText(totalMarla, m)}</span>}
            </label>
            <label className="label">Land cost (Rs)<input className="input" value={landCost} onChange={(e) => setLandCost(e.target.value)} inputMode="numeric" placeholder="e.g. 250000000" /></label>
          </div>
          )}
        </div>
      )}

      {showUses && (
        <>
          <div className="overflow-x-auto">
            <table className="tbl min-w-[640px]">
              <thead><tr><th>Used for</th><th>Kind</th><th className="num">Area</th><th>Unit</th><th>Notes</th><th></th></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    <td><input className="input-sm w-full" value={r.name} onChange={(e) => set(i, { name: e.target.value })} aria-label="Land use name" placeholder="e.g. Graveyard" /></td>
                    <td><select className="input-sm" value={r.kind} onChange={(e) => set(i, { kind: e.target.value as LandUse['kind'] })} aria-label="Land use kind">{Object.entries(KIND_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></td>
                    <td><input className="input-sm w-24 text-right" value={r.area} onChange={(e) => set(i, { area: e.target.value })} inputMode="decimal" aria-label={`${r.name || 'Land use'} area`} placeholder="0" /></td>
                    <td>
                      <select className="input-sm" value={r.unit || 'KANAL'} onChange={(e) => set(i, { unit: e.target.value as AreaUnit })} aria-label={`${r.name || 'Land use'} unit`}>{UNITS.map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}</select>
                      {num(r.area) > 0 && (r.unit || 'KANAL') !== 'MARLA' && <div className="text-[11px] muted mt-0.5">= {kanalMarlaText(toMarla(num(r.area), r.unit || 'KANAL', m), m)}</div>}
                    </td>
                    <td><input className="input-sm w-full" value={r.notes || ''} onChange={(e) => set(i, { notes: e.target.value })} aria-label="Notes" /></td>
                    <td><button type="button" className="btn btn-sm" aria-label="Remove row" onClick={() => setRows(rows.filter((_, j) => j !== i))}>×</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" className="btn btn-sm border-dashed self-start" onClick={() => setRows([...rows, { name: '', kind: 'AMENITY', area: '', unit: 'KANAL' }])}>+ Add land use</button>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
            <div className="rounded-xl bg-[#F6F7F9] p-3"><div className="text-xs muted">Total land</div><b>{kanalMarlaText(totalMarla, m)}</b><div className="text-xs muted">{f(fromMarla(totalMarla, 'ACRE', m))} acre</div></div>
            <div className="rounded-xl bg-[#F6F7F9] p-3"><div className="text-xs muted">Plots ({plotCount})</div><b>{kanalMarlaText(plotsMarla, m)}</b><div className="text-xs muted">{pct(plotsMarla)}</div></div>
            <div className="rounded-xl bg-[#F6F7F9] p-3"><div className="text-xs muted">Masjid, park, roads, wastage …</div><b>{kanalMarlaText(usesMarla, m)}</b><div className="text-xs muted">{pct(usesMarla)}</div></div>
            <div className={`rounded-xl p-3 ${left < -0.01 ? 'bg-[#FEF3F2] text-[#B42318]' : 'bg-[#F6F7F9]'}`}><div className="text-xs muted">{left < -0.01 ? 'More than the total land!' : 'Not yet planned'}</div><b>{kanalMarlaText(left, m)}</b><div className="text-xs muted">{pct(left)}</div></div>
          </div>
          {cost > 0 && totalMarla > 0 && (
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
              <div className="rounded-xl border border-[#E4E7EC] p-3"><div className="text-xs muted">Land cost per Kanal</div><b>Rs {f(cost / (totalMarla / m.kanalMarla), 0)}</b></div>
              <div className="rounded-xl border border-[#E4E7EC] p-3"><div className="text-xs muted">Per Marla of land</div><b>Rs {f(cost / totalMarla, 0)}</b></div>
              <div className="rounded-xl border border-[#E4E7EC] p-3"><div className="text-xs muted">Per sellable Marla (plots only)</div><b>Rs {plotsMarla ? f(cost / plotsMarla, 0) : '—'}</b></div>
              <div className="rounded-xl border border-[#E4E7EC] p-3"><div className="text-xs muted">Per plot (average) · per sq ft</div><b>Rs {plotCount ? f(cost / plotCount, 0) : '—'}</b><div className="text-xs muted">Rs {f(cost / (totalMarla * m.marlaSqft))} / sq ft</div></div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
