import Link from 'next/link';
import { can, canAny, canAnyVoucher, canVoucher, requireUser } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { q } from '@/lib/db';
import { dmy, money } from '@/lib/format';
import { Empty, Msg, PageHeader } from '@/components/ui';
import { voucherRows } from '../list';
import { submitVoucher, trashVoucher } from '../actions';

export default async function Reopened({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string }> }) {
  const user = await requireUser();
  if (!canAny(user, 'acc.search', 'acc.reopen') && !canAnyVoucher(user)) redirect('/no-access');
  const sp = await searchParams;
  const rows = await voucherRows("m.A_T = 'Reopened'", [], 500);
  const reasons = rows.length
    ? await q<{ mas_vch_id: number; request_reason: string; who_requested: string; request_DD: string }>(
        `SELECT e.mas_vch_id, e.request_reason, e.who_requested, e.request_DD FROM fin_vch_mas_edit e
          JOIN (SELECT mas_vch_id, MAX(request_id) AS rid FROM fin_vch_mas_edit GROUP BY mas_vch_id) x ON x.rid = e.request_id
          WHERE e.mas_vch_id IN (${rows.map(() => '?').join(',')})`,
        rows.map((r) => r.mas_vch_id),
      )
    : [];
  const why = new Map(reasons.map((r) => [r.mas_vch_id, r]));
  return (
    <>
      <PageHeader title="Reopened Vouchers" sub="Vouchers opened again for correction. Modify and submit again, or trash a wrong one." />
      <Msg sp={sp} />
      <section className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="tbl min-w-[900px]">
            <thead><tr><th>Voucher#</th><th>Date</th><th>Type</th><th>Payee</th><th>Reason</th><th className="num">Amount</th><th></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.mas_vch_id}>
                  <td className="font-semibold">{r.RefNo}</td>
                  <td>{dmy(r.VoucherDate)}</td>
                  <td>{r.vchr_type}</td>
                  <td>{r.Payee}</td>
                  <td className="max-w-sm">{why.get(r.mas_vch_id)?.request_reason}<div className="text-xs muted">by {why.get(r.mas_vch_id)?.who_requested}</div></td>
                  <td className="num">{money(r.td)}</td>
                  <td>
                    <div className="flex gap-1.5 justify-end">
                      {canVoucher(user, r.vchr_type) && <Link href={`/accounts/voucher/${r.vchr_type}/${r.mas_vch_id}`} className="btn btn-sm">Modify it</Link>}
                      {canVoucher(user, r.vchr_type) && <form action={submitVoucher}><input type="hidden" name="id" value={r.mas_vch_id} /><input type="hidden" name="from" value="reopened" /><button className="btn btn-sm btn-primary">Submit it</button></form>}
                      {can(user, 'acc.trash') && <form action={trashVoucher}><input type="hidden" name="id" value={r.mas_vch_id} /><input type="hidden" name="from" value="reopened" /><button className="btn btn-sm btn-danger">Trash it</button></form>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <Empty>No reopened vouchers.</Empty>}
      </section>
    </>
  );
}
