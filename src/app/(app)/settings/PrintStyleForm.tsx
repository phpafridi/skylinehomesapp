'use client';
import { useState } from 'react';
import { LogoBeside, LogoLine, Watermark } from '@/components/DocBrand';
import { DEFAULT_PRINT_STYLE, GROUP_HINT, GROUP_LABEL, LIMITS, type DocGroup, type LogoAlign, type PrintStyle, type PrintStyles } from '@/lib/printstyle-shared';

const ALIGNS: { v: LogoAlign; l: string }[] = [
  { v: 'beside', l: 'Beside name' },
  { v: 'left', l: 'Left' },
  { v: 'center', l: 'Centre' },
  { v: 'right', l: 'Right' },
];

function Slider({ label, value, range, unit, onChange }: { label: string; value: number; range: readonly [number, number]; unit: string; onChange: (v: number) => void }) {
  return (
    <label className="text-sm flex flex-col gap-1">
      <span className="flex justify-between"><span className="font-semibold">{label}</span><span className="tabular-nums muted">{value}{unit}</span></span>
      <input type="range" min={range[0]} max={range[1]} value={value} onChange={(e) => onChange(Number(e.target.value))} className="accent-[rgb(var(--brand))]" aria-label={label} />
    </label>
  );
}

/** A small, life-size top of a page, so changes can be seen before saving. */
function Preview({ g, s, src, project, address }: { g: DocGroup; s: PrintStyle; src: string | null; project: string; address: string }) {
  return (
    <div className="rounded-xl border border-[#D0D5DD] bg-[#F2F4F7] p-3 overflow-hidden">
      <div className="bg-white shadow-sm mx-auto relative overflow-hidden text-[#101828]" style={{ width: '100%', maxWidth: 560, minHeight: 330, padding: 24 }}>
        <Watermark s={s} src={src} />
        <div className="relative z-[1]">
          {g === 'files' ? (
            <div className="text-center border-b-2 border-[#101828] pb-3 mb-3">
              <LogoLine s={s} src={src} />
              <div className="flex items-center justify-center gap-3">
                <LogoBeside s={s} src={src} />
                <div><div className="text-lg font-extrabold uppercase tracking-wide">{project}</div><div className="text-[10px]">{address}</div></div>
              </div>
              <div className="inline-block mt-2 px-3 py-0.5 bg-[#101828] text-white font-bold text-[11px] uppercase tracking-wider">Membership Form</div>
            </div>
          ) : (
            <div className="border-2 border-[#101828] p-3 text-[11px]">
              <LogoLine s={s} src={src} />
              <div className="flex justify-between items-start">
                <div className="flex items-center gap-2.5"><LogoBeside s={s} src={src} /><div><div className="font-extrabold uppercase text-sm">{project}</div><div className="text-[10px]">{address}</div></div></div>
                <div className="font-bold uppercase bg-[#101828] text-white px-2 py-0.5 text-[10px]">Customer File</div>
              </div>
            </div>
          )}
          <div className="flex flex-col gap-2 mt-3">
            {[92, 80, 86, 60, 74, 88].map((w, i) => <div key={i} className="h-2 rounded bg-[#E4E7EC]" style={{ width: `${w}%` }} />)}
          </div>
        </div>
      </div>
      {!src && <p className="text-xs text-[#B54708] mt-2">No picture yet: upload the main logo in Theme, or a picture just for these documents below.</p>}
    </div>
  );
}

export default function PrintStyleForm({ action, initial, src, project, address }: {
  action: (fd: FormData) => void; initial: PrintStyles; src: Record<DocGroup, string | null>; project: string; address: string;
}) {
  const [styles, setStyles] = useState<PrintStyles>(initial);
  const [g, setG] = useState<DocGroup>('files');
  const s = styles[g];
  const set = (patch: Partial<PrintStyle>) => setStyles({ ...styles, [g]: { ...s, ...patch } });
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="style" value={JSON.stringify(styles)} />
      <div className="flex flex-wrap gap-2" role="tablist">
        {(['files', 'vouchers'] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={g === k} onClick={() => setG(k)} className={`pill ${g === k ? 'pill-on' : ''}`}>{GROUP_LABEL[k]}</button>
        ))}
      </div>
      <p className="text-xs muted -mt-2">{GROUP_HINT[g]}</p>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] gap-5 items-start">
        <div className="flex flex-col gap-4">
          <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={s.show} onChange={(e) => set({ show: e.target.checked })} />Show the logo at the top</label>
          <fieldset className={`flex flex-col gap-4 ${s.show ? '' : 'opacity-50 pointer-events-none'}`} disabled={!s.show}>
            <Slider label="Size" value={s.size} range={LIMITS.size} unit=" px" onChange={(v) => set({ size: v })} />
            <div className="text-sm flex flex-col gap-1.5">
              <span className="font-semibold">Position</span>
              <div className="flex flex-wrap gap-1.5">
                {ALIGNS.map((a) => <button key={a.v} type="button" onClick={() => set({ align: a.v, x: 0, y: 0 })} className={`btn btn-sm ${s.align === a.v ? 'btn-primary' : ''}`} aria-pressed={s.align === a.v}>{a.l}</button>)}
              </div>
            </div>
            <Slider label="Move left / right" value={s.x} range={LIMITS.x} unit=" px" onChange={(v) => set({ x: v })} />
            <Slider label="Move up / down" value={s.y} range={LIMITS.y} unit=" px" onChange={(v) => set({ y: v })} />
          </fieldset>
          <div className="border-t border-[#EAECF0] pt-4 flex flex-col gap-4">
            <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={s.wm} onChange={(e) => set({ wm: e.target.checked })} />Faint picture behind the page (watermark)</label>
            <fieldset className={`flex flex-col gap-4 ${s.wm ? '' : 'opacity-50 pointer-events-none'}`} disabled={!s.wm}>
              <Slider label="Watermark size" value={s.wmSize} range={LIMITS.wmSize} unit="% of width" onChange={(v) => set({ wmSize: v })} />
              <Slider label="Watermark strength" value={s.wmOpacity} range={LIMITS.wmOpacity} unit="%" onChange={(v) => set({ wmOpacity: v })} />
            </fieldset>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary">Save layout</button>
            <button type="button" className="btn" onClick={() => set(DEFAULT_PRINT_STYLE[g])}>Reset {GROUP_LABEL[g].toLowerCase()}</button>
          </div>
        </div>
        <Preview g={g} s={s} src={src[g]} project={project} address={address} />
      </div>
    </form>
  );
}
