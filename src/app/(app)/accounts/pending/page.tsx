import Link from 'next/link';
import { can, canAnyVoucher, canVoucher, requireUser } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { dmy, money } from '@/lib/format';
import { Empty, Msg, PageHeader } from '@/components/ui';
import { voucherRows } from '../list';
import { submitVoucher, trashVoucher } from '../actions';

export default async function Pending({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string }> }) {
  const user = await requireUser();
  if (!canAnyVoucher(user) && !can(user, 'acc.trash')) redirect('/no-access');
  const sp = await searchParams;
  const rows = await voucherRows("(m.A_T IS NULL OR m.A_T = '' OR m.A_T = 'Cancel')", [], 500);
  return (
    <>
      <PageHeader title="Pending Vouchers" sub="Vouchers not yet submitted, and vouchers the authenticator sent back (Cancel)." />
      <Msg sp={sp} />
      <section className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="tbl min-w-[980px]">
            <thead><tr><th>User</th><th>Voucher#</th><th>Date</th><th>Voucher Type</th><th>Payer/Payee</th><th>Book#</th><th className="num">Lines</th><th>Balance</th><th></th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const bal = Math.abs(Number(r.td) - Number(r.tc)) < 0.01;
                const ok = bal && Number(r.line_cnt) >= 2;
                return (
                  <tr key={r.mas_vch_id}>
                    <td>{r.UserName}</td>
                    <td><Link className="link" href={`/accounts/voucher/${r.vchr_type}/${r.mas_vch_id}`}>{r.RefNo}</Link>{r.A_T === 'Cancel' && <div><span className="badge b-red mt-1">Sent back</span></div>}</td>
                    <td>{dmy(r.VoucherDate)}</td>
                    <td>{r.vchr_type}</td>
                    <td>{r.Payee}</td>
                    <td>{r.BookNo}</td>
                    <td className="num">{r.line_cnt}</td>
                    <td>{Number(r.line_cnt) === 0 ? <span className="badge b-gray">Empty</span> : bal ? <span className="badge b-green">{money(r.td)}</span> : <span className="badge b-red">Diff {money(Math.abs(Number(r.td) - Number(r.tc)))}</span>}</td>
                    <td>
                      <div className="flex gap-1.5 justify-end">
                        {can(user, 'acc.trash') && <form action={trashVoucher}><input type="hidden" name="id" value={r.mas_vch_id} /><button className="btn btn-sm btn-danger">Trash it</button></form>}
                        {canVoucher(user, r.vchr_type) && <form action={submitVoucher}><input type="hidden" name="id" value={r.mas_vch_id} /><input type="hidden" name="from" value="pending" /><button className="btn btn-sm btn-primary" disabled={!ok} title={ok ? '' : 'Needs 2+ lines and Debit = Credit'}>Submit it</button></form>}
                        {canVoucher(user, r.vchr_type) && <Link href={`/accounts/voucher/${r.vchr_type}/${r.mas_vch_id}`} className="btn btn-sm">Modify it</Link>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <Empty>No pending vouchers.</Empty>}
      </section>
    </>
  );
}
