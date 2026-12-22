import { notFound } from 'next/navigation';
import { one } from '@/lib/db';
import { dmy, inWords, money } from '@/lib/format';
import PrintBar from '../../PrintBar';
import { DocSheet, Letterhead } from '../../data';

export default async function TransferLetter({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  const id = Number((await params).id);
  const sp = await searchParams;
  const t = await one<{ booking_id: number; date: string; balance_moved: number; paid_till_date: number; fee: number; fee_paid_by: string; fee_payment_id: number | null; notes: string | null; done_by_name: string;
    reg_no: string; total_price: number; plot_no: string; block: string; phase: string; cat: string; type: string;
    s_name: string; s_father: string | null; s_cnic: string; b_name: string; b_father: string | null; b_cnic: string; b_phone: string | null; b_address: string | null;
    project: string; address_p: string | null; phone_p: string | null }>(
    `SELECT t.*, b.reg_no, b.total_price, p.plot_no, bl.name AS block, bl.phase, pc.name AS cat, p.type,
            s.name AS s_name, s.father_name AS s_father, s.cnic AS s_cnic, n.name AS b_name, n.father_name AS b_father, n.cnic AS b_cnic, n.phone1 AS b_phone, n.address AS b_address,
            pr.name AS project, pr.address AS address_p, pr.phone AS phone_p
       FROM booking_transfers t JOIN bookings b ON b.id = t.booking_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id JOIN plot_categories pc ON pc.id = p.category_id
       JOIN customers s ON s.id = t.from_customer_id JOIN customers n ON n.id = t.to_customer_id JOIN projects pr ON pr.id = b.project_id WHERE t.id = ?`, [id]);
  if (!t) notFound();
  const Row = ({ l, v }: { l: string; v: React.ReactNode }) => <div className="flex gap-2"><span className="font-semibold w-44 shrink-0">{l}</span><span className="border-b border-[#101828] grow px-1">{v}</span></div>;
  return (
    <>
      <PrintBar share={{ kind: 'transfer', id }} back={{ href: `/bookings/${t.booking_id}`, label: 'Booking' }} note={sp.new ? 'Transfer saved' : undefined} />
      <DocSheet group="files" className="p-10 my-6 print:my-0 print:p-0 text-[13px] flex flex-col gap-4">
        <Letterhead b={t} title="Transfer Letter" />
        <div className="flex justify-between"><span>Registration #: <b>{t.reg_no}</b></span><span>Date: <b>{dmy(t.date)}</b></span></div>
        <p className="leading-relaxed">This is to certify that the file of Plot No. <b>{t.plot_no}</b>, {t.block}, Phase {t.phase} ({t.cat}, {t.type === 'COMMERCIAL' ? 'Commercial' : 'Residential'}) has been transferred from <b>{t.s_name}</b> to <b>{t.b_name}</b> with the consent of both parties. All rights and liabilities of the file, including the remaining payment schedule, now rest with the new owner.</p>
        <div className="grid grid-cols-2 gap-6">
          <div className="flex flex-col gap-2.5 border-2 border-[#101828] p-3"><b className="uppercase text-xs">Seller (transferor)</b><Row l="Name" v={t.s_name} /><Row l="Father/Husband" v={t.s_father} /><Row l="CNIC" v={t.s_cnic} /></div>
          <div className="flex flex-col gap-2.5 border-2 border-[#101828] p-3"><b className="uppercase text-xs">Buyer (transferee)</b><Row l="Name" v={t.b_name} /><Row l="Father/Husband" v={t.b_father} /><Row l="CNIC" v={t.b_cnic} /><Row l="Contact" v={t.b_phone} /></div>
        </div>
        <div className="flex flex-col gap-2.5">
          <Row l="Total price" v={money(t.total_price)} />
          <Row l="Paid till transfer" v={money(t.paid_till_date)} />
          <Row l="Balance taken over by buyer" v={money(t.balance_moved)} />
          <Row l="Transfer fee" v={<>{money(t.fee)} ({inWords(t.fee)}) · paid by {t.fee_paid_by === 'SELLER' ? 'seller' : 'buyer'}</>} />
          {t.notes && <Row l="Notes" v={t.notes} />}
        </div>
        <div className="grid grid-cols-3 gap-8 mt-16 text-center">
          <div className="border-t border-[#101828] pt-1">Seller signature &amp; thumb</div>
          <div className="border-t border-[#101828] pt-1">Buyer signature &amp; thumb</div>
          <div className="border-t border-[#101828] pt-1">For {t.project}<div className="text-xs">{t.done_by_name}</div></div>
        </div>
      </DocSheet>
    </>
  );
}
