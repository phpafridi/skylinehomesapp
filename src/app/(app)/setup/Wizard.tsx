'use client';
import LandUses from '@/components/LandUses';
import { kanalMarlaText, type Measures } from '@/lib/units';

// "Block A" → A, "Commercial Avenue" → COM (same rule as the server)
const autoCode = (name: string, phase: string) => { const m = /^block\s+(.+)$/i.exec(name.trim()); return ((m ? m[1] : name.replace(/\s+/g, '').slice(0, 3)) || phase).replace(/[^A-Za-z0-9-]/g, '').toUpperCase().slice(0, 10) || 'X'; };
import ErrorFocus from '@/components/ErrorFocus';
import { useActionState, useMemo, useState } from 'react';
import { createProject } from './actions';
import { money } from '@/lib/format';

type Cat = { name: string; sizeMarla: string; count: string; type: 'RESIDENTIAL' | 'COMMERCIAL'; block: number; basePrice: string; dev: string };
const STEPS = [
  ['Project', 'Name & prefix'],
  ['Land & plots', 'Area, plots, blocks'],
  ['Categories', 'Plot sizes & prices'],
  ['Features & land', 'Corner, masjid, park…'],
] as const;

export default function Wizard({ first }: { first: boolean }) {
  const [step, setStep] = useState(0);
  const [state, action, pending] = useActionState(createProject, { error: '' });
  const [p, setP] = useState({ name: '', regPrefix: 'SLH/', city: '', address: '', phone: '', totalPlots: '' });
  const [land, setLand] = useState<{ totalMarla: number; measures: Measures }>({ totalMarla: 0, measures: { marlaSqft: 225, kanalMarla: 20 } });
  const [blocks, setBlocks] = useState([{ phase: 'A', name: 'Block A', code: '' }]);
  const [cats, setCats] = useState<Cat[]>([
    { name: '3 Marla', sizeMarla: '3', count: '', type: 'RESIDENTIAL', block: 0, basePrice: '', dev: '' },
    { name: '5 Marla', sizeMarla: '5', count: '', type: 'RESIDENTIAL', block: 0, basePrice: '', dev: '' },
    { name: '1 Kanal', sizeMarla: '20', count: '', type: 'RESIDENTIAL', block: 0, basePrice: '', dev: '' },
  ]);
  const [feats, setFeats] = useState([
    { name: 'Standard', pct: '0' },
    { name: 'Corner', pct: '10' },
    { name: 'Boulevard', pct: '10' },
    { name: 'Park Face', pct: '10' },
  ]);
  const allocated = useMemo(() => cats.reduce((a, c) => a + (parseInt(c.count) || 0), 0), [cats]);
  const total = parseInt(p.totalPlots) || 0;
  // a category with plots needs a price; one with no plots and no price is simply skipped
  const missingPrice = cats.find((c) => (parseInt(c.count) || 0) > 0 && !(Number(String(c.basePrice).replace(/,/g, '')) > 0));
  const codeOf = (b: { name: string; phase: string; code: string }) => (b.code.trim() || autoCode(b.name, b.phase)).toUpperCase();
  const prefix = p.regPrefix.trim() ? (p.regPrefix.trim().endsWith('/') ? p.regPrefix.trim() : p.regPrefix.trim() + '/') : '';
  const plotsMarla = cats.reduce((a, c) => a + (parseInt(c.count) || 0) * (Number(c.sizeMarla) || 0), 0);
  const payload = JSON.stringify({ ...p, totalAreaKanal: Math.round((land.totalMarla / land.measures.kanalMarla) * 100) / 100, blocks: blocks.map((b) => ({ ...b, code: codeOf(b) })), categories: cats, features: feats });
  const setCat = (i: number, k: keyof Cat, v: string | number) => setCats(cats.map((c, j) => (j === i ? { ...c, [k]: v } : c)));

  const stepOk = [
    p.name.trim().length > 1 && p.regPrefix.trim().length > 0,
    land.totalMarla > 0 && total > 0 && blocks.every((b) => b.phase.trim() && b.name.trim()),
    cats.length > 0 && cats.every((c) => c.name.trim() && Number(c.sizeMarla) > 0) && allocated === total && !missingPrice,
    feats.every((f) => f.name.trim()),
  ];

  return (
    <div className="w-full max-w-5xl mx-auto flex flex-col gap-6">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h1>{first ? 'Set up your first project' : 'Add a project'}</h1>
          <p className="muted text-sm mt-1">Four short steps. You can change everything later in Project settings.</p>
        </div>
        <span className="text-sm muted">Step {step + 1} of 4</span>
      </div>
      <div className="flex flex-wrap gap-6 items-start">
        <ol className="basis-[220px] grow max-w-[260px] flex flex-col gap-1">
          {STEPS.map(([l, s], i) => (
            <li key={l}>
              <button type="button" onClick={() => setStep(i)} className={`w-full flex gap-3 items-center p-3 rounded-xl text-left ${i === step ? 'bg-white shadow-sm' : ''}`}>
                <span className={`w-7 h-7 shrink-0 rounded-full text-[13px] font-bold flex items-center justify-center ${i <= step ? 'bg-brand text-white' : 'bg-[#E4E7EC] text-[#344054]'}`}>{i < step ? '✓' : i + 1}</span>
                <span className="flex flex-col"><span className="font-semibold text-sm">{l}</span><span className="text-xs muted">{s}</span></span>
              </button>
            </li>
          ))}
        </ol>

        <form action={action} className="basis-[560px] grow-[999] min-w-0 card p-6 md:p-8 flex flex-col gap-5">
          <input type="hidden" name="payload" value={payload} />
          {state.error && <div className="alert-err">{state.error}</div>}<ErrorFocus message={state.error} nonce={state} />

          {step === 0 && (
            <>
              <div><h2 className="text-xl font-bold">Project details</h2><p className="muted text-sm">The society or scheme you sell plots in.</p></div>
              <label className="label">Project name<input className="input" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} placeholder="Skyline Homes" /></label>
              <div className="grid sm:grid-cols-2 gap-4">
                <label className="label">Registration prefix<input className="input" value={p.regPrefix} onChange={(e) => setP({ ...p, regPrefix: e.target.value })} /><span className="text-xs font-normal muted">The block code is added: {prefix}A/0001 in Block A, {prefix}B/0001 in Block B</span></label>
                <label className="label">City<input className="input" value={p.city} onChange={(e) => setP({ ...p, city: e.target.value })} placeholder="Peshawar" /></label>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <label className="label">Office address (printed on forms)<input className="input" value={p.address} onChange={(e) => setP({ ...p, address: e.target.value })} /></label>
                <label className="label">Office phone<input className="input" value={p.phone} onChange={(e) => setP({ ...p, phone: e.target.value })} /></label>
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <div><h2 className="text-xl font-bold">Land &amp; plots</h2><p className="muted text-sm">Your blocks, how many plots, and the land with your own measures.</p></div>
              <label className="label max-w-xs">Total plots<input className="input" inputMode="numeric" value={p.totalPlots} onChange={(e) => setP({ ...p, totalPlots: e.target.value })} placeholder="200" /></label>
              <div className="flex flex-col gap-2">
                <span className="text-[13px] font-semibold text-[#344054]">Phases &amp; blocks</span>
                {blocks.map((b, i) => (
                  <div key={i} className="flex gap-2">
                    <input className="input max-w-[120px]" aria-label="Phase" value={b.phase} onChange={(e) => setBlocks(blocks.map((x, j) => (j === i ? { ...x, phase: e.target.value } : x)))} placeholder="Phase" />
                    <input className="input" aria-label="Block name" value={b.name} onChange={(e) => setBlocks(blocks.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder="Block name" />
                    <input className="input max-w-[90px] uppercase" aria-label="Block code" value={b.code} onChange={(e) => setBlocks(blocks.map((x, j) => (j === i ? { ...x, code: e.target.value } : x)))} placeholder={autoCode(b.name, b.phase)} title={`File numbers: ${prefix}${codeOf(b)}/0001`} />
                    {blocks.length > 1 && <button type="button" className="btn btn-danger" onClick={() => { setBlocks(blocks.filter((_, j) => j !== i)); setCats(cats.map((c) => ({ ...c, block: c.block === i ? 0 : c.block > i ? c.block - 1 : c.block }))); }} aria-label="Remove block">×</button>}
                  </div>
                ))}
                <button type="button" className="btn btn-sm self-start border-dashed" onClick={() => setBlocks([...blocks, { phase: blocks[blocks.length - 1]?.phase || 'A', name: '', code: '' }])}>+ Add block</button>
                <span className="text-xs muted">Code (3rd box) goes in the file number: {blocks.map((b) => `${prefix}${codeOf(b)}/0001`).join(', ')}</span>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div><h2 className="text-xl font-bold">Plot categories</h2><p className="muted text-sm">Each size, how many plots, which block, and the price. Plots are numbered 1, 2, 3… in each block.</p></div>
              <div className="overflow-x-auto border border-[#E4E7EC] rounded-xl">
                <table className="tbl min-w-[860px]">
                  <thead><tr><th>Category</th><th>Size (Marla)</th><th>No. of plots</th><th>Type</th><th>Block</th><th>Plot price</th><th>Development</th><th></th></tr></thead>
                  <tbody>
                    {cats.map((c, i) => (
                      <tr key={i}>
                        <td><input className="input-sm" aria-label="Category name" value={c.name} onChange={(e) => setCat(i, 'name', e.target.value)} /></td>
                        <td><input className="input-sm w-20" aria-label="Size in marla" inputMode="decimal" value={c.sizeMarla} onChange={(e) => setCat(i, 'sizeMarla', e.target.value)} /></td>
                        <td><input className="input-sm w-20" aria-label="Number of plots" inputMode="numeric" value={c.count} onChange={(e) => setCat(i, 'count', e.target.value)} /></td>
                        <td><select className="input-sm" aria-label="Type" value={c.type} onChange={(e) => setCat(i, 'type', e.target.value)}><option value="RESIDENTIAL">Residential</option><option value="COMMERCIAL">Commercial</option></select></td>
                        <td><select className="input-sm" aria-label="Block" value={c.block} onChange={(e) => setCat(i, 'block', Number(e.target.value))}>{blocks.map((b, j) => <option key={j} value={j}>{b.phase} · {b.name || '—'}</option>)}</select></td>
                        <td><input className="input-sm w-32" aria-label="Plot price" inputMode="numeric" value={c.basePrice} onChange={(e) => setCat(i, 'basePrice', e.target.value)} placeholder="1710000" /></td>
                        <td><input className="input-sm w-28" aria-label="Development charges" inputMode="numeric" value={c.dev} onChange={(e) => setCat(i, 'dev', e.target.value)} placeholder="690000" /></td>
                        <td>{cats.length > 1 && <button type="button" className="btn btn-sm btn-danger" onClick={() => setCats(cats.filter((_, j) => j !== i))} aria-label="Remove category">×</button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap justify-between items-center gap-3">
                <button type="button" className="btn btn-sm border-dashed" onClick={() => setCats([...cats, { name: '', sizeMarla: '', count: '', type: 'RESIDENTIAL', block: 0, basePrice: '', dev: '' }])}>+ Add category</button>
                <span className={`badge ${allocated === total ? 'b-green' : 'b-red'} text-[13px]`}>Plots in categories: {allocated} of {total}</span>
              </div>
              {allocated !== total && (
                <p className="text-sm font-semibold text-[#B42318]">
                  {allocated < total ? `Add ${total - allocated} more plots to the categories` : `Remove ${allocated - total} plots from the categories`}, or change Total plots in step 2 to {allocated}. Every plot must be in a category.
                </p>
              )}
              {missingPrice && <p className="text-sm font-semibold text-[#B42318]">Enter the plot price for {missingPrice.name || 'the new category'}.</p>}
              <p className="text-xs muted">A category with no plots and no price is skipped. You can add plots and categories later in Plots and Project settings.</p>
            </>
          )}

          {step === 3 && (
            <>
              <div><h2 className="text-xl font-bold">Plot features</h2><p className="muted text-sm">Features add a % on the plot price. Type (Residential / Commercial) was set per category; you can change any plot later.</p></div>
              <div className="flex flex-col gap-2">
                {feats.map((f, i) => (
                  <div key={i} className="flex gap-2 items-center">
                    <input className="input" aria-label="Feature name" value={f.name} onChange={(e) => setFeats(feats.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                    <input className="input max-w-[100px]" aria-label="Extra percent" inputMode="decimal" value={f.pct} onChange={(e) => setFeats(feats.map((x, j) => (j === i ? { ...x, pct: e.target.value } : x)))} />
                    <span className="muted text-sm w-6">%</span>
                    {feats.length > 1 && <button type="button" className="btn btn-danger" onClick={() => setFeats(feats.filter((_, j) => j !== i))} aria-label="Remove feature">×</button>}
                  </div>
                ))}
                <button type="button" className="btn btn-sm self-start border-dashed" onClick={() => setFeats([...feats, { name: '', pct: '0' }])}>+ Add feature</button>
              </div>
            </>
          )}
          {step === 1 && <div className="border-t border-[#EAECF0] pt-4"><h3 className="font-bold">Land and measures</h3><p className="muted text-sm">Set how big a Marla is here; Kanal, Marla, Acre and Sq ft are then worked out correctly everywhere.</p></div>}
          {step === 3 && <div className="border-t border-[#EAECF0] pt-4"><h3 className="font-bold">Land use <span className="font-normal muted text-sm">(optional)</span></h3><p className="muted text-sm">Masjid, park, roads, wastage … in any unit. Land cost was entered in step 2.</p></div>}
          {/* one land form for the whole wizard: measures on step 2, land use on step 4 (always sent with the form) */}
          <LandUses initial={{ marlaSqft: 225, kanalMarla: 20, landValue: '', landUnit: 'KANAL', landCost: '', uses: [] }}
            plotsMarla={plotsMarla} plotCount={allocated} show={step === 1 ? 'measures' : step === 3 ? 'uses' : 'none'} onChange={setLand} />
          {step === 3 && (
            <>
              <div className="rounded-xl bg-[#F6F7F9] p-4 text-sm flex flex-col gap-1">
                <b>Summary</b>
                <span>{p.name || '—'} · {kanalMarlaText(land.totalMarla, land.measures)} · 1 Marla = {land.measures.marlaSqft} sq ft · {blocks.length} block(s) · first file {prefix}{blocks[0] ? codeOf(blocks[0]) : ''}/0001</span>
                {cats.map((c, i) => <span key={i}>{c.count || 0} × {c.name} ({c.type === 'COMMERCIAL' ? 'Commercial' : 'Residential'}) at {money(c.basePrice)} + {money(c.dev)} development</span>)}
                {allocated !== total && <span className="text-[#B42318] font-semibold">Note: categories add up to {allocated} plots but total is {total}.</span>}
              </div>
            </>
          )}

          <div className="flex justify-between gap-3 pt-5 border-t border-[#E4E7EC]">
            <button type="button" className="btn" onClick={() => setStep(Math.max(0, step - 1))} disabled={step === 0}>Back</button>
            {step < 3 ? (
              <button key="next" type="button" className="btn btn-primary" onClick={() => setStep(step + 1)} disabled={!stepOk[step]}>Continue</button>
            ) : (
              <button key="finish" type="submit" className="btn btn-primary" disabled={pending || !stepOk.every(Boolean)}>{pending ? 'Creating…' : `Finish setup & create ${allocated} plots`}</button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
