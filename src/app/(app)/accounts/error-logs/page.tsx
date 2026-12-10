import { canAny, requireUser } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { q } from '@/lib/db';
import { Empty, Msg, PageHeader } from '@/components/ui';
import { resolveError } from '../actions';

export default async function ErrorLogs({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string; all?: string }> }) {
  const user = await requireUser();
  if (!canAny(user, 'acc.search', 'acc.authenticate', 'acc.vouchers', 'acc.trash')) redirect('/no-access');
  const sp = await searchParams;
  const rows = await q<{ id: number; mas_vch_id: number; expected_type: string; actual_type: string; error_msg: string; detected_by: string; detected_at: string; resolved: number; resolved_by: string | null }>(
    `SELECT * FROM fin_vch_error_log ${sp.all ? '' : 'WHERE resolved = 0'} ORDER BY id DESC LIMIT 500`,
  );
  return (
    <>
      <PageHeader title="Error Logs" sub="Blocked submissions: type mismatch, single-line and unbalanced vouchers.">
        <a href={sp.all ? '/accounts/error-logs' : '/accounts/error-logs?all=1'} className="btn btn-sm">{sp.all ? 'Show open only' : 'Show resolved too'}</a>
      </PageHeader>
      <Msg sp={sp} />
      <section className="card">
        <div className="overflow-x-auto">
          <table className="tbl min-w-[800px]">
            <thead><tr><th>When</th><th>Voucher #</th><th>Expected</th><th>Actual</th><th>Error</th><th>User</th><th></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap">{r.detected_at}</td><td>{r.mas_vch_id}</td><td>{r.expected_type}</td><td>{r.actual_type}</td>
                  <td className="text-[#B42318]">{r.error_msg}</td><td>{r.detected_by}</td>
                  <td>{r.resolved ? <span className="badge b-green">Resolved · {r.resolved_by}</span> : <form action={resolveError}><input type="hidden" name="id" value={r.id} /><button className="btn btn-sm">Mark resolved</button></form>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <Empty>No errors.</Empty>}
      </section>
    </>
  );
}
