import { notFound } from 'next/navigation';
import { one, q } from '@/lib/db';
import { VOUCHER_TYPES, atLabel, dmy, inWords, money } from '@/lib/format';
import { currentProject } from '@/lib/project';
import PrintBar from '../../PrintBar';
import { DocLogo, DocLogoBeside, DocWatermark, PaperSlips, paperOf } from '../../data';
import AccountLink from '@/components/AccountLink';

export default async function PrintVoucher({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ submitted?: string }> }) {
  const id = Number((await params).id);
  const sp = await searchParams;
  const v = await one<{ mas_vch_id: number; vchr_type: string; RefNo: string; VoucherDate: string; Payee: string | null; BookNo: string | null; UserName: string; A_T: string | null; Authenticate: string | null }>(
    'SELECT * FROM fin_vch_mas WHERE mas_vch_id = ?',
    [id],
  );
  if (!v) notFound();
  const [lines, p] = await Promise.all([
    q<{ chld_vch_id: number; GSL_code: number; GSL: string; Description: string; Debit: number; Credit: number; dept: string | null }>(
      'SELECT c.*, d.Department AS dept FROM fin_vch_chld c LEFT JOIN fin_dept d ON d.Code = c.Department WHERE c.mas_vch_id = ? ORDER BY c.chld_vch_id',
      [id],
    ),
    currentProject(),
  ]);
  const td = lines.reduce((t, l) => t + Number(l.Debit), 0);
  const tc = lines.reduce((t, l) => t + Number(l.Credit), 0);
  const cut = (t: string | null, n: number) => (t && t.length > n ? t.slice(0, n - 1) + '…' : t);
  const Body = ({ compact = false }: { compact?: boolean }) => (
    <>
        <div className={`grid grid-cols-2 gap-x-8 gap-y-0.5 ${compact ? 'mt-1' : 'mt-5'}`}>
          <div>Voucher No: <b>{v.RefNo}</b></div><div className="text-right">Date: <b>{dmy(v.VoucherDate)}</b></div>
          <div>{v.vchr_type === 'CRV' || v.vchr_type === 'BRV' ? 'Received from' : 'Payee'}: <b>{v.Payee}</b></div><div className="text-right">Book #: <b>{v.BookNo}</b></div>
          <div>Serial: {v.mas_vch_id}</div><div className="text-right">Status: <b>{atLabel(v.A_T)}</b></div>
        </div>
        <table className={`w-full border-collapse ${compact ? 'mt-1.5' : 'mt-4'}`} style={{ border: '1px solid #101828' }}>
          <thead><tr className="bg-[#F2F4F7]">{['Dept', 'A/C', 'Description', 'Debit', 'Credit'].map((h) => <th key={h} className={`border border-[#101828] px-2 ${compact ? 'py-0.5' : 'py-1.5'} text-left`}>{h}</th>)}</tr></thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.chld_vch_id}>
                <td className="border border-[#101828] px-2 py-0.5">{l.dept}</td>
                <td className="border border-[#101828] px-2 py-0.5"><AccountLink code={l.GSL_code}>{l.GSL_code} · {compact ? cut(l.GSL, 34) : l.GSL}</AccountLink></td>
                <td className="border border-[#101828] px-2 py-0.5">{compact ? cut(l.Description, 40) : l.Description}</td>
                <td className="border border-[#101828] px-2 py-1 text-right tabular-nums">{Number(l.Debit) ? money(l.Debit, { rs: false }) : ''}</td>
                <td className="border border-[#101828] px-2 py-1 text-right tabular-nums">{Number(l.Credit) ? money(l.Credit, { rs: false }) : ''}</td>
              </tr>
            ))}
            <tr className="font-bold"><td colSpan={3} className={`border border-[#101828] px-2 ${compact ? 'py-0.5' : 'py-1.5'}`}>Total</td><td className={`border border-[#101828] px-2 ${compact ? 'py-0.5' : 'py-1.5'} text-right`}>{money(td, { rs: false })}</td><td className={`border border-[#101828] px-2 ${compact ? 'py-0.5' : 'py-1.5'} text-right`}>{money(tc, { rs: false })}</td></tr>
          </tbody>
        </table>
        <div className="mt-2">Amount in words: <b>{inWords(td)}</b></div>
        <div className={`grid grid-cols-4 gap-6 text-center ${compact ? 'mt-5' : 'mt-16'}`}>
          {[['Prepared by', v.UserName], ['Checked by', ''], ['Authenticated by', v.A_T === 'Yes' ? v.Authenticate : ''], ['Received by', '']].map(([l, n]) => (
            <div key={l} className="border-t border-[#101828] pt-1">{l}<div className="font-semibold">{n}</div></div>
          ))}
        </div>
    </>
  );
  const { p: paper } = await paperOf('vouchers');
  const note = sp.submitted ? `Voucher ${v.RefNo} submitted for authentication` : undefined;
  if (paper.on) {
    // pre-printed voucher paper: the voucher in its slip(s), text and table only
    const labels = ['Office copy', 'Accounts copy', 'Payee copy'].slice(0, Math.min(paper.copies, paper.slips));
    return (
      <>
        <PrintBar share={{ kind: 'voucher', id }} back={{ href: `/accounts/voucher/${v.vchr_type}/${id}`, label: 'Voucher' }} note={note} />
        <PaperSlips group="vouchers" items={labels.map((l, i) => ({
          key: l, skip: i > 0,
          node: (
            <div className="text-[10.5px] leading-tight">
              <div className="flex justify-between items-baseline">{paper.title ? <b className="uppercase">{VOUCHER_TYPES[v.vchr_type]}</b> : <span />}{labels.length > 1 && <span className="text-[10px] uppercase tracking-wider font-semibold">{l}</span>}</div>
              <Body compact />
            </div>
          ),
        }))} />
      </>
    );
  }
  return (
    <>
      <PrintBar share={{ kind: 'voucher', id }} back={{ href: `/accounts/voucher/${v.vchr_type}/${id}`, label: 'Voucher' }} note={note} />
      <div data-doc className="max-w-[800px] mx-auto bg-white relative p-10 my-6 print:my-0 print:p-0 text-[13px]">
        <DocWatermark group="vouchers" />
        <div className="text-center">
          <DocLogo group="vouchers" />
          <div className="flex items-center justify-center gap-3">
            <DocLogoBeside group="vouchers" />
            <div>
              <div className="text-xl font-extrabold uppercase">{p?.name}</div>
              {p?.address && <div className="text-xs">{p.address}{p.phone ? ' · ' + p.phone : ''}</div>}
            </div>
          </div>
          <div className="text-lg font-bold mt-2 underline">{VOUCHER_TYPES[v.vchr_type]}</div>
        </div>
        <Body />
      </div>
    </>
  );
}
