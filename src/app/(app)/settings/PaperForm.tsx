'use client';
/* eslint-disable @next/next/no-img-element */
import { useState } from 'react';
import { DEFAULT_PAPER, PAPER_LIMITS, slipHeight, type DocGroup, type PaperStyle, type PaperStyles } from '@/lib/printstyle-shared';

const TAB: Record<DocGroup, string> = { files: 'Letterhead (file documents)', vouchers: 'Voucher paper (receipts & vouchers)' };

function Mm({ label, value, k, onChange, hint }: { label: string; value: number; k: keyof typeof PAPER_LIMITS; onChange: (v: number) => void; hint?: string }) {
  const [lo, hi] = PAPER_LIMITS[k];
  const set = (v: number) => onChange(Math.min(hi, Math.max(lo, Math.round(v))));
  return (
    <div className="text-sm flex flex-col gap-1">
      <span className="font-semibold">{label}</span>
      <div className="flex items-center gap-1">
        <button type="button" className="btn btn-sm w-9 px-0" onClick={() => set(value - 1)} aria-label={`${label} less`}>−</button>
        <input type="number" className="input h-9 w-20 text-center" value={value} min={lo} max={hi} onChange={(e) => set(Number(e.target.value))} aria-label={label} />
        <button type="button" className="btn btn-sm w-9 px-0" onClick={() => set(value + 1)} aria-label={`${label} more`}>+</button>
        <span className="muted text-xs ml-1">mm</span>
      </div>
      {hint && <span className="text-xs muted">{hint}</span>}
    </div>
  );
}

/** A4 drawn to scale: the paper picture, and dashed boxes where the text will print. */
function Sheet({ g, p, bg }: { g: DocGroup; p: PaperStyle; bg: string | null }) {
  const W = 300; // px for 210 mm
  const k = W / 210;
  const lines = (n: number) => Array.from({ length: n }, (_, i) => <div key={i} className="h-[5px] rounded bg-[#98A2B3]/60 mb-[5px]" style={{ width: `${[92, 70, 85, 60, 78, 88, 66, 90][i % 8]}%` }} />);
  return (
    <div className="relative bg-white border border-[#D0D5DD] shadow-sm mx-auto overflow-hidden" style={{ width: W, height: 297 * k, backgroundImage: bg ? `url(${bg})` : undefined, backgroundSize: '100% 100%' }}>
      {g === 'files' ? (
        <div className="absolute border-2 border-dashed border-[#D92D20] bg-white/40 p-2" style={{ top: p.top * k, left: p.left * k, right: p.right * k, bottom: p.bottom * k }}>
          {p.title && <div className="mx-auto mb-2 w-24 h-3 border border-[#101828]" />}
          {lines(12)}
        </div>
      ) : (
        Array.from({ length: p.slips }, (_, i) => {
          const h = slipHeight(p) * k;
          const top = p.top * k + i * h;
          return (
            <div key={i} className="absolute left-0 right-0 border-t border-dotted border-[#667085]" style={{ top, height: h }}>
              <div className="absolute border-2 border-dashed border-[#D92D20] bg-white/40 p-1.5" style={{ top: p.slipTop * k, left: p.left * k, right: p.right * k, bottom: p.bottom * k }}>{lines(5)}</div>
            </div>
          );
        })
      )}
      {!bg && <div className="absolute inset-x-0 bottom-1 text-center text-[10px] muted">Upload a picture of the blank paper to line up exactly</div>}
    </div>
  );
}

