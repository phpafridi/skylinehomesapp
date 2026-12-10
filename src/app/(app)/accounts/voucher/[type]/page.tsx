import { notFound } from 'next/navigation';
import { canVoucher, requireUser } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { one } from '@/lib/db';
import { isVType } from '@/lib/accounts';
import { VOUCHER_TYPES, todayIso } from '@/lib/format';
import { Msg, PageHeader } from '@/components/ui';
import { generateVoucher } from '../../actions';

export default async function NewVoucher({ params, searchParams }: { params: Promise<{ type: string }>; searchParams: Promise<{ err?: string }> }) {
  const user = await requireUser();
  const { type } = await params;
  if (!isVType(type)) notFound();
  if (!canVoucher(user, type)) redirect('/no-access');
  const sp = await searchParams;
  const last = await one<{ m: number | null }>('SELECT MAX(mas_vch_id) AS m FROM fin_vch_mas');
  const serial = (last?.m ?? 0) + 1;
  const t = todayIso();
  const bookLabel = type === 'CPV' || type === 'CRV' ? 'Cash Book #' : type === 'JV' ? 'Book #' : 'Bank Book / Cheque #';
  return (
    <>
      <PageHeader title={VOUCHER_TYPES[type]} sub="Step 1 of 2 – voucher details. Next you add the items." />
      <Msg sp={sp} />
      <form action={generateVoucher} className="card-pad max-w-3xl flex flex-col gap-5">
        <input type="hidden" name="type" value={type} />
        <div className="grid sm:grid-cols-2 gap-4">
          <div><div className="text-[13px] font-semibold text-[#344054]">Serial No.</div><div className="font-bold mt-1">{serial}</div></div>
          <div><div className="text-[13px] font-semibold text-[#344054]">Voucher No.</div><div className="font-bold mt-1">{serial}{type}{t.slice(2, 4)}{t.slice(5, 7)}</div><div className="text-xs muted">Final number is given when you click Generate</div></div>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="label">Voucher Date<input type="date" name="voucher_date" className="input" defaultValue={t} required /></label>
          <label className="label">{bookLabel}<input name="book_no" className="input" /></label>
        </div>
        <label className="label">{type === 'CRV' || type === 'BRV' ? 'Received from' : type === 'JV' ? 'Narration' : 'Payee'} <span className="font-normal muted">(optional, can add later)</span><input name="payee" className="input" /></label>
        <button className="btn btn-primary self-start">Generate Voucher »</button>
      </form>
    </>
  );
}
