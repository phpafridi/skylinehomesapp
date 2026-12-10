import Link from 'next/link';

export function PageHeader({ title, sub, children, back }: { title: string; sub?: React.ReactNode; children?: React.ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="flex flex-col gap-2">
      {back && <Link href={back.href} className="link text-sm no-print">← {back.label}</Link>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1>{title}</h1>
          {sub && <p className="muted text-sm mt-1">{sub}</p>}
        </div>
        {children && <div className="flex flex-wrap gap-2 items-center no-print">{children}</div>}
      </div>
    </div>
  );
}

export function Msg({ sp }: { sp: { err?: string; ok?: string } }) {
  return (
    <>
      {sp.err && <div className="alert-err">{sp.err}</div>}
      {sp.ok && <div className="alert-ok">{sp.ok}</div>}
    </>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: 'red' }) {
  return (
    <div className={`rounded-2xl border p-4 flex flex-col gap-1 ${tone === 'red' ? 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]' : 'bg-white border-[#E4E7EC]'}`}>
      <span className={`text-[13px] ${tone ? '' : 'muted'}`}>{label}</span>
      <span className="text-2xl font-bold">{value}</span>
      {sub && <span className={`text-xs ${tone ? '' : 'muted'}`}>{sub}</span>}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="p-8 text-center muted text-sm">{children}</div>;
}

const STATUS: Record<string, string> = {
  AVAILABLE: 'b-green', BOOKED: 'b-amber', SOLD: 'b-navy', BLOCKED: 'b-gray',
  PENDING: 'b-amber', APPROVED: 'b-green', REJECTED: 'b-red', CANCELLED: 'b-gray',
  Paid: 'b-green', Overdue: 'b-red', Due: 'b-amber', Upcoming: 'b-gray', Partial: 'b-blue',
  Cancelled: 'b-red', Pending: 'b-gray', Forwarded: 'b-amber', Authenticated: 'b-green', Cancel: 'b-red', Trashed: 'b-red', Reopened: 'b-blue',
};
export function Badge({ s, label }: { s: string; label?: string }) {
  return <span className={`badge ${STATUS[s] || 'b-gray'}`}>{label ?? s.charAt(0) + s.slice(1).toLowerCase().replace('_', ' ')}</span>;
}
