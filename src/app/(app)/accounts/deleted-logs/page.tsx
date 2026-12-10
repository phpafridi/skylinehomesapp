import { canAny, requireUser } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { q } from '@/lib/db';
import { Empty, PageHeader } from '@/components/ui';

export default async function DeletedLogs() {
  const user = await requireUser();
  if (!canAny(user, 'acc.search', 'acc.authenticate', 'acc.vouchers', 'acc.trash')) redirect('/no-access');
  const rows = await q<{ id: number; mas_vch_id: number; RefNo: string; vchr_type: string; action: string; details: string; by_user: string; at: string }>(
    'SELECT * FROM fin_vch_deleted_log ORDER BY id DESC LIMIT 500',
  );
  return (
    <>
      <PageHeader title="Deleted Logs" sub="Trashed vouchers and deleted voucher lines. Nothing is lost without a record." />
      <section className="card">
        <div className="overflow-x-auto">
          <table className="tbl min-w-[800px]">
            <thead><tr><th>When</th><th>Voucher</th><th>Type</th><th>Action</th><th>Details</th><th>By</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}><td className="whitespace-nowrap">{r.at}</td><td>{r.RefNo || '#' + r.mas_vch_id}</td><td>{r.vchr_type}</td><td><span className={`badge ${r.action === 'Trashed' ? 'b-red' : 'b-amber'}`}>{r.action}</span></td><td className="whitespace-pre-line text-xs">{r.details}</td><td>{r.by_user}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <Empty>Nothing deleted yet.</Empty>}
      </section>
    </>
  );
}
