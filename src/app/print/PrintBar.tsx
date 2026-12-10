'use client';
import Link from 'next/link';

export default function PrintBar({ back, note }: { back?: { href: string; label: string }; note?: string }) {
  return (
    <div className="no-print sticky top-0 z-10 bg-white border-b border-[#E4E7EC] px-6 py-3 flex flex-wrap gap-3 items-center">
      {back && <Link href={back.href} className="link text-sm">← {back.label}</Link>}
      {note && <span className="text-sm font-semibold text-[#05603A]">{note}</span>}
      <button className="btn btn-primary btn-sm ml-auto" onClick={() => window.print()}>Print</button>
    </div>
  );
}
