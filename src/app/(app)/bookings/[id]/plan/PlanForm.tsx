'use client';
import { useState } from 'react';
import { buildPlan, customPlan } from '@/lib/plan';
import CustomPlanEditor, { fromEdit, type EditRow } from '@/components/CustomPlanEditor';
import { dmy, money } from '@/lib/format';

export default function PlanForm({ toPlan, start, months: m0, possession, transfer }: { toPlan: number; start: string; months: number; possession: number; transfer: boolean }) {
  const [startDate, setStart] = useState(start);
  const [advance, setAdvance] = useState('0');
  const [months, setMonths] = useState(String(m0));
  const [half, setHalf] = useState('0');
  const [poss, setPoss] = useState(String(possession));
  const [inst, setInst] = useState('');
  const num = (v: string) => parseFloat(v.replace(/,/g, '')) || 0;
  const [mode, setMode] = useState<'auto' | 'custom'>('auto');
  const [custom, setCustom] = useState<EditRow[]>([]);
  const plan = buildPlan({ plotPrice: toPlan, featurePct: 0, discount: 0, developmentCharges: 0, startDate, months: parseInt(months) || 0,
    downPayment: num(advance), halfYearly: num(half), possessionFee: num(poss), installmentOverride: num(inst) || null });
  const cplan = customPlan(fromEdit(custom), toPlan);
  const tab = (m: 'auto' | 'custom', l: string) => <button type="button" role="tab" aria-selected={mode === m} className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${mode === m ? 'bg-white shadow-sm' : 'muted'}`} onClick={() => setMode(m)}>{l}</button>;
  return (
    <>
      <div className="flex flex-wrap justify-between items-center gap-3">
        <h2>New plan for {money(toPlan)}</h2>
        <div className="flex gap-1 rounded-xl bg-[#F2F4F7] p-1" role="tablist" aria-label="Plan type">{tab('auto', 'Automatic')}{tab('custom', 'Custom')}</div>
      </div>
      <input type="hidden" name="plan_mode" value={mode} />
      {mode === 'custom' && <input type="hidden" name="custom_rows" value={JSON.stringify(fromEdit(custom))} />}
      {mode === 'custom' ? (
        <>
          <p className="text-sm muted -mt-1">Type each payment yourself. Together they must cover the {money(toPlan)} still to pay.</p>
          <CustomPlanEditor rows={custom} setRows={setCustom} total={toPlan} start={startDate} autoRows={plan.error ? null : plan.rows} firstLabel="Advance" />
          <label className="label">Reason <span className="font-normal muted">(optional)</span><input name="reason" className="input" placeholder={transfer ? 'e.g. new owner asked for 24 months' : ''} /></label>
          {cplan.error && custom.length > 0 && <div className="alert-err">{cplan.error}</div>}
          <button className="btn btn-primary h-12" disabled={!!cplan.error}>{transfer ? 'Save new plan & print transfer letter' : 'Save new plan'}</button>
        </>
      ) : (
      <>
      <div className="grid sm:grid-cols-3 gap-3">
        <label className="label">Start date<input type="date" name="start_date" className="input" value={startDate} onChange={(e) => setStart(e.target.value)} required /></label>
        <label className="label">Advance now <span className="font-normal muted">(optional)</span><input name="advance" className="input" inputMode="decimal" value={advance} onChange={(e) => setAdvance(e.target.value)} /></label>
        <label className="label">Monthly instalments<input name="months" className="input" inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} aria-label="Number of months" /></label>
        <label className="label">Half-yearly amount<input name="half_yearly" className="input" inputMode="decimal" value={half} onChange={(e) => setHalf(e.target.value)} /></label>
        <label className="label">Possession fee<input name="possession_fee" className="input" inputMode="decimal" value={poss} onChange={(e) => setPoss(e.target.value)} /></label>
        <label className="label">Fixed monthly <span className="font-normal muted">(optional)</span><input name="installment" className="input" inputMode="decimal" value={inst} onChange={(e) => setInst(e.target.value)} placeholder={plan.installment ? String(plan.installment) : ''} /></label>
      </div>
      <label className="label">Reason <span className="font-normal muted">(optional)</span><input name="reason" className="input" placeholder={transfer ? 'e.g. new owner asked for 24 months' : ''} /></label>
      {plan.error ? <div className="alert-err">{plan.error}</div> : (
        <div className="rounded-xl border border-[#EAECF0] overflow-hidden">
          <div className="px-3 py-2 bg-[#F6F7F9] text-sm flex justify-between"><b>Preview · {plan.rows.length} payments</b><span>Monthly {money(plan.installment)}</span></div>
          <div className="max-h-[320px] overflow-auto">
            <table className="tbl w-full text-sm"><tbody>{plan.rows.map((r) => (
              <tr key={r.seq}><td>{r.kind === 'DOWN_PAYMENT' ? 'Advance (new plan)' : r.description}</td><td>{dmy(r.dueDate)}</td><td className="text-right tabular-nums">{money(r.amount)}</td></tr>
            ))}</tbody></table>
          </div>
        </div>
      )}
      <button className="btn btn-primary h-12" disabled={!!plan.error}>{transfer ? 'Save new plan & print transfer letter' : 'Save new plan'}</button>
      </>
      )}
    </>
  );
}
