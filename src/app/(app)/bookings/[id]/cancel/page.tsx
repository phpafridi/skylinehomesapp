import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, requireUser } from '@/lib/auth';
import { one } from '@/lib/db';
import { cancelPreview } from '@/lib/files';
import { accountOptions } from '@/lib/suggest-server';
import { Msg, PageHeader } from '@/components/ui';
import { cancelFileAction } from '../../file-actions';
import CancelForm from './CancelForm';

export default async function CancelFile({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string }> }) {
  const user = await requireUser('files.cancel');
  const id = Number((await params).id);
  const sp = await searchParams;
  const p = await cancelPreview(id);
  if (!p) notFound();
  const c = await one<{ name: string; plot_no: string; block: string }>('SELECT cu.name, pl.plot_no, bl.name AS block FROM bookings b JOIN customers cu ON cu.id = b.customer_id JOIN plots pl ON pl.id = b.plot_id JOIN blocks bl ON bl.id = pl.block_id WHERE b.id = ?', [id]);
  return (
    <>
      <PageHeader title={`Cancel file ${p.reg_no}`} sub={`${c?.name} · Plot ${c?.plot_no} ${c?.block}`} back={{ href: `/bookings/${id}`, label: 'Booking' }} />
      <Msg sp={sp} />
      {p.status !== 'APPROVED' ? (
        <div className="alert-err">Only approved files can be cancelled. {p.status === 'PENDING' && <>A pending booking can be rejected from the <Link href={`/bookings/${id}`} className="underline">booking page</Link>.</>}</div>
      ) : (
        <div className="max-w-4xl">
          {!p.gsl_code && <div className="alert-err mb-4">This file is not linked to an account yet, so no entry can be suggested. Link it on the booking page, or cancel now and post the entry later.</div>}
          <CancelForm action={cancelFileAction} id={id} regNo={p.reg_no} paid={p.paid} file={p.gsl_code} regFees={p.regFees} transferFees={p.transferFees}
            saleAmount={p.saleAmount} commercial={p.plot_type === 'COMMERCIAL'} accounts={await accountOptions()} canEdit={can(user, 'acc.vouchers')}
            comms={p.comms.filter((x) => !x.reversed).map((x) => ({ name: x.name, type: x.type, amount: Number(x.amount), agent: x.gsl_code, posted: !!x.voucher_id }))} />
          <p className="text-xs muted mt-3">The plot becomes Available for resale. The refund (paid − deduction) is paid from the booking page, in one or more parts.</p>
        </div>
      )}
    </>
  );
}
