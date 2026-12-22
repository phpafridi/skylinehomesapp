import { notFound } from 'next/navigation';
import { one } from '@/lib/db';
import { PAYMENT_MODES, dmy, inWords, money } from '@/lib/format';
import PrintBar from '../../PrintBar';
import { DocLogo, DocLogoBeside, DocWatermark, PaperSlips, paperOf } from '../../data';

export default async function Receipt({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  const id = Number((await params).id);
  const sp = await searchParams;
  const r = await one<{ adj_description: string | null; receipt_no: number; date: string; amount: number; mode: string; drawn_bank: string | null; instrument_no: string | null; on_account: string; received_by_name: string; booking_id: number; reg_no: string; name: string; plot_no: string; block: string; type: string; project: string; address: string | null; phone: string | null; RefNo: string | null }>(
    `SELECT pm.*, b.reg_no, COALESCE(pm.received_from, cu.name) AS name, p.plot_no, bl.name AS block, p.type, pr.name AS project, pr.address, pr.phone, m.RefNo
       FROM payments pm JOIN bookings b ON b.id = pm.booking_id JOIN customers cu ON cu.id = b.customer_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id
       JOIN projects pr ON pr.id = b.project_id LEFT JOIN fin_vch_mas m ON m.mas_vch_id = pm.voucher_id WHERE pm.id = ?`,
    [id],
  );
  if (!r) notFound();
  const Fields = () => (
    <>
        <div className="grid grid-cols-3 gap-2">
          <div>Registration #: <b>{r.reg_no}</b></div><div>Receipt #: <b>{String(r.receipt_no).padStart(4, '0')}</b></div><div className="text-right">Date: <b>{dmy(r.date)}</b></div>
          <div>Plot No: <b>{r.plot_no}</b></div><div>Block: <b>{r.block}</b></div><div className="text-right">Type: <b>{r.type === 'COMMERCIAL' ? 'Commercial' : 'Residential'}</b></div>
        </div>
        <div>Received with thanks Mr/Mrs/Miss <b className="border-b border-dotted border-[#101828] px-2">{r.name}</b></div>
        <div className="flex gap-6 flex-wrap"><span>Rs. <b className="text-base">{money(r.amount, { rs: false })}</b></span><span>Sum of Rupees: <b>{inWords(r.amount)}</b></span></div>
        <div className="flex gap-6 flex-wrap"><span>Cash / Cheque / Pay order / Bank draft / Adjustment: <b>{PAYMENT_MODES[r.mode]}{r.instrument_no ? ' # ' + r.instrument_no : ''}{r.adj_description ? ' – ' + r.adj_description : ''}</b></span>{r.drawn_bank && <span>Drawn bank: <b>{r.drawn_bank}</b></span>}</div>
        <div>On account of: <b>{r.on_account}</b></div>
        <div className="flex justify-between items-end mt-3">
          <span className="text-[11px] italic">(Receipt valid subject to realization of cheque){r.RefNo ? ` · Ref ${r.RefNo}` : ''}</span>
          <span className="border-t border-[#101828] w-40 text-center pt-0.5">Signature<div className="text-[11px]">{r.received_by_name}</div></span>
        </div>
    </>
  );
  const Copy = ({ label, skip }: { label: string; skip?: boolean }) => (
    <div data-pdf-skip={skip ? '' : undefined} className="border-2 border-[#101828] p-4 text-[13px] flex flex-col gap-2 break-inside-avoid relative overflow-hidden">
      <DocWatermark group="vouchers" />
      <DocLogo group="vouchers" />
      <div className="flex justify-between items-start">
        <div className="flex items-center gap-2.5"><DocLogoBeside group="vouchers" /><div><div className="font-extrabold uppercase text-base">{r.project}</div>{r.address && <div className="text-[11px]">{r.address}{r.phone ? ' · ' + r.phone : ''}</div>}</div></div>
        <div className="text-right"><div className="font-bold uppercase bg-[#101828] text-white px-2 py-0.5 text-xs">{label}</div><div className="text-[11px] mt-1">Payment receipt</div></div>
      </div>
      <Fields />
    </div>
  );
  const { p: paper } = await paperOf('vouchers');
  const note = sp.new ? `Receipt ${String(r.receipt_no).padStart(4, '0')} saved${r.RefNo ? ` · entry ${r.RefNo} sent to Authenticate Vouchers` : ' · no accounting entry posted yet'}` : undefined;
  if (paper.on) {
    // pre-printed voucher paper: one copy per slip, only the text (the paper has the name, logo and title)
    const labels = paper.slips === 3 ? ['Book Leaf', 'Customer File', 'Office File'] : paper.slips === 2 ? ['Customer File', 'Office File'] : ['Customer File'];
    return (
      <>
        <PrintBar share={{ kind: 'receipt', id }} back={{ href: `/bookings/${r.booking_id}`, label: 'Booking' }} note={note} />
        <PaperSlips group="vouchers" items={labels.map((l) => ({
          key: l, skip: l !== 'Customer File',
          node: (
            <div className="flex flex-col gap-1.5 text-[12.5px]">
              <div className="flex justify-between items-baseline">{paper.title ? <b className="uppercase">Payment receipt</b> : <span />}<span className="text-[10px] uppercase tracking-wider font-semibold">{l}</span></div>
              <Fields />
            </div>
          ),
        }))} />
      </>
    );
  }
  return (
    <>
      <PrintBar share={{ kind: 'receipt', id }} back={{ href: `/bookings/${r.booking_id}`, label: 'Booking' }} note={note} />
      <div data-doc className="max-w-[800px] mx-auto bg-white p-8 my-6 print:my-0 print:p-0 flex flex-col gap-5">
        <Copy label="Book Leaf" skip />
        <div data-pdf-skip className="border-t border-dashed border-[#98A2B3]" />
        <Copy label="Customer File" />
        <div data-pdf-skip className="border-t border-dashed border-[#98A2B3]" />
        <Copy label="Office File" skip />
      </div>
    </>
  );
}
