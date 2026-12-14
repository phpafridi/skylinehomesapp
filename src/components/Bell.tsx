'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

type Note = { key: string; kind: 'booking' | 'payment' | 'voucher' | 'deleted' | 'admin'; title: string; message: string; who: string; at: string; href: string | null; unread: boolean; mine?: boolean };

const KIND: Record<Note['kind'], { label: string; dot: string }> = {
  booking: { label: 'Bookings', dot: 'bg-[#2E90FA]' },
  payment: { label: 'Payments', dot: 'bg-[#12B76A]' },
  voucher: { label: 'Vouchers', dot: 'bg-[#F79009]' },
  deleted: { label: 'Deleted', dot: 'bg-[#F04438]' },
  admin: { label: 'Admin', dot: 'bg-[#7A5AF8]' },
};

const ago = (at: string) => {
  const s = (Date.now() - new Date(at.replace(' ', 'T')).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return at.slice(0, 10);
};

/** Bell with the number of new important activities; opens a list. Checks again every minute. */
export default function Bell() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ items: Note[]; unread: number }>({ items: [], unread: 0 });
  const [tab, setTab] = useState<'all' | Note['kind']>('all');
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/notifications', { cache: 'no-store' });
      if (r.ok) setData(await r.json());
    } catch { /* offline: try again next time */ }
  }, []);

  useEffect(() => {
    load();
    const t = window.setInterval(load, 60_000);
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => { window.clearInterval(t); window.removeEventListener('focus', onFocus); };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const markRead = async () => {
    await fetch('/api/notifications', { method: 'POST' }).catch(() => null);
    setData((d) => ({ unread: 0, items: d.items.map((n) => ({ ...n, unread: false })) }));
  };

  const kinds = Array.from(new Set(data.items.map((n) => n.kind)));
  const list = data.items.filter((n) => tab === 'all' || n.kind === tab);

  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => { setOpen(!open); if (!open) load(); }} aria-label={`Notifications${data.unread ? `, ${data.unread} new` : ''}`}
        className="relative w-9 h-9 rounded-lg grid place-items-center text-white/80 hover:bg-brand-mid hover:text-white">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
        {data.unread > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#F04438] text-white text-[10px] font-bold grid place-items-center">{data.unread > 99 ? '99+' : data.unread}</span>}
      </button>
      {open && (
        <div className="absolute left-0 top-11 z-50 w-[400px] max-w-[calc(100vw-24px)] card shadow-xl overflow-hidden text-[#101828]">
          <div className="px-4 py-3 flex items-center justify-between border-b border-[#EAECF0]">
            <b>Notifications</b>
            {data.unread > 0 ? <button type="button" onClick={markRead} className="link text-xs">Mark all as read</button> : <span className="text-xs muted">All caught up</span>}
          </div>
          {kinds.length > 1 && (
            <div className="px-3 py-2 flex gap-1.5 flex-wrap border-b border-[#EAECF0]">
              {(['all', ...kinds] as const).map((k) => (
                <button type="button" key={k} onClick={() => setTab(k)} className={`h-7 px-2.5 rounded-full text-xs font-semibold border ${tab === k ? 'bg-brand border-brand text-white' : 'bg-white border-[#D0D5DD] text-[#344054]'}`}>
                  {k === 'all' ? 'All' : KIND[k].label}
                </button>
              ))}
            </div>
          )}
          <div className="max-h-[60vh] overflow-y-auto">
            {list.map((n) => {
              const body = (
                <div className={`px-4 py-3 flex gap-3 border-b border-[#F2F4F7] ${n.unread ? 'bg-brand-soft/60' : 'bg-white'} hover:bg-[#F9FAFB]`}>
                  <span className={`mt-1.5 w-2.5 h-2.5 rounded-full shrink-0 ${KIND[n.kind].dot}`} aria-hidden />
                  <div className="min-w-0 grow">
                    <div className="flex justify-between gap-2"><b className="text-sm">{n.title}</b><span className="text-[11px] muted whitespace-nowrap">{ago(n.at)}</span></div>
                    {n.message && <div className="text-xs text-[#475467] break-words">{n.message}</div>}
                    <div className="text-[11px] muted mt-0.5">by {n.mine ? 'you' : n.who}</div>
                  </div>
                  {n.unread && <span className="mt-1.5 w-2 h-2 rounded-full bg-brand shrink-0" aria-label="new" />}
                </div>
              );
              return n.href ? <a key={n.key} href={n.href} onClick={() => setOpen(false)} className="block">{body}</a> : <div key={n.key}>{body}</div>;
            })}
            {list.length === 0 && <div className="px-4 py-8 text-center text-sm muted">No notifications in the last 30 days.</div>}
          </div>
          <a href="/notifications" className="block text-center text-sm font-semibold text-brand py-2.5 border-t border-[#EAECF0] hover:bg-[#F9FAFB]">See all</a>
        </div>
      )}
    </div>
  );
}
