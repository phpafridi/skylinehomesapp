'use client';
import { useMemo, useState } from 'react';

export type GslOpt = { code: number; name: string; gl: string };

/** "Search GSL" box: type a name or code, pick from the list (same idea as the PHP hints list). */
export default function GslSearch({ options, name = 'gsl_code', autoFocus, initial, onChange }: { options: GslOpt[]; name?: string; autoFocus?: boolean; initial?: number | null; onChange?: (code: number | null) => void }) {
  const init = initial ? options.find((o) => o.code === initial) || null : null;
  const [text, setText] = useState(init ? `${init.code} · ${init.name}` : '');
  const [picked, setPicked] = useState<GslOpt | null>(init);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const list = useMemo(() => {
    const t = text.trim().toLowerCase();
    if (!t) return options.slice(0, 12);
    return options.filter((o) => String(o.code).includes(t) || o.name.toLowerCase().includes(t) || o.gl.toLowerCase().includes(t)).slice(0, 12);
  }, [text, options]);
  const pick = (o: GslOpt) => {
    setPicked(o);
    setText(`${o.code} · ${o.name}`);
    setOpen(false);
    onChange?.(o.code);
  };
  return (
    <div className="relative">
      <input type="hidden" name={name} value={picked?.code ?? ''} />
      <input
        className="input"
        value={text}
        autoFocus={autoFocus}
        autoComplete="off"
        placeholder="Type account name or code"
        aria-label="Search GSL"
        onChange={(e) => { setText(e.target.value); setPicked(null); setOpen(true); setHi(0); onChange?.(null); }}
        onFocus={() => setOpen(text.trim().length > 0 && !picked)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!open) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setHi(Math.min(hi + 1, list.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setHi(Math.max(hi - 1, 0)); }
          if (e.key === 'Enter' && list[hi]) { e.preventDefault(); pick(list[hi]); }
        }}
      />
      {open && list.length > 0 && (
        <ul className="absolute z-20 mt-1 w-full max-h-72 overflow-auto bg-white border border-[#E4E7EC] rounded-xl shadow-lg text-sm">
          {list.map((o, i) => (
            <li key={o.code}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(o)} className={`w-full text-left px-3 py-2 ${i === hi ? 'bg-brand-soft' : 'hover:bg-[#F9FAFB]'}`}>
                <b className="tabular-nums">{o.code}</b> · {o.name} <span className="muted">— {o.gl}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {text && !picked && !open && <p className="text-xs text-[#B42318] mt-1">Pick an account from the list</p>}
    </div>
  );
}
