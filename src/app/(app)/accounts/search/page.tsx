import Link from 'next/link';
import { can, canAny, canAnyVoucher, canVoucher, requireUser } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { atLabel, dmy, money, todayIso } from '@/lib/format';
import { Badge, Empty, Msg, PageHeader } from '@/components/ui';
import { voucherRows } from '../list';
import { reopenVoucher } from '../actions';
import { isEditable } from '@/lib/accounts';

type SP = { err?: string; ok?: string; no?: string; type?: string; status?: string; from?: string; to?: string; text?: string };

export default async function Search({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  if (!canAny(user, 'acc.search', 'acc.authenticate', 'acc.reopen') && !canAnyVoucher(user)) redirect('/no-access');
  const sp = await searchParams;
  const where: string[] = ['1=1'];
  const params: (string | number)[] = [];
  if (sp.no) { where.push('(m.RefNo LIKE ? OR m.mas_vch_id = ?)'); params.push(`%${sp.no}%`, Number(sp.no) || 0); }
  if (sp.type) { where.push('m.vchr_type = ?'); params.push(sp.type); }
  if (sp.status) {
    if (sp.status === 'Pending') where.push("(m.A_T IS NULL OR m.A_T = '')");
    else { where.push('m.A_T = ?'); params.push(sp.status); }
  }
  if (sp.from) { where.push('m.VoucherDate >= ?'); params.push(sp.from); }
  if (sp.to) { where.push('m.VoucherDate <= ?'); params.push(sp.to); }
  if (sp.text) {
    where.push('(m.Payee LIKE ? OR m.BookNo LIKE ? OR EXISTS (SELECT 1 FROM fin_vch_chld x WHERE x.mas_vch_id = m.mas_vch_id AND (x.Description LIKE ? OR x.GSL LIKE ? OR x.GSL_code = ?)))');
    params.push(`%${sp.text}%`, `%${sp.text}%`, `%${sp.text}%`, `%${sp.text}%`, Number(sp.text) || 0);
  }
  const searched = Object.keys(sp).some((k) => !['err', 'ok'].includes(k));
  const rows = searched ? await voucherRows(where.join(' AND '), params, 500) : await voucherRows('1=1', [], 50);
  const canReopen = can(user, 'acc.reopen');
  const back = '/accounts/search?' + new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && !['err', 'ok'].includes(k)) as [string, string][]).toString();

  return (
    <>
      <PageHeader title="Search Vouchers" sub={searched ? `${rows.length} found` : 'Latest 50 vouchers. Use the filters to find older ones.'} />
      <Msg sp={sp} />
      <form className="card-pad flex flex-wrap gap-3 items-end">
        <label className="label basis-36 grow">Voucher #<input name="no" className="input" defaultValue={sp.no} /></label>
        <label className="label basis-32 grow">Type
          <select name="type" className="input" defaultValue={sp.type || ''}><option value="">All</option>{['CPV', 'CRV', 'BPV', 'BRV', 'JV'].map((t) => <option key={t}>{t}</option>)}</select>
        </label>
        <label className="label basis-36 grow">Status
          <select name="status" className="input" defaultValue={sp.status || ''}>
            <option value="">All</option><option value="Pending">Pending</option><option value="Forward">Forwarded</option><option value="Yes">Authenticated</option>
            <option value="Cancel">Cancel</option><option value="Reopened">Reopened</option><option value="Trashed">Trashed</option>
          </select>
        </label>
        <label className="label basis-36 grow">From<input type="date" name="from" className="input" defaultValue={sp.from} /></label>
        <label className="label basis-36 grow">To<input type="date" name="to" className="input" defaultValue={sp.to || todayIso()} /></label>
        <label className="label basis-56 grow-[2]">Payee / account / description<input name="text" className="input" defaultValue={sp.text} /></label>
        <button className="btn btn-primary">Search</button>
      </form>
      <section className="card">
        <div className="overflow-x-auto">
          <table className="tbl min-w-[1000px]">
            <thead><tr><th>Voucher#</th><th>Date</th><th>Type</th><th>User</th><th>Payee</th><th>Book#</th><th className="num">Amount</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.mas_vch_id}>
                  <td className="font-semibold">{r.RefNo}</td>
                  <td>{dmy(r.VoucherDate)}</td>
                  <td>{r.vchr_type}</td>
                  <td>{r.UserName}{r.Source !== 'MANUAL' && <div className="text-xs muted">auto · {r.Source.toLowerCase()}</div>}</td>
                  <td>{r.Payee}</td>
                  <td>{r.BookNo}</td>
                  <td className="num">{money(r.td)}</td>
                  <td><Badge s={atLabel(r.A_T)} label={atLabel(r.A_T)} />{r.Authenticate && r.A_T !== null && <div className="text-xs muted mt-0.5">{r.Authenticate}</div>}</td>
                  <td>
                    <div className="flex gap-1.5 items-start">
                      <Link href={`/print/voucher/${r.mas_vch_id}`} target="_blank" className="btn btn-sm">View</Link>
                      {isEditable(r.A_T) && canVoucher(user, r.vchr_type) && <Link href={`/accounts/voucher/${r.vchr_type}/${r.mas_vch_id}`} className="btn btn-sm">Modify</Link>}
                      {canReopen && ['Yes', 'Forward'].includes(String(r.A_T)) && (
                        <details className="relative">
                          <summary className="btn btn-sm btn-warn list-none">ReOpen</summary>
                          <form action={reopenVoucher} className="absolute right-0 z-10 mt-1 w-80 card p-4 flex flex-col gap-3 shadow-lg">
                            <input type="hidden" name="id" value={r.mas_vch_id} />
                            <input type="hidden" name="back" value={back} />
                            <b className="text-sm">Reopen voucher {r.RefNo}</b>
                            <label className="label">Reason for reopening *<textarea name="reason" className="input" rows={3} required placeholder="Why does this voucher need to be changed?" /></label>
                            <button className="btn btn-warn btn-sm">Confirm Reopen</button>
                          </form>
                        </details>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <Empty>No vouchers match.</Empty>}
      </section>
    </>
  );
}
