'use client';
import PhotoInput from '@/components/PhotoInput';
import ErrorFocus from '@/components/ErrorFocus';
import { useActionState, useMemo, useState } from 'react';
import { amountUnit, buildPlan, customPlan, planSummary, priceOf, roundTo } from '@/lib/plan';
import CustomPlanEditor, { fromEdit, type EditRow } from '@/components/CustomPlanEditor';
import { fdate, money, todayIso } from '@/lib/format';
import { createBooking } from '../actions';
import { CnicCount } from '@/components/CnicInput';

export type PlotOpt = { id: number; plot_no: string; street: string | null; type: string; block: string; phase: string; block_id: number; cat: string; category_id: number; size_marla: number; base_price: number; dev: number; feature_id: number | null; res_id: number | null; res_name: string | null; res_until: string | null };
export type FeatOpt = { id: number; name: string; charge_pct: number };
export type AgentOpt = { id: number; type: string; name: string; default_pct: number };
type Cust = { name: string; fatherName: string; cnic: string; gender: string; age: string; phone1: string; phone2: string; address: string; address2: string; kinName: string; kinFather: string; kinCnic: string; kinRelation: string; kinPhone: string };

export default function BookingForm({ plots, features, agents, canDiscount, possessionPct, preselect, regPreviews, canPrice, reservation }: {
  plots: PlotOpt[]; features: FeatOpt[]; agents: AgentOpt[]; canDiscount: boolean; possessionPct: number; preselect: number | null; regPreviews: Record<number, string>;
  canPrice: boolean; reservation: { id: number; name: string; cnic: string; phone: string } | null;
}) {
  const [state, action, pending] = useActionState(createBooking, { error: '' });
  const [c, setC] = useState<Cust>({ name: reservation?.name || '', fatherName: '', cnic: reservation?.cnic || '', gender: 'Male', age: '', phone1: reservation?.phone || '', phone2: '', address: '', address2: '', kinName: '', kinFather: '', kinCnic: '', kinRelation: 'Brother', kinPhone: '' });
  const first = plots.find((p) => p.id === preselect) || null;
  const [blockId, setBlockId] = useState<number>(first?.block_id ?? plots[0]?.block_id ?? 0);
  const [catId, setCatId] = useState<number>(first?.category_id ?? 0);
  const [plotId, setPlotId] = useState<number>(first?.id ?? 0);
  const plot = plots.find((p) => p.id === plotId) || null;
  const [featureId, setFeatureId] = useState<number | null>(first?.feature_id ?? features.find((f) => Number(f.charge_pct) === 0)?.id ?? null);
  const [discount, setDiscount] = useState('0');
  const [regFee, setRegFee] = useState('0');
  const [start, setStart] = useState(todayIso());
  const [months, setMonths] = useState('12');
  const [dpPct, setDpPct] = useState<number | null>(25);
  const [dp, setDp] = useState('');
  const [half, setHalf] = useState('0');
  const [possTouched, setPossTouched] = useState(false);
  const [poss, setPoss] = useState('');
  const [instOverride, setInstOverride] = useState('');
  const [notes, setNotes] = useState('');
  const [mode, setMode] = useState<'auto' | 'custom'>('auto');
  const [custom, setCustom] = useState<EditRow[]>([]);
  const companies = agents.filter((a) => a.type === 'COMPANY');
  const execs = agents.filter((a) => a.type === 'EXECUTIVE');
  const [companyId, setCompanyId] = useState(0);
  const [companyPct, setCompanyPct] = useState('0');
  const [execId, setExecId] = useState(0);
  const [execPct, setExecPct] = useState('0');

  const blocks = useMemo(() => Array.from(new Map(plots.map((p) => [p.block_id, `${p.phase} · ${p.block}`])).entries()), [plots]);
  const cats = useMemo(() => Array.from(new Map(plots.filter((p) => p.block_id === blockId).map((p) => [p.category_id, p.cat])).entries()), [plots, blockId]);
  const plotChoices = plots.filter((p) => p.block_id === blockId && (!catId || p.category_id === catId));
  const feat = features.find((f) => f.id === featureId);
  const num = (s: string) => parseFloat(s.replace(/,/g, '')) || 0;

  // the price can be changed for this booking (with permission); empty = list price
  const [priceEdit, setPriceEdit] = useState<string | null>(null); // null = list price
  const [devEdit, setDevEdit] = useState<string | null>(null);
  const listBase = plot ? Number(plot.base_price) : 0;
  const listDev = plot ? Number(plot.dev) : 0;
  const base = canPrice && priceEdit !== null ? num(priceEdit) : listBase;
  const devc = canPrice && devEdit !== null ? num(devEdit) : listDev;
  const priceChanged = Math.abs(base - listBase) > 0.009 || Math.abs(devc - listDev) > 0.009;
  const pct = feat ? Number(feat.charge_pct) : 0;
  const totalPre = base + (base * pct) / 100 - num(discount) + devc;
  const unit = amountUnit(totalPre);
  const dpAmount = dpPct !== null ? roundTo((totalPre * dpPct) / 100, unit) : num(dp);
  const possAmount = possTouched ? num(poss) : roundTo((totalPre * possessionPct) / 100, unit);
  const dpShare = totalPre > 0 ? Math.round((dpAmount / totalPre) * 1000) / 10 : 0;
  const possShare = totalPre > 0 ? Math.round((possAmount / totalPre) * 1000) / 10 : 0;
  const plan = plot
    ? buildPlan({ plotPrice: base, featurePct: pct, discount: num(discount), developmentCharges: devc, startDate: start, months: parseInt(months) || 0, downPayment: dpAmount, halfYearly: num(half), possessionFee: possAmount, installmentOverride: num(instOverride) || null })
    : null;

  // custom plan: checked against the same total price
  const priceTotal = plot ? priceOf({ plotPrice: base, featurePct: pct, discount: num(discount), developmentCharges: devc }).total : 0;
  const cplan = mode === 'custom' && plot ? customPlan(fromEdit(custom), priceTotal) : null;
  const csum = cplan && !cplan.error ? planSummary(cplan.rows) : null;
  const planError = mode === 'custom' ? (plot ? cplan?.error ?? null : null) : plan?.error ?? null;

  const payload = JSON.stringify({
    planMode: mode, customRows: mode === 'custom' ? fromEdit(custom) : undefined,
    customer: c, plotId, featureId, discount: num(discount), registrationFee: num(regFee), startDate: start, months: parseInt(months) || 0,
    downPayment: dpAmount, halfYearly: num(half), possessionFee: possAmount, installmentOverride: num(instOverride) || null, notes,
    plotPrice: priceChanged ? base : null, devCharges: priceChanged ? devc : null, reservationId: reservation?.id ?? null,
    companyId: companyId || null, companyPct: companyId ? num(companyPct) : 0, executiveId: execId || null, executivePct: execId ? num(execPct) : 0,
  });
  const set = (k: keyof Cust) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setC({ ...c, [k]: e.target.value });
  const pill = (on: boolean) => `pill ${on ? '!bg-brand !border-brand !text-white' : ''}`;

  return (
    <form action={action} className="flex flex-wrap gap-5 items-start">
      <input type="hidden" name="payload" value={payload} />
      <div className="basis-[560px] grow-[2] min-w-0 flex flex-col gap-5">
        {state.error && <div className="alert-err">{state.error}</div>}<ErrorFocus message={state.error} nonce={state} />
        <section className="card-pad flex flex-col gap-4">
          <h2>1 · Customer <span className="font-normal muted text-sm">(Application & Membership form)</span></h2>
          <div className="flex flex-wrap gap-x-8 gap-y-3">
            <PhotoInput hint="Printed on the Application form." />
            <PhotoInput name="cnic_photo" label="CNIC picture" removeName="remove_cnic_photo" maxPx={1200} wide hint="Printed in the CNIC box of the Membership form." />
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="label">Customer name *<input className="input" value={c.name} onChange={set('name')} placeholder="Mr. Shams ur Rahman" /></label>
            <label className="label">Father / husband name<input className="input" value={c.fatherName} onChange={set('fatherName')} /></label>
            <label className="label">CNIC # *<input className="input" value={c.cnic} onChange={set('cnic')} placeholder="17301-7518725-5" inputMode="numeric" /><CnicCount value={c.cnic} /></label>
            <div className="grid grid-cols-2 gap-3">
              <label className="label">Gender<select className="input" value={c.gender} onChange={set('gender')}><option>Male</option><option>Female</option></select></label>
              <label className="label">Age<input className="input" value={c.age} onChange={set('age')} inputMode="numeric" /></label>
            </div>
            <label className="label">Contact 1 *<input className="input" value={c.phone1} onChange={set('phone1')} placeholder="0344-8292056" inputMode="tel" /></label>
            <label className="label">Contact 2<input className="input" value={c.phone2} onChange={set('phone2')} inputMode="tel" /></label>
          </div>
          <label className="label">Address *<input className="input" value={c.address} onChange={set('address')} /></label>
          <label className="label">Address 2<input className="input" value={c.address2} onChange={set('address2')} placeholder="Same as above if empty" /></label>
          <p className="text-xs muted -mt-2">If this CNIC is already a customer, their details are updated and this plot is added to their file.</p>
          <div className="border-t border-[#E4E7EC] pt-4 grid sm:grid-cols-3 gap-3">
            <label className="label">Next of kin<input className="input" value={c.kinName} onChange={set('kinName')} /></label>
            <label className="label">Kin father / husband<input className="input" value={c.kinFather} onChange={set('kinFather')} /></label>
            <label className="label">Relation<select className="input" value={c.kinRelation} onChange={set('kinRelation')}>{['Brother', 'Sister', 'Father', 'Mother', 'Wife', 'Husband', 'Son', 'Daughter', 'Other'].map((r) => <option key={r}>{r}</option>)}</select></label>
            <label className="label">Kin CNIC<input className="input" value={c.kinCnic} onChange={set('kinCnic')} inputMode="numeric" /><CnicCount value={c.kinCnic} optional /></label>
            <label className="label">Kin contact<input className="input" value={c.kinPhone} onChange={set('kinPhone')} inputMode="tel" /></label>
          </div>
        </section>

        <section className="card-pad flex flex-col gap-4">
          <h2>2 · Plot</h2>
          {plots.length === 0 && <div className="alert-err">No available plots. Add plots in Plots.</div>}
          <div className="grid sm:grid-cols-3 gap-3">
            <label className="label">Phase / block<select className="input" value={blockId} onChange={(e) => { setBlockId(Number(e.target.value)); setCatId(0); setPlotId(0); setPriceEdit(null); setDevEdit(null); }}>{blocks.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select></label>
            <label className="label">Size<select className="input" value={catId} onChange={(e) => { setCatId(Number(e.target.value)); setPlotId(0); }}><option value={0}>All sizes</option>{cats.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select></label>
            <label className="label">Plot # (available)
              <select className="input" value={plotId} onChange={(e) => { const p = plots.find((x) => x.id === Number(e.target.value)); setPlotId(Number(e.target.value)); setPriceEdit(null); setDevEdit(null); if (p?.feature_id) setFeatureId(p.feature_id); }}>
                <option value={0}>Choose…</option>
                {plotChoices.map((p) => <option key={p.id} value={p.id}>{p.plot_no} · {p.cat}{p.type === 'COMMERCIAL' ? ' · Commercial' : ''}{p.res_id ? ` · reserved for ${p.res_name} till ${p.res_until}` : ''}</option>)}
              </select>
            </label>
          </div>
          {plot && (
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
              <span><span className="muted">Size</span> <b>{plot.cat}</b></span>
              <span><span className="muted">Type</span> <b>{plot.type === 'COMMERCIAL' ? 'Commercial' : 'Residential'}</b></span>
              <span><span className="muted">Street</span> <b>{plot.street || '—'}</b></span>
              <span><span className="muted">Price</span> <b>{money(plot.base_price)}</b></span>
            </div>
          )}
          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-semibold text-[#344054]">Feature</span>
            <div className="flex flex-wrap gap-2">
              {features.map((f) => (
                <button type="button" key={f.id} className={pill(featureId === f.id)} onClick={() => setFeatureId(f.id)}>
                  {f.name}{Number(f.charge_pct) > 0 ? ` +${Number(f.charge_pct)}%` : ''}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="card-pad flex flex-col gap-4">
          <div className="flex flex-wrap justify-between items-center gap-3">
            <h2>3 · Payment plan</h2>
            <div className="flex gap-1 rounded-xl bg-[#F2F4F7] p-1" role="tablist" aria-label="Plan type">
              <button type="button" role="tab" aria-selected={mode === 'auto'} className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${mode === 'auto' ? 'bg-white shadow-sm' : 'muted'}`} onClick={() => setMode('auto')}>Automatic</button>
              <button type="button" role="tab" aria-selected={mode === 'custom'} className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${mode === 'custom' ? 'bg-white shadow-sm' : 'muted'}`} onClick={() => { setMode('custom'); }}>Custom</button>
            </div>
          </div>
          {mode === 'custom' ? (
            <>
              <p className="text-sm muted -mt-2">Type each payment yourself: any amounts, any dates (e.g. 3 big payments, or monthly with a bigger one at Eid). They must add up to the total price.</p>
              {plot ? <CustomPlanEditor rows={custom} setRows={setCustom} total={priceTotal} start={start} autoRows={plan && !plan.error ? plan.rows : null} /> : <div className="alert-err">Choose the plot first.</div>}
            </>
          ) : (
            <>
          <div className="flex flex-wrap gap-6">
                <div className="flex flex-col gap-2">
                  <span className="text-[13px] font-semibold text-[#344054]">Installments (months)</span>
                  <div className="flex gap-2 flex-wrap items-center">
                    {['12', '18', '24', '36'].map((x) => <button type="button" key={x} className={pill(months === x)} onClick={() => setMonths(x)}>{x}</button>)}
                    <input className="input-sm w-20" value={months} onChange={(e) => setMonths(e.target.value.replace(/\D/g, ''))} aria-label="Custom months" />
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  <span className="text-[13px] font-semibold text-[#344054]">Down payment</span>
                  <div className="flex gap-2 flex-wrap items-center">
                    {[25, 35, 45].map((x) => <button type="button" key={x} className={pill(dpPct === x)} onClick={() => setDpPct(x)}>{x}%</button>)}
                    <input className="input-sm w-32" value={dpPct !== null ? String(dpAmount) : dp} onChange={(e) => { setDpPct(null); setDp(e.target.value); }} aria-label="Down payment amount" inputMode="numeric" />
                  </div>
                  {plot && <span className="text-xs muted">= {dpShare}% of {money(totalPre)}{dpPct !== null && unit > 1 ? ` (rounded to the nearest ${unit.toLocaleString('en-US')})` : ''}</span>}
                </div>
              </div>
              <div className="grid sm:grid-cols-4 gap-3">
                <label className="label">Start date<input type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} /></label>
                <label className="label">Half-yearly payment<input className="input" value={half} onChange={(e) => setHalf(e.target.value)} inputMode="numeric" /></label>
                <label className="label">Possession fee<input className="input" value={possTouched ? poss : String(possAmount)} onChange={(e) => { setPossTouched(true); setPoss(e.target.value); }} inputMode="numeric" />{plot && <span className="text-xs font-normal muted">= {possShare}% of total{possTouched ? '' : ` (project rate ${possessionPct}%)`}</span>}</label>
                <label className="label">Fixed monthly <span className="font-normal muted">(optional)</span><input className="input" value={instOverride} onChange={(e) => setInstOverride(e.target.value)} inputMode="numeric" placeholder="auto" /></label>
              </div>
              {plan?.error && <div className="alert-err">{plan.error}</div>}
              {plan && !plan.error && (
                <div className="border border-[#E4E7EC] rounded-xl overflow-x-auto max-h-[420px]">
                  <table className="tbl min-w-[520px]">
                    <thead className="sticky top-0"><tr><th>#</th><th>Month</th><th>Description</th><th className="num">Amount</th><th className="num">Balance</th></tr></thead>
                    <tbody>
                      {(() => {
                        let bal = plan.total;
                        return plan.rows.map((r) => {
                          bal -= r.amount;
                          return <tr key={r.seq}><td className="muted">{r.seq}</td><td>{fdate(r.dueDate)}</td><td>{r.description}</td><td className="num">{money(r.amount, { rs: false })}</td><td className="num muted">{money(Math.max(0, bal), { rs: false })}</td></tr>;
                        });
                      })()}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </section>
        <section className="card-pad flex flex-col gap-4">
          <h2>4 · Sold by <span className="font-normal muted text-sm">(commission is earned when the down payment is fully received)</span></h2>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="flex gap-2 items-end">
              <label className="label grow">Marketing company
                <select className="input" value={companyId} onChange={(e) => { const id = Number(e.target.value); setCompanyId(id); setCompanyPct(String(companies.find((a) => a.id === id)?.default_pct ?? 0)); }}>
                  <option value={0}>None (direct sale)</option>{companies.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </label>
              <label className="label w-24">%<input className="input" value={companyPct} onChange={(e) => setCompanyPct(e.target.value)} disabled={!companyId} inputMode="decimal" /></label>
            </div>
            <div className="flex gap-2 items-end">
              <label className="label grow">Sales executive
                <select className="input" value={execId} onChange={(e) => { const id = Number(e.target.value); setExecId(id); setExecPct(String(execs.find((a) => a.id === id)?.default_pct ?? 0)); }}>
                  <option value={0}>None</option>{execs.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </label>
              <label className="label w-24">%<input className="input" value={execPct} onChange={(e) => setExecPct(e.target.value)} disabled={!execId} inputMode="decimal" /></label>
            </div>
          </div>
          {plot && (companyId > 0 || execId > 0) && (
            <p className="text-sm muted">Commission on net plot price {money((plan?.total ?? 0) - devc)}:{companyId ? ` company ${money(((plan?.total ?? 0) - devc) * num(companyPct) / 100)}` : ''}{execId ? ` · executive ${money(((plan?.total ?? 0) - devc) * num(execPct) / 100)}` : ''}</p>
          )}
          {agents.length === 0 && <p className="text-xs muted">Add marketing companies and sales executives on the Agents page.</p>}
        </section>
      </div>

      <aside className="basis-[300px] grow min-w-0 flex flex-col gap-4 lg:sticky lg:top-6">
        <section className="card-pad flex flex-col gap-2.5 text-sm">
          <h2 className="mb-1">Price summary</h2>
          {canPrice && plot ? (
            <div className="flex justify-between items-center gap-2"><span className="muted">Plot price ({plot.cat})</span>
              <input className={`input-sm w-32 text-right ${Math.abs(base - listBase) > 0.009 ? '!border-[#F79009] !bg-[#FFFAEB]' : ''}`} value={priceEdit ?? String(listBase)} onChange={(e) => setPriceEdit(e.target.value)} inputMode="numeric" aria-label="Plot price for this booking" /></div>
          ) : (
            <div className="flex justify-between"><span className="muted">Plot price {plot ? `(${plot.cat})` : ''}</span><span>{money(base)}</span></div>
          )}
          {priceChanged && <div className="text-xs font-semibold text-[#B54708] -mt-1">Changed for this booking · list price {money(listBase)}{Math.abs(devc - listDev) > 0.009 ? `, development ${money(listDev)}` : ''} <button type="button" className="link ml-1" onClick={() => { setPriceEdit(null); setDevEdit(null); }}>Undo</button></div>}
          <div className="flex justify-between"><span className="muted">Feature {feat && Number(feat.charge_pct) ? `(${feat.name})` : ''}</span><span>{plan && plan.featureCharge ? money(plan.featureCharge) : '—'}</span></div>
          <div className="flex justify-between items-center"><span className="muted">Discount</span>
            <input className="input-sm w-32 text-right" value={discount} onChange={(e) => setDiscount(e.target.value)} disabled={!canDiscount} aria-label="Discount" title={canDiscount ? '' : 'Your role cannot give discounts'} inputMode="numeric" />
          </div>
          {canPrice && plot ? (
            <div className="flex justify-between items-center gap-2"><span className="muted">Development charges</span>
              <input className={`input-sm w-32 text-right ${Math.abs(devc - listDev) > 0.009 ? '!border-[#F79009] !bg-[#FFFAEB]' : ''}`} value={devEdit ?? String(listDev)} onChange={(e) => setDevEdit(e.target.value)} inputMode="numeric" aria-label="Development charges for this booking" /></div>
          ) : (
            <div className="flex justify-between"><span className="muted">Development charges</span><span>{money(devc)}</span></div>
          )}
          <div className="flex justify-between text-lg font-bold border-t border-[#E4E7EC] pt-2.5"><span>Total</span><span>{money(plan?.total ?? 0)}</span></div>
          {plot && <div className="flex justify-between muted"><span>Per Marla</span><span>{money((plan?.total ?? 0) / Number(plot.size_marla || 1))}</span></div>}
          <div className="mt-2 rounded-xl bg-[#F6F7F9] p-3 flex flex-col gap-1.5">
            {mode === 'custom' ? (
              <>
                <div className="flex justify-between"><span>Custom plan</span><b>{custom.length} payment{custom.length === 1 ? '' : 's'}</b></div>
                {csum && csum.downPayment > 0 && <div className="flex justify-between"><span>Down payment</span><b>{money(csum.downPayment)}</b></div>}
                {csum && <div className="flex justify-between"><span>Last payment</span><b>{cplan!.rows.length ? fdate(cplan!.rows[cplan!.rows.length - 1].dueDate) : '—'}</b></div>}
                {cplan?.error && plot && <div className="text-xs text-[#B42318] font-semibold">{Math.abs(cplan.diff) > 0.5 && custom.length ? (cplan.diff > 0 ? `Short by ${money(cplan.diff)}` : `Over by ${money(-cplan.diff)}`) : 'Plan not complete'}</div>}
              </>
            ) : (
              <>
                <div className="flex justify-between"><span>Down payment</span><b>{money(dpAmount)}</b></div>
                <div className="flex justify-between"><span>{months || 0} installments of</span><b>{money(plan?.installment ?? 0)}</b></div>
                {num(half) > 0 && <div className="flex justify-between"><span>Half-yearly</span><b>{money(half)}</b></div>}
                <div className="flex justify-between"><span>Possession</span><b>{money(possAmount)}</b></div>
              </>
            )}
          </div>
          <div className="flex justify-between items-center pt-2">
            <span className="muted">Registration fee<br /><span className="text-xs">Non-refundable, not in plot price</span></span>
            <input className="input-sm w-32 text-right" value={regFee} onChange={(e) => setRegFee(e.target.value)} aria-label="Registration fee" inputMode="numeric" />
          </div>
          <label className="label mt-2">Notes<input className="input" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Shown on the booking page; you can edit it later" /></label>
        </section>
        {mode === 'custom' && planError && plot && <p className="text-xs text-[#B42318] text-center -mb-2">{planError}</p>}
        <button className="btn btn-primary h-12 text-[15px]" disabled={pending || !plot || !!planError}>{pending ? 'Saving…' : 'Save & send for approval'}</button>
        <p className="text-[13px] muted text-center">{reservation && <>Booking for <b>{reservation.name}</b> (reservation). </>}Registration # will be <b>{plot ? regPreviews[plot.block_id] : '—'}</b>. The plot is held as Booked until a manager approves.</p>
      </aside>
    </form>
  );
}
