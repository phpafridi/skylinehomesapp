'use client';
import { useMemo, useState } from 'react';
import type { GslOpt } from './GslSearch';

/** Small searchable account box for entry lines. */
export default function AccountPicker({ value, options, onPick }: { value: number | null; options: GslOpt[]; onPick: (code: number | null) => void }) {
  const cur = options.find((o) => o.code === value) || null;
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const list = useMemo(() => {
    const t = text.trim().toLowerCase();
    return (t ? options.filter((o) => String(o.code).includes(t) || o.name.toLowerCase().includes(t) || o.gl.toLowerCase().includes(t)) : options).slice(0, 10);
  }, [text, options]);
  return (
    <div className="relative min-w-[240px]">
      <input
        className={`input-sm ${!value ? 'border-[#F04438] bg-[#FEF3F2]' : ''}`}
        value={open ? text : cur ? `${cur.code} · ${cur.name}` : ''}
        placeholder="Choose account…"
        aria-label="Account"
        onFocus={() => { setText(''); setOpen(true); }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => setText(e.target.value)}
      />
      {open && (
        <ul className="absolute z-30 mt-1 w-[420px] max-h-64 overflow-auto bg-white border border-[#E4E7EC] rounded-xl shadow-lg text-sm">
          {list.map((o) => (
            <li key={o.code}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onPick(o.code); setOpen(false); }} className="w-full text-left px-3 py-2 hover:bg-brand-soft">
                <b className="tabular-nums">{o.code}</b> · {o.name} <span className="muted">— {o.gl}</span>
              </button>
            </li>
          ))}
          {list.length === 0 && <li className="px-3 py-2 muted">No account found. Create it in Charts of Accounts.</li>}
        </ul>
      )}
    </div>
  );
}
