import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { exec } from '@/lib/db';
import { kindsFor, notifications, type NoteKind } from '@/lib/notifications';
import { PageHeader } from '@/components/ui';
import ExportButtons from '@/components/ExportButtons';

const LABEL: Record<NoteKind, string> = { booking: 'Bookings', payment: 'Payments', voucher: 'Vouchers', deleted: 'Deleted vouchers & lines', admin: 'Admin & security' };
const DOT: Record<NoteKind, string> = { booking: 'bg-[#2E90FA]', payment: 'bg-[#12B76A]', voucher: 'bg-[#F79009]', deleted: 'bg-[#F04438]', admin: 'bg-[#7A5AF8]' };

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ k?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const kinds = kindsFor(user);
  const kind = kinds.includes(sp.k as NoteKind) ? (sp.k as NoteKind) : null;
  const { items } = await notifications(user, { limit: 300, kind, days: 90 });
  await exec('UPDATE users SET notif_seen_at = NOW() WHERE id = ?', [user.id]); // opening this page reads them all
  return (
    <>
      <PageHeader title="Notifications" sub="Important activity by other users in the last 90 days.">
        <ExportButtons filename="notifications" />
      </PageHeader>
      <div className="flex gap-2 flex-wrap">
        <Link href="/notifications" className={`btn btn-sm ${!kind ? 'btn-primary' : ''}`}>All</Link>
        {kinds.map((k) => <Link key={k} href={`/notifications?k=${k}`} className={`btn btn-sm ${kind === k ? 'btn-primary' : ''}`}>{LABEL[k]}</Link>)}
      </div>
      <section className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="tbl min-w-[760px]" data-export>
            <thead><tr><th>When</th><th>What</th><th>Details</th><th>By</th><th></th></tr></thead>
            <tbody>
              {items.map((n) => (
                <tr key={n.key} className={n.unread ? 'bg-brand-soft/50' : ''}>
                  <td className="whitespace-nowrap">{n.at}</td>
                  <td className="whitespace-nowrap"><span className={`inline-block w-2.5 h-2.5 rounded-full mr-2 ${DOT[n.kind]}`} />{n.title}{n.unread && <span className="badge b-blue ml-2">New</span>}</td>
                  <td className="text-sm max-w-[420px] break-words">{n.message}</td>
                  <td>{n.mine ? 'You' : n.who}</td>
                  <td>{n.href && <Link href={n.href} className="btn btn-sm">Open</Link>}</td>
                </tr>
              ))}
              {items.length === 0 && <tr><td colSpan={5} className="text-center muted py-8">Nothing in the last 90 days.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
