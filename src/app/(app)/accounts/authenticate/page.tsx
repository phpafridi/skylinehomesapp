import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { dmy, money } from '@/lib/format';
import { Empty, Msg, PageHeader } from '@/components/ui';
import { voucherRows } from '../list';
import { authenticateVoucher } from '../actions';
import VoucherLines from '../VoucherLines';

export default async function Authenticate({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string }> }) {
  await requireUser('acc.authenticate');
  const sp = await searchParams;
  const rows = await voucherRows("m.A_T = 'Forward'", [], 500);
  return (
    <>
      <PageHeader title="Authenticate Vouchers" sub="Check each voucher. Authenticate it, or Cancel to send it back to the maker." />
      <Msg sp={sp} />
      <div className="flex flex-col gap-3">
        {rows.map((r) => (
          <details key={r.mas_vch_id} className="card group">
            <summary className="list-none cursor-pointer p-4 flex flex-wrap gap-x-6 gap-y-1 items-center">
              <span className="font-bold">{r.RefNo}</span>
              <span className="badge b-gray">{r.vchr_type}</span>
              <span className="text-sm">{dmy(r.VoucherDate)}</span>
              <span className="text-sm grow">{r.Payee || '—'}</span>
              <span className="text-sm muted">Book# {r.BookNo || '—'} · by {r.UserName}</span>
              <span className="font-semibold tabular-nums">{money(r.td)}</span>
              <span className="text-sm link group-open:hidden">View ▾</span>
            </summary>
            <div className="px-4 pb-4 flex flex-col gap-3">
              <VoucherLines id={r.mas_vch_id} />
              <div className="flex flex-wrap gap-2">
                <form action={authenticateVoucher}><input type="hidden" name="id" value={r.mas_vch_id} /><input type="hidden" name="decision" value="yes" /><button className="btn btn-primary">Authenticate</button></form>
                <form action={authenticateVoucher}><input type="hidden" name="id" value={r.mas_vch_id} /><input type="hidden" name="decision" value="cancel" /><button className="btn btn-danger">Cancel (send back)</button></form>
                <Link href={`/print/voucher/${r.mas_vch_id}`} target="_blank" className="btn">Print</Link>
              </div>
            </div>
          </details>
        ))}
      </div>
      {rows.length === 0 && <div className="card"><Empty>Nothing waiting for authentication.</Empty></div>}
    </>
  );
}