export default function PaperForm({ action, initial, bg, samples }: {
  action: (fd: FormData) => void; initial: PaperStyles; bg: Record<DocGroup, string | null>; samples: Record<DocGroup, { href: string; label: string }[]>;
}) {
  const [paper, setPaper] = useState<PaperStyles>(initial);
  const [g, setG] = useState<DocGroup>('files');
  const p = paper[g];
  const set = (patch: Partial<PaperStyle>) => setPaper({ ...paper, [g]: { ...p, ...patch, ...(patch.slips ? { copies: Math.min(p.copies, patch.slips) } : {}) } });
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="paper" value={JSON.stringify(paper)} />
      <div className="flex flex-wrap gap-2" role="tablist">
        {(['files', 'vouchers'] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={g === k} onClick={() => setG(k)} className={`pill ${g === k ? 'pill-on' : ''}`}>{TAB[k]}{paper[k].on ? ' · on' : ''}</button>
        ))}
      </div>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_auto] gap-6 items-start">
        <div className="flex flex-col gap-4">
          <label className="flex items-start gap-2 text-sm font-semibold rounded-xl border border-[#E4E7EC] p-3">
            <input type="checkbox" className="mt-0.5" checked={p.on} onChange={(e) => set({ on: e.target.checked })} />
            <span>Print on my pre-printed {g === 'files' ? 'letterhead' : 'voucher paper'}
              <span className="block text-xs font-normal muted">{g === 'files'
                ? 'Application, membership, oath, plan, statement and letters print only their text and tables. Your name, logo and watermark are not printed: the paper has them.'
                : 'Receipts print one copy per slip; CPV / CRV / BPV / BRV / JV vouchers print in the slips too. Only the text and table are printed.'}</span></span>
          </label>
          <fieldset className={`flex flex-col gap-4 ${p.on ? '' : 'opacity-50'}`} disabled={!p.on}>
            {g === 'vouchers' && (
              <div className="text-sm flex flex-col gap-1.5">
                <span className="font-semibold">Slips on one A4 sheet</span>
                <div className="flex gap-1.5">{[1, 2, 3].map((n) => <button key={n} type="button" className={`btn btn-sm ${p.slips === n ? 'btn-primary' : ''}`} onClick={() => set({ slips: n })}>{n}</button>)}</div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-4">
              {g === 'files' ? (
                <>
                  <Mm label="Space for the header (top)" k="top" value={p.top} onChange={(v) => set({ top: v })} hint="From the paper's top edge to where text starts" />
                  <Mm label="Bottom" k="bottom" value={p.bottom} onChange={(v) => set({ bottom: v })} hint="Keeps a printed footer clear" />
                </>
              ) : (
                <>
                  <Mm label="Space for each slip's header" k="slipTop" value={p.slipTop} onChange={(v) => set({ slipTop: v })} hint={`Each slip is ${slipHeight(p).toFixed(1)} mm tall`} />
                  <Mm label="Move whole sheet down" k="top" value={p.top} onChange={(v) => set({ top: v })} hint="If the printer starts too high" />
                  <Mm label="Bottom of each slip" k="bottom" value={p.bottom} onChange={(v) => set({ bottom: v })} />
                </>
              )}
              <Mm label="Left" k="left" value={p.left} onChange={(v) => set({ left: v })} />
              <Mm label="Right" k="right" value={p.right} onChange={(v) => set({ right: v })} />
            </div>
            {g === 'vouchers' && p.slips > 1 && (
              <div className="text-sm flex flex-col gap-1.5">
                <span className="font-semibold">Copies of a CPV / CRV / BPV / BRV / JV voucher on one sheet</span>
                <div className="flex gap-1.5">{Array.from({ length: p.slips }, (_, i) => i + 1).map((n) => <button key={n} type="button" className={`btn btn-sm ${p.copies === n ? 'btn-primary' : ''}`} onClick={() => set({ copies: n })}>{n}</button>)}</div>
                <span className="text-xs muted">Receipts always fill every slip (Book Leaf, Customer File, Office File).</span>
              </div>
            )}
            <div className="flex flex-col gap-2 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={p.title} onChange={(e) => set({ title: e.target.checked })} />Also print the document title ({g === 'files' ? 'e.g. “Membership Form”' : 'e.g. “Cash Payment Voucher”'})</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={p.bg} onChange={(e) => set({ bg: e.target.checked })} />Show the paper picture behind the page on screen (never printed)</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={p.pdfBg} onChange={(e) => set({ pdfBg: e.target.checked })} />Put the paper picture in PDFs sent on WhatsApp</label>
            </div>
          </fieldset>
          <div className="flex flex-wrap gap-2 items-center">
            <button className="btn btn-primary">Save paper settings</button>
            <button type="button" className="btn" onClick={() => set({ ...DEFAULT_PAPER[g], on: p.on })}>Reset sizes</button>
            {samples[g].map((s) => <a key={s.href} href={s.href} target="_blank" rel="noopener" className="link text-sm">Test: {s.label} ↗</a>)}
          </div>
          <div className="rounded-xl bg-[#FFFAEB] border border-[#FEDF89] p-3 text-xs text-[#93370D] leading-relaxed">
            <b>When printing:</b> put the paper in the printer the right way up. In the print window choose <b>Scale: 100%</b> (not “Fit to page”), turn off <b>Headers and footers</b> and <b>Background graphics</b>. Print one test page on plain paper, hold it against the printed paper to the light, and move by a few mm if needed.
          </div>
        </div>
        <div className="flex flex-col gap-2 items-center">
          <Sheet g={g} p={p} bg={bg[g]} />
          <span className="text-xs muted">Red box = where the text prints</span>
        </div>
      </div>
    </form>
  );
}
