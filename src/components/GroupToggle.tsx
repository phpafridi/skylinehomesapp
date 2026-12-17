'use client';
import { useEffect, useState } from 'react';

const KEY = 'skyline-coa-closed';
const closedSet = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch { return new Set(); } };

/** Expand / collapse the sub-accounts of a group in Charts of Accounts (rows marked data-parent). Remembered in this browser. */
export default function GroupToggle({ code, count }: { code: number; count: number }) {
  const [open, setOpen] = useState(true);
  const apply = (o: boolean) => document.querySelectorAll<HTMLElement>(`[data-parent="${code}"]`).forEach((r) => { r.hidden = !o; });
  useEffect(() => { if (closedSet().has(String(code))) { setOpen(false); apply(false); } }, [code]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = () => {
    const o = !open;
    setOpen(o); apply(o);
    try { const s = closedSet(); if (o) s.delete(String(code)); else s.add(String(code)); localStorage.setItem(KEY, JSON.stringify([...s])); } catch { /* not remembered */ }
  };
  return (
    <button type="button" onClick={toggle} aria-expanded={open} title={open ? 'Collapse' : `Show ${count} sub-accounts`}
      className="inline-grid place-items-center w-6 h-6 mr-1 rounded-md border border-[#D0D5DD] bg-white text-[11px] text-[#344054] hover:border-brand align-middle">
      <span aria-hidden className={`transition-transform ${open ? 'rotate-90' : ''}`}>▶</span>
      <span className="sr-only">{open ? 'Collapse' : 'Expand'} sub-accounts</span>
    </button>
  );
}
