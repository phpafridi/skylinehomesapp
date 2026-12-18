import Link from 'next/link';
import { getUser, can } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { dmy, money } from '@/lib/format';

export const dynamic = 'force-dynamic';

/** Small ledger shown in a popup when an account (A/C) is clicked on a voucher. */
export default async function LedgerPopup({ params }: { params: Promise<{ code: string }> }) {
  const user = await getUser();
  const code = Number((await params).code);
  if (!user) return <p className="p-4 text-sm">Please sign in again.</p>;
  if (!can(user, 'acc.reports')) return <p className="p-4 text-sm">Your role cannot see account ledgers (needs Finance Reports).</p>;
  const acc = await one<{ GSL_code: number; GSL_name: string; GL_name: string; parent: string | null }>(
    'SELECT s.GSL_code, s.GSL_name, g.GL_name, p.GSL_name AS parent FROM fin_gsl s JOIN fin_gl g ON g.GL_id = s.GL_id LEFT JOIN fin_gsl p ON p.GSL_code = s.parent_code WHERE s.GSL_code = ?', [code]);
  if (!acc) return <p className="p-4 text-sm">Account {code} not found.</p>;
  const kids = await q<{ GSL_code: number; GSL_name: string }>('SELECT GSL_code, GSL_name FROM fin_gsl WHERE parent_code = ? ORDER BY GSL_code', [code]);
  const codes = [code, ...kids.map((k) => k.GSL_code)];
  const inList = codes.map(() => '?').join(',');
  const rows = await q<{ mas_vch_id: number; VoucherDate: string; RefNo: string; vchr_type: string; GSL_code: number; Description: string; Debit: number; Credit: number }>(
    `SELECT m.mas_vch_id, DATE_FORMAT(m.VoucherDate, '%Y-%m-%d') AS VoucherDate, m.RefNo, m.vchr_type, c.GSL_code, c.Description, c.Debit, c.Credit
       FROM fin_vch_chld c JOIN fin_vch_mas m ON m.mas_vch_id = c.mas_vch_id
      WHERE m.A_T = 'Yes' AND c.GSL_code IN (${inList}) ORDER BY m.VoucherDate, m.mas_vch_id, c.chld_vch_id`, codes);
  const pending = await one<{ n: number; dr: number; cr: number }>(
    `SELECT COUNT(DISTINCT m.mas_vch_id) AS n, COALESCE(SUM(c.Debit),0) AS dr, COALESCE(SUM(c.Credit),0) AS cr FROM fin_vch_chld c JOIN fin_vch_mas m ON m.mas_vch_id = c.mas_vch_id
      WHERE (m.A_T IS NULL OR m.A_T <> 'Yes') AND c.GSL_code IN (${inList})`, codes);
  const LAST = 100;
  let bal = 0;
  const withBal = rows.map((r) => { bal += Number(r.Debit) - Number(r.Credit); return { ...r, bal }; });
  const shown = withBal.slice(-LAST);
  const before = withBal.length > LAST ? withBal[withBal.length - LAST - 1].bal : 0;
  const drcr = (b: number) => (Math.abs(b) < 0.005 ? '—' : `${money(Math.abs(b))} ${b > 0 ? 'Dr' : 'Cr'}`);
  const dr = rows.reduce((a, r) => a + Number(r.Debit), 0), cr = rows.reduce((a, r) => a + Number(r.Credit), 0);
  const nameOf = (c: number) => (c === code ? '(own)' : kids.find((k) => k.GSL_code === c)?.GSL_name ?? String(c));
  return (
    <div className="p-4 flex flex-col gap-3 text-sm bg-white min-h-screen">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-base font-bold">{acc.GSL_code} · {acc.parent ? `${acc.parent} › ` : ''}{acc.GSL_name}</div>
          <div className="muted text-xs">{acc.GL_name}{kids.length > 0 && ` · group with ${kids.length} sub-account${kids.length === 1 ? '' : 's'}`} · authenticated vouchers</div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-xs muted">Balance</div>
          <div className="text-lg font-bold tabular-nums">{drcr(bal)}</div>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 text-xs">
        <div className="rounded-lg bg-[#F6F7F9] px-3 py-2"><div className="muted">Total debit</div><b className="tabular-nums">{money(dr)}</b></div>
        <div className="rounded-lg bg-[#F6F7F9] px-3 py-2"><div className="muted">Total credit</div><b className="tabular-nums">{money(cr)}</b></div>
        <div className="rounded-lg bg-[#F6F7F9] px-3 py-2"><div className="muted">Entries</div><b className="tabular-nums">{rows.length}</b></div>
      </div>
      {pending && Number(pending.n) > 0 && (
        <div className="rounded-lg bg-[#FFFAEB] border border-[#FEDF89] px-3 py-2 text-xs text-[#93370D]">
          {pending.n} voucher{Number(pending.n) === 1 ? '' : 's'} not authenticated yet (Dr {money(pending.dr)} · Cr {money(pending.cr)}), not counted above.
        </div>
      )}
      <div className="overflow-auto rounded-xl border border-[#EAECF0]">
        <table className="tbl w-full text-xs">
          <thead><tr><th>Date</th><th>Voucher</th>{kids.length > 0 && <th>Account</th>}<th>Description</th><th className="num">Debit</th><th className="num">Credit</th><th className="num">Balance</th></tr></thead>
          <tbody>
            {withBal.length > LAST && <tr className="bg-[#F9FAFB]"><td colSpan={kids.length ? 6 : 5} className="muted">Earlier {withBal.length - LAST} entries</td><td className="num font-semibold">{drcr(before)}</td></tr>}
            {shown.map((r, i) => (
              <tr key={i}>
                <td className="whitespace-nowrap">{dmy(r.VoucherDate)}</td>
                <td className="whitespace-nowrap"><a href={`/print/voucher/${r.mas_vch_id}`} target="_top" className="link">{r.RefNo}</a></td>
                {kids.length > 0 && <td className="whitespace-nowrap">{nameOf(r.GSL_code)}</td>}
                <td>{r.Description}</td>
                <td className="num">{Number(r.Debit) ? money(r.Debit) : ''}</td>
                <td className="num">{Number(r.Credit) ? money(r.Credit) : ''}</td>
                <td className="num whitespace-nowrap">{drcr(r.bal)}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={7} className="text-center muted py-6">No authenticated entries yet.</td></tr>}
          </tbody>
        </table>
      </div>
      <Link href={`/accounts/reports/view?r=ledger&gsl=${code}&from=2000-01-01`} target="_top" className="link text-xs self-start">Open full ledger (dates, print, Excel) →</Link>
    </div>
  );
}
