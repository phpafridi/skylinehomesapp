import { inWords, money } from '@/lib/format';
import { one } from '@/lib/db';
import PrintBar from '../../PrintBar';
import { DocSheet, Letterhead, PhotoBox, bookingForPrint, customerPhoto } from '../../data';

export default async function Application({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const b = await bookingForPrint(id);
  const photo = await customerPhoto(b.customer_id);
  const reg = await one<{ s: number; modes: string | null }>("SELECT COALESCE(SUM(amount),0) AS s, GROUP_CONCAT(DISTINCT mode) AS modes FROM payments WHERE booking_id = ? AND is_registration_fee = 1", [id]);
  const Row = ({ l, v, w }: { l: string; v: React.ReactNode; w?: string }) => (
    <div className={`flex gap-2 items-end ${w || ''}`}><span className="font-semibold whitespace-nowrap">{l}</span><span className="border-b border-[#101828] grow min-w-0 truncate px-1 min-h-[22px]">{v}</span></div>
  );
  return (
    <>
      <PrintBar share={{ kind: 'application', id }} back={{ href: `/bookings/${id}`, label: 'Booking' }} />
      <DocSheet group="files" className="p-10 my-6 print:my-0 print:p-0 text-[13px] flex flex-col gap-4">
        <Letterhead b={b} title="Application & Registration Form" />
        <div className="flex gap-4">
          <div className="grow whitespace-pre-line leading-relaxed">{b.application_text}</div>
          <div className="flex flex-col gap-2 items-center shrink-0">
            <PhotoBox src={photo} />
            <div className="border-t border-[#101828] w-28 text-center text-xs pt-0.5">Signature</div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-3">
          <Row l="Customer Name:" v={b.name} /><div className="grid grid-cols-2 gap-4"><Row l="Sex:" v={b.gender} /><Row l="Age:" v={b.age} /></div>
          <Row l="Father/Husband Name:" v={b.father_name} /><Row l="Contact Number:" v={b.phone1} />
          <Row l="CNIC #:" v={b.cnic} /><Row l="Contact Number:" v={b.phone2} />
          <Row l="Contact Address:" v={b.address} w="col-span-2" />
        </div>
        <div className="border-2 border-[#101828] p-3 flex justify-between items-end gap-4">
          <div><b>Dear Team Member;</b><br />You are advised to allot registration and plot number to the honorable customer.<br />Thanks</div>
          <div className="border-t border-[#101828] w-40 text-center pt-0.5">Signature</div>
        </div>
        <div className="grid grid-cols-3 gap-x-6 gap-y-3">
          <Row l="Registration Number:" v={b.reg_no} w="col-span-1" /><Row l="Type:" v={b.type === 'COMMERCIAL' ? 'Commercial' : 'Residential'} /><Row l="Status:" v={b.feature || 'Normal'} />
          <Row l="Plot #:" v={b.plot_no} /><Row l="Street #:" v={b.street} /><div className="grid grid-cols-2 gap-3"><Row l="Sector:" v={b.block} /><Row l="Phase:" v={b.phase} /></div>
          <Row l="Per Marla Price:" v={money(Number(b.total_price) / Number(b.size_marla || 1))} /><Row l="Plot Price:" v={money(b.total_price)} w="col-span-2" />
          <Row l="Registration Fee:" v={<>{money(b.registration_fee)} <span className="text-xs">({inWords(b.registration_fee)})</span></>} w="col-span-2" />
          <div className="grid grid-cols-2 gap-3"><Row l="Mode:" v={reg?.modes?.toLowerCase().replace('_', ' ') || '-'} /><Row l="Paid:" v={Number(reg?.s) ? money(reg?.s) : '-'} /></div>
        </div>
        <p className="text-xs italic">Note: Registration fee is fixed, non-refundable and not included in the plot price.</p>
        <div className="border-2 border-[#101828] p-3 flex justify-between items-center gap-4 mt-2">
          <div>{b.status === 'APPROVED' ? <><b>We are pleased to inform you, application is approved.</b><div className="text-xs">Approved by {b.approved_by_name}</div></> : <span className="muted">Application under review</span>}</div>
          <div className="text-right"><b>Congratulations</b><div dir="rtl" lang="ur" style={{ fontFamily: "'Noto Nastaliq Urdu', serif" }}>آپ کے بھروسے کا شکریہ</div></div>
        </div>
      </DocSheet>
    </>
  );
}
