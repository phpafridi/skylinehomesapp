'use client';
import { useState } from 'react';

type Preset = { name: string; color: string; accent: string };

const mix = (hex: string, to: number, t: number) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 'rgb(' + c.map((v) => Math.round(v + (to - v) * t)).join(',') + ')';
};

/** Colour pickers with ready-made sets and a small live preview of the menu and a button. */
export default function ThemeForm({ action, color, accent, presets, name }: {
  action: (fd: FormData) => void | Promise<void>; color: string; accent: string; presets: Preset[]; name: string;
}) {
  const [c, setC] = useState(color);
  const [a, setA] = useState(accent);
  const ok = (v: string) => /^#[0-9a-fA-F]{6}$/.test(v);
  const main = ok(c) ? c : color;
  const hi = ok(a) ? a : accent;
  const letters = (name.match(/\b[A-Za-z]/g) || ['S', 'H']).slice(0, 2).join('').toUpperCase();
  return (
    <form action={action} className="flex flex-wrap gap-6 items-start">
      <div className="flex flex-col gap-4 basis-80 grow">
        <div>
          <div className="text-[13px] font-semibold text-[#344054] mb-2">Ready-made</div>
          <div className="flex flex-wrap gap-2">
            {presets.map((p) => (
              <button type="button" key={p.name} onClick={() => { setC(p.color); setA(p.accent); }} title={p.name}
                className={`flex items-center gap-2 h-9 pl-1.5 pr-3 rounded-full border text-[13px] font-semibold ${main.toUpperCase() === p.color.toUpperCase() ? 'border-[#101828] ring-2 ring-[#101828]/10' : 'border-[#D0D5DD]'}`}>
                <span className="w-6 h-6 rounded-full border border-black/10" style={{ background: `linear-gradient(135deg, ${p.color} 60%, ${p.accent} 60%)` }} />{p.name}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="label">Main colour
            <span className="flex gap-2"><input type="color" value={main} onChange={(e) => setC(e.target.value)} className="h-11 w-14 rounded-lg border border-[#D0D5DD] p-1" aria-label="Main colour" /><input name="theme_color" className="input" value={c} onChange={(e) => setC(e.target.value)} /></span>
          </label>
          <label className="label">Highlight colour
            <span className="flex gap-2"><input type="color" value={hi} onChange={(e) => setA(e.target.value)} className="h-11 w-14 rounded-lg border border-[#D0D5DD] p-1" aria-label="Highlight colour" /><input name="accent_color" className="input" value={a} onChange={(e) => setA(e.target.value)} /></span>
          </label>
        </div>
        <p className="text-xs muted">Main colour: menu, buttons and links. Highlight colour: badge and small accents. Every user sees the new colours after saving.</p>
        <button className="btn btn-primary self-start">Save colours</button>
      </div>
      <div className="basis-64 grow max-w-[340px]">
        <div className="text-[13px] font-semibold text-[#344054] mb-2">Preview</div>
        <div className="rounded-2xl overflow-hidden border border-[#E4E7EC] flex h-[190px]">
          <div className="w-[120px] p-2.5 flex flex-col gap-1.5" style={{ background: mix(main, 0, 0.57) }}>
            <div className="flex items-center gap-1.5 mb-1"><span className="w-6 h-6 rounded-md grid place-items-center text-[9px] font-extrabold" style={{ background: hi, color: mix(main, 0, 0.57) }}>{letters}</span><span className="text-white text-[10px] font-bold truncate">{name}</span></div>
            <span className="rounded-md px-2 py-1 text-[10px] text-white font-semibold" style={{ background: mix(main, 0, 0.16) }}>Dashboard</span>
            <span className="px-2 py-1 text-[10px] text-white/80">Plots</span>
            <span className="px-2 py-1 text-[10px] text-white/80">Bookings</span>
          </div>
          <div className="grow bg-[#F6F7F9] p-3 flex flex-col gap-2">
            <b className="text-xs">Receive payment</b>
            <div className="rounded-lg border-2 p-2 text-[10px]" style={{ borderColor: main, background: mix(main, 255, 0.9) }}>Installment # 1 · Rs 1,100</div>
            <span className="rounded-lg text-white text-[10px] font-semibold text-center py-1.5 mt-auto" style={{ background: main }}>Save &amp; print</span>
            <span className="text-[10px] font-semibold" style={{ color: main }}>A link</span>
          </div>
        </div>
      </div>
    </form>
  );
}
