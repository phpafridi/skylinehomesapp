import { q } from '@/lib/db';
import { addMonths, dmy, money } from '@/lib/format';
import PrintBar from '../../PrintBar';
import { Boxes, DocSheet, Letterhead, bookingForPrint, customerPhoto } from '../../data';

const Tick = ({ on, label }: { on: boolean; label: string }) => (
  <span className="inline-flex items-center gap-1.5 mr-4 align-middle leading-5"><span className="w-4 h-4 border-2 border-[#101828] flex items-center justify-center text-[11px] leading-none font-bold">{on ? '✓' : ''}</span>{label}</span>
);

export default async function Membership({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const b = await bookingForPrint(id);
  const cnicPic = await customerPhoto(b.customer_id, 'CNIC');
  const [cats, feats] = await Promise.all([
    q<{ name: string }>('SELECT name FROM plot_categories WHERE project_id = ? ORDER BY size_marla', [b.project_id]),
    q<{ name: string; charge_pct: number }>('SELECT name, charge_pct FROM plot_features WHERE project_id = ? ORDER BY charge_pct, id', [b.project_id]),
  ]);
  const net = Number(b.plot_price) - Number(b.discount);
  const end = addMonths(b.start_date, b.duration_months);
  const Row = ({ l, v }: { l: string; v: React.ReactNode }) => (
    <div className="flex gap-2 items-end"><span className="font-semibold whitespace-nowrap">{l}</span><span className="border-b border-[#101828] grow min-w-0 truncate px-1 min-h-[22px]">{v}</span></div>
  );
  const H = ({ children }: { children: React.ReactNode }) => <div className="bg-[#101828] text-white font-bold px-3 py-1 text-sm uppercase tracking-wide">{children}</div>;
  return (
    <>
      <PrintBar share={{ kind: 'membership', id }} back={{ href: `/bookings/${id}`, label: 'Booking' }} />
      <DocSheet group="files" className="p-10 my-6 print:my-0 print:p-0 text-[13px] flex flex-col gap-4">
        <Letterhead b={b} title="Membership Form" />
        <div className="text-right -mt-2">Registration #: <b>{b.reg_no}</b> · Plot <b>{b.plot_no}</b>, {b.block}, Phase {b.phase}</div>
        <H>Plot Specifications</H>
        <div className="flex flex-col gap-3 px-1">
          <div><span className="font-semibold mr-4">Plot Type:</span><Tick on={b.type === 'RESIDENTIAL'} label="Residential" /><Tick on={b.type === 'COMMERCIAL'} label="Commercial" /></div>
          <div><span className="font-semibold mr-4">Plot Size:</span>{cats.map((c) => <Tick key={c.name} on={c.name === b.cat} label={c.name} />)}</div>
          <div><span className="font-semibold mr-4">Category:</span>{feats.map((f) => <Tick key={f.name} on={(b.feature || feats[0]?.name) === f.name} label={`${f.name}${Number(f.charge_pct) ? ` (${Number(f.charge_pct)}%)` : ''}`} />)}</div>
          <div className="grid grid-cols-3 gap-x-6 gap-y-3">
            <Row l="Plot Price:" v={money(b.plot_price, { rs: false })} /><Row l="Discount:" v={money(b.discount, { rs: false })} /><Row l="Extra Charges:" v={money(b.feature_charge, { rs: false })} />
            <Row l="Net Discounted Price:" v={money(net, { rs: false })} /><Row l="Development:" v={money(b.development_charges, { rs: false })} /><Row l="Total Price:" v={<b>{money(b.total_price, { rs: false })}</b>} />
            <Row l="Duration:" v={`${b.duration_months} Months`} /><Row l="Starts:" v={dmy(b.start_date)} /><Row l="Ends:" v={dmy(end)} />
          </div>
        </div>
        <H>Customer Personal Information</H>
        <div className="flex gap-4 px-1">
          <div className="grow flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-6"><Row l="Customer Name:" v={b.name} /><Row l="Father/Husband Name:" v={b.father_name} /></div>
            <Row l="Address 1:" v={b.address} />
            <Row l="Address 2:" v={b.address2 || b.address} />
            <div className="flex gap-2 items-center"><span className="font-semibold w-24">CNIC #:</span><Boxes value={b.cnic} len={15} /></div>
            <div className="flex flex-wrap gap-6 items-center"><span className="flex gap-2 items-center"><span className="font-semibold w-24">Contact #:</span><Boxes value={b.phone1} len={12} /></span><span className="flex gap-2 items-center"><span className="font-semibold">Contact #:</span><Boxes value={b.phone2} len={12} /></span></div>
          </div>
          <div className="w-44 h-28 border-2 border-[#101828] flex items-center justify-center text-xs muted shrink-0 text-center overflow-hidden">
            {cnicPic ? <img src={cnicPic} alt="CNIC picture" className="w-full h-full object-contain" /> : <>National ID Card<br />(copy)</>}
          </div>
        </div>
        <H>Next of Kin Information</H>
        <div className="flex flex-col gap-3 px-1">
          <div className="grid grid-cols-2 gap-6"><Row l="Name:" v={b.kin_name} /><Row l="Father/Husband Name:" v={b.kin_father} /></div>
          <div className="flex flex-wrap gap-6 items-center"><span className="flex gap-2 items-center"><span className="font-semibold w-24">CNIC #:</span><Boxes value={b.kin_cnic} len={15} /></span><span className="grow"><Row l="Relation with customer:" v={b.kin_relation} /></span></div>
          <div className="flex gap-2 items-center"><span className="font-semibold w-24">Contact #:</span><Boxes value={b.kin_phone} len={12} /></div>
        </div>
        <div className="flex justify-between mt-14 px-6">
          <div className="border-t border-[#101828] w-48 text-center pt-1">Customer Signature</div>
          <div className="border-t border-[#101828] w-48 text-center pt-1">{b.project} Representative</div>
        </div>
      </DocSheet>
    </>
  );
}
