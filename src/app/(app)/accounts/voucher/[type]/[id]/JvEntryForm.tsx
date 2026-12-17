'use client';
import { useState } from 'react';
import GslSearch, { type GslOpt } from '@/components/GslSearch';

type Dept = { Code: number; Department: string };

/** JV: a credit line and a debit line, entered together and added with one button. */
export default function JvEntryForm({ accounts, depts, payee }: { accounts: GslOpt[]; depts: Dept[]; payee: string }) {
  const [crDesc, setCrDesc] = useState('');
  const [crAmt, setCrAmt] = useState('');
  const [drDesc, setDrDesc] = useState<string | null>(null); // null = follow the credit side
  const [drAmt, setDrAmt] = useState<string | null>(null);
  const num = (v: string) => parseFloat(v.replace(/,/g, '')) || 0;
  const dAmt = drAmt ?? crAmt;
  const diff = num(crAmt) - num(dAmt);

  const side = (k: 'cr' | 'dr', title: string, tone: string, desc: string, setDesc: (v: string) => void, amt: string, setAmt: (v: string) => void, hint?: string) => (
    <fieldset className={`rounded-2xl border-2 p-4 flex flex-col gap-3 ${tone}`}>
      <legend className="px-2 text-sm font-bold">{title}</legend>
      <div className="label">Search GSL<GslSearch options={accounts} name={`${k}_gsl`} autoFocus={k === 'cr'} /></div>
      <label className="label">Description<input name={`${k}_description`} className="input" required placeholder="Description" value={desc} onChange={(e) => setDesc(e.target.value)} /></label>
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="label">Department
          <select name={`${k}_department`} className="input" defaultValue=""><option value="">Auto (from the account’s GL)</option>{depts.map((d) => <option key={d.Code} value={d.Code}>{d.Department}</option>)}</select>
        </label>
        <label className="label">{k === 'cr' ? 'Credit amount' : 'Debit amount'}<input name={`${k}_amount`} className="input" inputMode="decimal" required value={amt} onChange={(e) => setAmt(e.target.value)} aria-label={k === 'cr' ? 'Credit amount' : 'Debit amount'} /></label>
      </div>
      {hint && <p className="text-xs muted -mt-1">{hint}</p>}
    </fieldset>
  );

  return (
    <>
      <label className="label">Payee<input name="payee" className="input" defaultValue={payee} placeholder="Payee" /></label>
      {side('cr', 'Credit entry', 'border-[#FEDF89] bg-[#FFFCF5]', crDesc, setCrDesc, crAmt, setCrAmt)}
      {side('dr', 'Debit entry', 'border-[#ABEFC6] bg-[#F6FEF9]', drDesc ?? crDesc, (v) => setDrDesc(v), dAmt, (v) => setDrAmt(v),
        drAmt === null || drDesc === null ? 'Amount and description copy the credit entry until you change them.' : undefined)}
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary">+ Add both entries</button>
        {num(crAmt) > 0 && Math.abs(diff) > 0.005 && <span className="text-xs font-semibold text-[#B54708]">Credit and debit differ by {Math.abs(diff).toLocaleString('en-US')}. Add another entry later to balance the voucher.</span>}
      </div>
    </>
  );
}
