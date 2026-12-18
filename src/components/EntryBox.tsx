'use client';
import { useEffect, useRef, useState } from 'react';
import { totals, voucherTypeFor, type ELine } from '@/lib/suggest';
import type { GslOpt } from './GslSearch';
import AccountPicker from './AccountPicker';

/**
 * "Accounting entry" box shown on society screens.
 * Shows the suggested Dr/Cr lines; users with "Make vouchers" can change them.
 * The voucher it makes goes to Authenticate Vouchers.
 */
export default function EntryBox({ suggestion, accounts, canEdit, defaultPost = true, note, offNote }: {
  suggestion: ELine[]; accounts: GslOpt[]; canEdit: boolean; defaultPost?: boolean; note?: string; offNote?: string;
}) {
  const [lines, setLines] = useState<ELine[]>(suggestion);
  const [custom, setCustom] = useState(false);
  const [post, setPost] = useState(defaultPost);
  const [editing, setEditing] = useState(false);
  const key = JSON.stringify(suggestion);
  const last = useRef(key);
  useEffect(() => {
    if (key !== last.current) {
      last.current = key;
      if (!custom) setLines(suggestion);
    }
  }, [key, custom, suggestion]);
  const shown = canEdit ? lines : suggestion;
  const t = totals(shown);
  const missing = shown.some((l) => !l.code && (l.dr || l.cr));
  const name = (c: number | null) => accounts.find((a) => a.code === c);
  const set = (i: number, patch: Partial<ELine>) => { setCustom(true); setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l))); };
  const num = (s: string) => Math.max(0, parseFloat(s.replace(/,/g, '')) || 0);

  const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  const problem0 = !t.balanced ? 'Debit and Credit must match' : missing ? (canEdit ? 'Choose an account for every line' : 'Account not linked yet. Untick “Make voucher now”; the accountant will post it later.') : '';

  const problem = problem0;
  const box = useRef<HTMLDivElement>(null);
  const [flash, setFlash] = useState(0);

  // point at the first line that needs fixing
  const showProblem = () => {
    setPost(true);
    if (canEdit) setEditing(true);
    setFlash((n) => n + 1);
    window.setTimeout(() => {
      const el = box.current;
      if (!el) return;
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const accounts = Array.from(el.querySelectorAll('input[aria-label="Account"]')) as HTMLInputElement[];
      const target = accounts.find((i) => !i.value) || (el.querySelector('input[aria-label="Debit"]') as HTMLInputElement | null) || (el.querySelector('input[type=checkbox]') as HTMLInputElement | null);
      target?.focus({ preventScroll: true });
    }, 120);
  };
  useEffect(() => {
    const on = () => showProblem();
    window.addEventListener('skyline:fix-entry', on);
    return () => window.removeEventListener('skyline:fix-entry', on);
  });
  // stop the form from saving a wrong entry
  useEffect(() => {
    const form = box.current?.closest('form');
    if (!form) return;
    const guard = (e: Event) => { if (post && problem && (t.dr > 0 || t.cr > 0)) { form.dataset.blocked = '1'; e.preventDefault(); e.stopImmediatePropagation(); showProblem(); } };
    form.addEventListener('submit', guard, true);
    return () => form.removeEventListener('submit', guard, true);
  });

  return (
    <div ref={box} className={`${flash && problem ? 'ring-4 ring-[#FECDCA] ' : ''}rounded-2xl border-2 p-4 flex flex-col gap-3 ${post ? (problem ? 'border-[#FDA29B] bg-[#FFFBFA]' : 'border-gold bg-[#FFFDF5]') : 'border-[#E4E7EC] bg-[#F9FAFB]'}`}>
      <input type="hidden" name="entry" value={JSON.stringify({ post, lines: shown })} />
      <div className="flex flex-wrap justify-between items-center gap-2">
        <b className="text-sm">Accounting entry {post && <span className="badge b-gray ml-1">{voucherTypeFor(shown)}</span>}</b>
        <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
          <input type="checkbox" checked={post} onChange={(e) => setPost(e.target.checked)} className="w-4 h-4 accent-brand" />
          Make voucher now
        </label>
      </div>
      {!post && <p className="text-xs muted">{offNote || 'No voucher now. It can be posted later from this record (“Post entry”).'}</p>}
      {post && !editing && (
        <>
          <div className="flex flex-col gap-1.5 text-sm">
            {shown.filter((l) => l.dr || l.cr).map((l, i) => (
              <div key={i} className="flex items-center gap-2 bg-white rounded-lg border border-[#EAECF0] px-3 py-2">
                <span className={`badge ${l.dr ? 'b-green' : 'b-amber'} w-[52px] justify-center`}>{l.dr ? 'Debit' : 'Credit'}</span>
                <span className="grow min-w-0 truncate">{l.code ? <><b className="tabular-nums">{l.code}</b> · {name(l.code)?.name}</> : <span className="text-[#B42318] font-semibold">No account linked</span>}</span>
                <b className="tabular-nums whitespace-nowrap">Rs {fmt(l.dr || l.cr)}</b>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 items-center text-xs">
            {canEdit && <button type="button" className="btn btn-sm" onClick={() => setEditing(true)}>Change entry</button>}
            {canEdit && custom && <button type="button" className="btn btn-sm" onClick={() => { setCustom(false); setLines(suggestion); }}>Reset to suggestion</button>}
            {problem ? <span className="font-semibold text-[#B42318]">{problem}</span> : <span className="muted">{note || 'Goes to Authenticate Vouchers for checking.'}</span>}
          </div>
        </>
      )}
      {post && editing && (
        <>
          <div className="flex flex-col gap-2">
            {lines.map((l, i) => (
              <div key={i} className="bg-white rounded-xl border border-[#EAECF0] p-3 flex flex-col gap-2">
                <div className="flex gap-2 items-start">
                  <div className="grow"><AccountPicker value={l.code} options={accounts} onPick={(code) => set(i, { code })} /></div>
                  <button type="button" className="btn btn-sm btn-danger" aria-label="Remove line" onClick={() => { setCustom(true); setLines(lines.filter((_, j) => j !== i)); }}>×</button>
                </div>
                <input className="input-sm" value={l.desc} onChange={(e) => set(i, { desc: e.target.value })} aria-label="Line description" placeholder="Description" />
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs font-semibold text-[#475467]">Debit<input className="input-sm text-right" value={l.dr || ''} onChange={(e) => set(i, { dr: num(e.target.value), cr: 0 })} aria-label="Debit" inputMode="decimal" /></label>
                  <label className="text-xs font-semibold text-[#475467]">Credit<input className="input-sm text-right" value={l.cr || ''} onChange={(e) => set(i, { cr: num(e.target.value), dr: 0 })} aria-label="Credit" inputMode="decimal" /></label>
                </div>
              </div>
            ))}
          </div>
          <div className="flex justify-between text-sm font-bold px-1"><span>Total</span><span className="tabular-nums">Debit {fmt(t.dr)} · Credit {fmt(t.cr)}</span></div>
          <div className="flex flex-wrap gap-2 items-center text-xs">
            <button type="button" className="btn btn-sm" onClick={() => { setCustom(true); setLines([...lines, { code: null, dr: 0, cr: 0, desc: lines[0]?.desc || '' }]); }}>+ Line</button>
            {custom && <button type="button" className="btn btn-sm" onClick={() => { setCustom(false); setLines(suggestion); }}>Reset to suggestion</button>}
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setEditing(false)}>Done</button>
            {problem && <span className="font-semibold text-[#B42318]">{problem}</span>}
          </div>
        </>
      )}
    </div>
  );
}
