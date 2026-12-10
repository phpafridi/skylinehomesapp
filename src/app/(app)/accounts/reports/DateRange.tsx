'use client';
import { useState } from 'react';

const iso = (d: Date) => d.toISOString().slice(0, 10);
function range(kind: string): [string, string] {
  const now = new Date(Date.now() + 5 * 3600 * 1000);
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const U = (yy: number, mm: number, dd: number) => new Date(Date.UTC(yy, mm, dd));
  switch (kind) {
    case 'today': return [iso(now), iso(now)];
    case 'week': { const d = (now.getUTCDay() + 6) % 7; return [iso(U(y, m, now.getUTCDate() - d)), iso(now)]; }
    case 'month': return [iso(U(y, m, 1)), iso(now)];
    case 'quarter': return [iso(U(y, Math.floor(m / 3) * 3, 1)), iso(now)];
    case 'year': return [iso(U(m >= 6 ? y : y - 1, 6, 1)), iso(now)]; // financial year Jul–Jun
    case 'lastmonth': return [iso(U(y, m - 1, 1)), iso(U(y, m, 0))];
    case 'lastyear': { const s = m >= 6 ? y - 1 : y - 2; return [iso(U(s, 6, 1)), iso(U(s + 1, 5, 30))]; }
    default: return [iso(U(y, m, 1)), iso(now)];
  }
}
const QUICK = [['today', 'Today'], ['week', 'This Week'], ['month', 'This Month'], ['quarter', 'This Quarter'], ['year', 'This Fin. Year'], ['lastmonth', 'Last Month'], ['lastyear', 'Last Fin. Year']];

export default function DateRange({ from, to }: { from: string; to: string }) {
  const [f, setF] = useState(from);
  const [t, setT] = useState(to);
  const [on, setOn] = useState('');
  return (
    <div className="card-pad flex flex-col gap-3">
      <b className="text-sm">Report Date Range</b>
      <div className="flex flex-wrap gap-3 items-end">
        <label className="label">From<input type="date" name="from" className="input" value={f} onChange={(e) => { setF(e.target.value); setOn(''); }} required /></label>
        <label className="label">To<input type="date" name="to" className="input" value={t} onChange={(e) => { setT(e.target.value); setOn(''); }} required /></label>
        <div className="flex flex-wrap gap-1.5">
          {QUICK.map(([k, l]) => (
            <button key={k} type="button" className={`pill ${on === k ? 'pill-on' : ''}`} onClick={() => { const [a, b] = range(k); setF(a); setT(b); setOn(k); }}>{l}</button>
          ))}
        </div>
      </div>
    </div>
  );
}
