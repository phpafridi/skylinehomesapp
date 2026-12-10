'use client';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';

export default function NavLink({ href, label, badge, icon, exact }: { href: string; label: string; badge?: number; icon?: React.ReactNode; exact?: boolean }) {
  const path = usePathname();
  const sp = useSearchParams();
  const [base, query] = href.split('?');
  let on = exact ? path === base : path === base || path.startsWith(base + '/');
  if (on && query) {
    const want = new URLSearchParams(query);
    want.forEach((v, k) => { if (sp.get(k) !== v) on = false; });
  }
  return (
    <Link
      href={href}
      className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm ${on ? 'bg-brand-sel text-white font-semibold' : 'text-white/80 font-medium hover:bg-brand-mid'}`}
    >
      {icon}
      <span className="truncate">{label}</span>
      {badge ? <span className="ml-auto min-w-5 h-5 px-1.5 rounded-full bg-gold text-brand-night text-[11px] font-bold flex items-center justify-center">{badge}</span> : null}
    </Link>
  );
}
