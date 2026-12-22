import 'server-only';
import { LogoBeside, LogoLine, Watermark } from '@/components/DocBrand';
import { getPrintBrand } from '@/lib/printstyle';
import { slipHeight, type DocGroup } from '@/lib/printstyle-shared';
import { notFound } from 'next/navigation';
import { one, q } from '@/lib/db';
import type { InstRow } from '@/lib/society';

export type BP = {
  id: number; customer_id: number; reg_no: string; status: string; plot_price: number; feature_charge: number; discount: number; development_charges: number; total_price: number; registration_fee: number;
  duration_months: number; start_date: string; down_payment: number; installment_amount: number; half_yearly_amount: number; possession_fee: number; approved_by_name: string | null; created_by_name: string | null;
  name: string; father_name: string | null; cnic: string; gender: string | null; age: number | null; phone1: string | null; phone2: string | null; address: string | null; address2: string | null;
  kin_name: string | null; kin_father: string | null; kin_cnic: string | null; kin_relation: string | null; kin_phone: string | null;
  plot_no: string; street: string | null; type: string; block: string; phase: string; cat: string; size_marla: number; feature: string | null; charge_pct: number | null; feature_id: number | null;
  project: string; address_p: string | null; phone_p: string | null; application_text: string | null; oath_text: string | null; project_id: number;
};

export async function bookingForPrint(id: number) {
  const b = await one<BP>(
    `SELECT b.*, cu.name, cu.father_name, cu.cnic, cu.gender, cu.age, cu.phone1, cu.phone2, cu.address, cu.address2, cu.kin_name, cu.kin_father, cu.kin_cnic, cu.kin_relation, cu.kin_phone,
            p.plot_no, p.street, p.type, p.feature_id, bl.name AS block, bl.phase, pc.name AS cat, pc.size_marla, f.name AS feature, f.charge_pct,
            pr.name AS project, pr.address AS address_p, pr.phone AS phone_p, pr.application_text, pr.oath_text, pr.id AS project_id
       FROM bookings b JOIN customers cu ON cu.id = b.customer_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id
       JOIN plot_categories pc ON pc.id = p.category_id LEFT JOIN plot_features f ON f.id = p.feature_id JOIN projects pr ON pr.id = b.project_id WHERE b.id = ?`,
    [id],
  );
  if (!b) notFound();
  return b;
}

/** The customer's photo as an inline image (prints and saves to PDF without another request). */
export async function customerPhoto(customerId: number, kind: 'PHOTO' | 'CNIC' = 'PHOTO') {
  const p = await one<{ mime: string; data: Buffer }>('SELECT mime, data FROM customer_photos WHERE customer_id = ? AND kind = ?', [customerId, kind]);
  return p ? `data:${p.mime};base64,${Buffer.from(p.data).toString('base64')}` : null;
}

/** Passport-size photo box: the customer's picture, or an empty box to paste one. */
export function PhotoBox({ src, className = 'w-28 h-32' }: { src: string | null; className?: string }) {
  return (
    <div className={`${className} border-2 border-[#101828] flex items-center justify-center text-xs muted overflow-hidden shrink-0`}>
      {src ? <img src={src} alt="Customer photo" className="w-full h-full object-cover" /> : 'Picture'}
    </div>
  );
}

export const installmentsOf = (id: number) => q<InstRow>('SELECT * FROM installments WHERE booking_id = ? ORDER BY seq', [id]);

/** Logo on its own line, as set in Settings → Printed documents. */
export async function DocLogo({ group }: { group: DocGroup }) {
  const b = await getPrintBrand();
  return <LogoLine s={b.styles[group]} src={b.src[group]} />;
}
/** Logo next to the society name (when that position is chosen). */
export async function DocLogoBeside({ group }: { group: DocGroup }) {
  const b = await getPrintBrand();
  return <LogoBeside s={b.styles[group]} src={b.src[group]} />;
}
/** Faint picture behind the page (when turned on). */
export async function DocWatermark({ group }: { group: DocGroup }) {
  const b = await getPrintBrand();
  return <Watermark s={b.styles[group]} src={b.src[group]} />;
}

/** Is this group printed on pre-printed paper (letterhead / voucher slips)? */
export async function paperOf(group: DocGroup) {
  const b = await getPrintBrand();
  return { p: b.paper[group], bg: b.paperSrc[group] };
}

const paperBg = (src: string | null, show: boolean) =>
  src && show ? { backgroundImage: `url(${src})`, backgroundSize: '210mm 297mm', backgroundRepeat: 'no-repeat' } : {};

