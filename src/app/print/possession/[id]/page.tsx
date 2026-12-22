import { dmy, money } from '@/lib/format';
import { one } from '@/lib/db';
import PrintBar from '../../PrintBar';
import { DocSheet, Letterhead, bookingForPrint } from '../../data';

export default async function PossessionLetter({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const b = await bookingForPrint(id);
  const x = await one<{ possession_letter_date: string | null; paid: number }>(
    'SELECT possession_letter_date, (SELECT COALESCE(SUM(paid_amount),0) FROM installments WHERE booking_id = b.id) AS paid FROM bookings b WHERE id = ?', [id]);
  return (
    <>
      <PrintBar share={{ kind: 'possession', id }} back={{ href: `/bookings/${id}`, label: 'Booking' }} />
      <DocSheet group="files" className="p-10 my-6 print:my-0 print:p-0 text-[14px] flex flex-col gap-5 leading-relaxed">
        <Letterhead b={b} title="Possession Letter" />
        <div className="flex justify-between"><span>Registration #: <b>{b.reg_no}</b></span><span>Date: <b>{dmy(x?.possession_letter_date || '')}</b></span></div>
        <p>To,<br /><b>{b.name}</b>{b.father_name ? <> S/o / D/o / W/o {b.father_name}</> : null}<br />CNIC: {b.cnic}<br />{b.address}</p>
        <p><b>Subject: Possession of Plot No. {b.plot_no}, {b.block}, Phase {b.phase}</b></p>
        <p>We are pleased to inform you that you have paid the full price of your {b.cat} {b.type === 'COMMERCIAL' ? 'commercial' : 'residential'} plot, a total of <b>{money(x?.paid)}</b>, including development charges and possession fee. You are now entitled to take physical possession of the above plot.</p>
        <p>Please contact the site office with your original CNIC and this letter to have the plot demarcated and handed over. Construction must follow the society&apos;s approved building by-laws.</p>
        <div className="grid grid-cols-2 gap-10 mt-16 text-center">
          <div className="border-t border-[#101828] pt-1">Received by (owner)</div>
          <div className="border-t border-[#101828] pt-1">For {b.project}</div>
        </div>
      </DocSheet>
    </>
  );
}
