import PrintBar from '../../PrintBar';
import { DocSheet, Letterhead, bookingForPrint } from '../../data';

export default async function Oath({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const b = await bookingForPrint(id);
  const ur = { fontFamily: "'Noto Nastaliq Urdu', 'Jameel Noori Nastaleeq', serif" };
  return (
    <>
      <PrintBar share={{ kind: 'oath', id }} back={{ href: `/bookings/${id}`, label: 'Booking' }} />
      <DocSheet group="files" className="p-10 my-6 print:my-0 print:p-0">
        <Letterhead b={b} title="Oath" />
        <div dir="rtl" lang="ur" style={ur} className="flex flex-col gap-6 text-[17px] leading-[2.6]">
          <div className="text-center text-2xl font-bold">حلف نامہ</div>
          <div className="whitespace-pre-line">{b.oath_text}</div>
          <div className="flex justify-between items-end mt-10">
            <div className="flex flex-col gap-1">
              <b>کسٹمر</b>
              <span>نام : {b.name}</span>
              <span>ولدیت : {b.father_name}</span>
              <span>این آئی سی : <span dir="ltr">{b.cnic}</span></span>
              <span>رجسٹریشن نمبر : <span dir="ltr">{b.reg_no}</span></span>
            </div>
            <div className="border-t border-[#101828] w-48 text-center">دستخط</div>
          </div>
        </div>
      </DocSheet>
    </>
  );
}
