'use client';
import { useState } from 'react';

/** Total plots, editable. When the number changes, choose which size and block the plots are added to (or taken from). */
export default function TotalPlots({ current, cats, blocks }: {
  current: number; cats: { id: number; name: string; plots: number }[]; blocks: { id: number; label: string }[];
}) {
  const [v, setV] = useState(String(current));
  const n = Math.round(Number(v));
  const diff = Number.isFinite(n) ? n - current : 0;
  return (
    <div className="label col-span-3 sm:col-span-1">
      Total plots
      <input name="total_plots" className="input" inputMode="numeric" value={v} onChange={(e) => setV(e.target.value.replace(/[^0-9]/g, ''))} aria-label="Total plots" />
      {diff === 0 ? (
        <span className="text-xs font-normal muted">Now {current}. Type a bigger number to add plots, or a smaller one to remove free plots.</span>
      ) : (
        <div className="flex flex-col gap-1.5 rounded-lg border border-[#FEDF89] bg-[#FFFAEB] p-2 text-xs font-normal">
          <b className="text-[#93370D]">{diff > 0 ? `${diff} new plot${diff > 1 ? 's' : ''}` : `${-diff} free plot${diff < -1 ? 's' : ''} removed`}</b>
          <label className="flex flex-col gap-0.5">Size<select name="plots_cat" className="input h-9 text-sm">{cats.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.plots})</option>)}</select></label>
          {diff > 0 && <label className="flex flex-col gap-0.5">In block<select name="plots_block" className="input h-9 text-sm">{blocks.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></label>}
          {diff > 0 && <label className="flex flex-col gap-0.5">Type<select name="plots_type" className="input h-9 text-sm"><option value="RESIDENTIAL">Residential</option><option value="COMMERCIAL">Commercial</option></select></label>}
          {diff < 0 && <span className="muted">Only never-booked, unreserved plots are removed, highest numbers first.</span>}
        </div>
      )}
    </div>
  );
}