/**
 * The white page of a document. Normal: our own design (logo, watermark). On pre-printed letterhead:
 * exactly A4 with the chosen empty space around it, so only the text and tables land on the paper's blank area.
 */
export async function DocSheet({ group, className = '', children }: { group: DocGroup; className?: string; children: React.ReactNode }) {
  const { p, bg } = await paperOf(group);
  if (!p.on) {
    return (
      <div data-doc className={`max-w-[800px] mx-auto bg-white relative ${className}`}>
        <DocWatermark group={group} />
        {children}
      </div>
    );
  }
  const cls = className.split(/\s+/).filter((c) => !/^(print:)?(p|px|py|pt|pb|my|mt|mb)-/.test(c)).join(' ');
  return (
    <>
      {/* the paper's own margins on every printed page; set the printer to 100 % size, no headers/footers */}
      <style>{`@media print{@page{size:A4;margin:${p.top}mm ${p.right}mm ${p.bottom}mm ${p.left}mm}}`}</style>
      <div data-doc data-paper="page" data-pdf-bg={p.pdfBg && bg ? bg : undefined} className={`paper-sheet mx-auto bg-white relative my-6 print:my-0 shadow-sm ${cls}`}
        style={{ width: '210mm', minHeight: '297mm', padding: `${p.top}mm ${p.right}mm ${p.bottom}mm ${p.left}mm`, boxSizing: 'border-box', ...paperBg(bg, p.bg) }}>
        {children}
      </div>
    </>
  );
}

/**
 * A4 sheet cut into slips (like the voucher paper with 3 printed headers). Each item goes into its own slip,
 * below the slip's printed header. Items marked `skip` are left out of PDFs (only the customer's copy is sent).
 */
export async function PaperSlips({ group, items }: { group: DocGroup; items: { key: string; node: React.ReactNode; skip?: boolean }[] }) {
  const { p, bg } = await paperOf(group);
  const h = slipHeight(p);
  return (
    <>
      <style>{'@media print{@page{size:A4;margin:0}}'}</style>
      <div data-doc data-paper="slips" data-pdf-bg={p.pdfBg && bg ? bg : undefined} className="paper-slips mx-auto bg-white relative my-6 print:my-0 shadow-sm text-[12px]"
        style={{ width: '210mm', height: '296.5mm', paddingTop: `${p.top}mm`, boxSizing: 'border-box', overflow: 'hidden', ...paperBg(bg, p.bg) }}>
        {items.slice(0, p.slips).map((it) => (
          <div key={it.key} data-pdf-skip={it.skip ? '' : undefined} className="paper-slip"
            style={{ height: `${h}mm`, padding: `${p.slipTop}mm ${p.right}mm ${p.bottom}mm ${p.left}mm`, boxSizing: 'border-box', overflow: 'hidden' }}>
            {it.node}
          </div>
        ))}
      </div>
    </>
  );
}

export async function Letterhead({ b, title }: { b: Pick<BP, 'project' | 'address_p' | 'phone_p'>; title: string }) {
  const { p } = await paperOf('files');
  if (p.on) {
    // the paper already carries the name and logo: only the title, if wanted
    return p.title ? <div className="text-center mb-3"><div className="inline-block px-4 py-1 border-2 border-[#101828] font-bold text-sm uppercase tracking-wider">{title}</div></div> : null;
  }
  return (
    <div className="text-center border-b-2 border-[#101828] pb-3 mb-4 relative">
      <DocLogo group="files" />
      <div className="flex items-center justify-center gap-3">
        <DocLogoBeside group="files" />
        <div>
          <div className="text-2xl font-extrabold uppercase tracking-wide">{b.project}</div>
          {(b.address_p || b.phone_p) && <div className="text-xs">{[b.address_p, b.phone_p].filter(Boolean).join(' · ')}</div>}
        </div>
      </div>
      <div className="inline-block mt-2 px-4 py-1 bg-[#101828] text-white font-bold text-sm uppercase tracking-wider">{title}</div>
    </div>
  );
}

/** CNIC / phone in separate boxes like the Excel form */
export function Boxes({ value, len }: { value: string | null; len: number }) {
  const chars = (value || '').split('');
  return (
    <span className="inline-flex gap-[2px]">
      {Array.from({ length: Math.max(len, chars.length) }).map((_, i) => (
        <span key={i} className="w-[18px] h-[22px] border border-[#101828] text-[12px] flex items-center justify-center font-semibold">{chars[i] || ''}</span>
      ))}
    </span>
  );
}
