import { q } from '@/lib/db';
import { money } from '@/lib/format';

/** Lines of one voucher, shown inside an expandable row. */
export default async function VoucherLines({ id }: { id: number }) {
  const lines = await q<{ chld_vch_id: number; GSL_code: number; GSL: string; Description: string; Debit: number; Credit: number; dept: string | null }>(
    'SELECT c.chld_vch_id, c.GSL_code, c.GSL, c.Description, c.Debit, c.Credit, d.Department AS dept FROM fin_vch_chld c LEFT JOIN fin_dept d ON d.Code = c.Department WHERE c.mas_vch_id = ? ORDER BY c.chld_vch_id',
    [id],
  );
  return (
    <div className="overflow-x-auto border border-[#E4E7EC] rounded-xl bg-white">
      <table className="tbl min-w-[600px]">
        <thead><tr><th>Dept</th><th>A/C</th><th>Description</th><th className="num">Debit</th><th className="num">Credit</th></tr></thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.chld_vch_id}><td>{l.dept || '—'}</td><td><b className="tabular-nums">{l.GSL_code}</b> · {l.GSL}</td><td>{l.Description}</td><td className="num">{Number(l.Debit) ? money(l.Debit, { rs: false }) : ''}</td><td className="num">{Number(l.Credit) ? money(l.Credit, { rs: false }) : ''}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
