'use client';
import { useState } from 'react';
import { addMonths, money } from '@/lib/format';
import { KIND_LABEL, type CustomRow, type PlanRow } from '@/lib/plan';

export type EditRow = { key: number; kind: PlanRow['kind']; description: string; dueDate: string; amount: string };
let next = 1;
export const toEdit = (r: Omit<CustomRow, 'amount'> & { amount: number | string }): EditRow => ({ key: next++, kind: r.kind, description: r.description, dueDate: r.dueDate, amount: String(r.amount) });
export const fromEdit = (rows: EditRow[]): CustomRow[] => rows.map((r) => ({ kind: r.kind, description: r.description, dueDate: r.dueDate, amount: parseFloat(r.amount.replace(/,/g, '')) || 0 }));
const num = (s: string) => parseFloat(s.replace(/,/g, '')) || 0;

/**
 * Payments typed in one by one. The rows must add up to `total`; helpers fill monthly rows,
 * copy the automatic plan, or put the difference in the last row.
 */
export default function CustomPlanEditor({ rows, setRows, total, start, autoRows, firstLabel = 'Down payment' }: {
  rows: EditRow[]; setRows: (r: EditRow[]) => void; total: number; start: string; autoRows: PlanRow[] | null; firstLabel?: string;
}) {
  const [bulkN, setBulkN] = useState('12');
  const [bulkAmt, setBulkAmt] = useState('');
  const [bulkFrom, setBulkFrom] = useState('');
  const [bulkEvery, setBulkEvery] = useState('1');
  const sum = rows.reduce((t, r) => t + num(r.amount), 0);
  const diff = Math.round((total - sum) * 100) / 100;
  const lastDate = rows.length ? rows.map((r) => r.dueDate).filter(Boolean).sort().pop() || start : start;
  const set = (key: number, patch: Partial<EditRow>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const add = (kind: PlanRow['kind'] = 'INSTALLMENT') => setRows([...rows, toEdit({ kind, description: '', dueDate: rows.length ? addMonths(lastDate, 1) : start, amount: '' })]);
  const addBulk = () => {
    const n = Math.min(240, Math.max(0, parseInt(bulkN) || 0));
    const every = Math.min(12, Math.max(1, parseInt(bulkEvery) || 1));
    const from = bulkFrom || (rows.length ? addMonths(lastDate, every) : start);
    const amt = num(bulkAmt) || (n > 0 && diff > 0 ? Math.floor(diff / n) : 0);
    if (!n) return;
    const made = Array.from({ length: n }, (_, i) => toEdit({ kind: 'INSTALLMENT', description: '', dueDate: addMonths(from, i * every), amount: amt ? String(amt) : '' }));
    setRows([...rows, ...made]);
    setBulkFrom('');
  };
  const fixLast = () => {
    if (!rows.length) return;
    const last = rows[rows.length - 1];
    set(last.key, { amount: String(Math.round((num(last.amount) + diff) * 100) / 100) });
  };
  const sorted = [...rows].map((r, i) => ({ r, i })).sort((a, b) => (a.r.dueDate || '9999').localeCompare(b.r.dueDate || '9999') || a.i - b.i);
  const outOfOrder = sorted.some((x, i) => x.i !== i);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2 items-center">
        {autoRows && autoRows.length > 0 && <button type="button" className="btn btn-sm" onClick={() => setRows(autoRows.map((r) => toEdit({ kind: r.kind, description: r.description, dueDate: r.dueDate, amount: r.amount })))}>Start from the automatic plan</button>}
        {rows.length === 0 && <button type="button" className="btn btn-sm" onClick={() => setRows([toEdit({ kind: 'DOWN_PAYMENT', description: '', dueDate: start, amount: '' })])}>+ {firstLabel}</button>}
        <button type="button" className="btn btn-sm" onClick={() => add()}>+ Add one payment</button>
        {rows.length > 0 && <button type="button" className="btn btn-sm text-[#B42318]" onClick={() => setRows([])}>Clear all</button>}
      </div>
      <details className="rounded-xl border border-[#E4E7EC] px-3 py-2 text-sm">
        <summary className="cursor-pointer font-semibold">+ Add many payments at once</summary>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end pt-2">
          <label className="label">How many<input className="input h-9" value={bulkN} onChange={(e) => setBulkN(e.target.value.replace(/\D/g, ''))} inputMode="numeric" aria-label="How many payments" /></label>
          <label className="label">Every<select className="input h-9" value={bulkEvery} onChange={(e) => setBulkEvery(e.target.value)} aria-label="Every how many months"><option value="1">month</option><option value="2">2 months</option><option value="3">3 months</option><option value="6">6 months</option><option value="12">year</option></select></label>
          <label className="label">Amount each<input className="input h-9" value={bulkAmt} onChange={(e) => setBulkAmt(e.target.value)} inputMode="numeric" placeholder={diff > 0 && parseInt(bulkN) ? String(Math.floor(diff / (parseInt(bulkN) || 1))) : ''} aria-label="Amount each" /></label>
          <label className="label">First due<input type="date" className="input h-9" value={bulkFrom} onChange={(e) => setBulkFrom(e.target.value)} aria-label="First due date" /></label>
          <button type="button" className="btn btn-sm h-9" onClick={addBulk}>Add</button>
        </div>
        <p className="text-xs muted pt-1">Empty amount = the remaining balance shared equally. Empty date = after the last payment.</p>
      </details>
      {rows.length > 0 && (
        <div className="border border-[#E4E7EC] rounded-xl overflow-x-auto max-h-[460px]">
          <table className="tbl min-w-[540px] [&_td]:!px-1.5 [&_th]:!px-1.5">
            <thead className="sticky top-0 z-[1]"><tr><th>#</th><th>Type</th><th>Description <span className="font-normal muted">(optional)</span></th><th>Due date</th><th className="num">Amount</th><th></th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.key}>
                  <td className="muted">{i + 1}</td>
                  <td><select className="input-sm w-[136px]" value={r.kind} onChange={(e) => set(r.key, { kind: e.target.value as PlanRow['kind'] })} aria-label={`Payment ${i + 1} type`}>{Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
                  <td><input className="input-sm w-full min-w-[110px]" value={r.description} maxLength={100} onChange={(e) => set(r.key, { description: e.target.value })} placeholder={KIND_LABEL[r.kind]} aria-label={`Payment ${i + 1} description`} /></td>
                  <td><input type="date" className="input-sm w-[138px]" value={r.dueDate} onChange={(e) => set(r.key, { dueDate: e.target.value })} aria-label={`Payment ${i + 1} due date`} /></td>
                  <td className="num"><input className="input-sm w-[108px] text-right" value={r.amount} onChange={(e) => set(r.key, { amount: e.target.value })} inputMode="numeric" aria-label={`Payment ${i + 1} amount`} /></td>
                  <td><button type="button" className="text-[#B42318] px-2 text-lg leading-none" onClick={() => setRows(rows.filter((x) => x.key !== r.key))} aria-label={`Remove payment ${i + 1}`}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className={`rounded-xl px-3 py-2.5 text-sm flex flex-wrap gap-x-6 gap-y-1 items-center ${Math.abs(diff) > 0.5 ? 'bg-[#FEF3F2] text-[#B42318]' : 'bg-[#ECFDF3] text-[#05603A]'}`}>
        <span>{rows.length} payment{rows.length === 1 ? '' : 's'} · added up <b>{money(sum)}</b></span>
        <span>Total price <b>{money(total)}</b></span>
        {Math.abs(diff) > 0.5
          ? <><b>{diff > 0 ? `Short by ${money(diff)}` : `Over by ${money(-diff)}`}</b>{rows.length > 0 && <button type="button" className="btn btn-sm" onClick={fixLast}>Put the difference in the last payment</button>}</>
          : <b>✓ Matches the total</b>}
      </div>
      {outOfOrder && <p className="text-xs muted -mt-1">Payments will be saved in date order.</p>}
    </div>
  );
}
