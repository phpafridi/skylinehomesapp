import 'server-only';
import { PrintLogo } from '@/components/BrandMark';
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

export function Letterhead({ b, title }: { b: Pick<BP, 'project' | 'address_p' | 'phone_p'>; title: string }) {
  return (
    <div className="text-center border-b-2 border-[#101828] pb-3 mb-4">
      <div className="flex justify-center mb-1"><PrintLogo height={56} /></div>
      <div className="text-2xl font-extrabold uppercase tracking-wide">{b.project}</div>
      {(b.address_p || b.phone_p) && <div className="text-xs">{[b.address_p, b.phone_p].filter(Boolean).join(' · ')}</div>}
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
