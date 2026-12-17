import { Fragment } from 'react';
import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { q } from '@/lib/db';
import { RANGE, dayBefore, movements } from '@/lib/accounts';
import { atLabel, dmy, fdate, money, todayIso } from '@/lib/format';
import { currentProject } from '@/lib/project';
import ExportButtons from '@/components/ExportButtons';

type SP = { r?: string; from?: string; to?: string; gl?: string; gsl?: string; dept?: string; type?: string; own?: string };
type Acc = { code: number; name: string; parent: number | null; GL_id: number; GL_name: string; gl_start: number; gl_end: number; ma_id: number; main_account: string; nature: string };
type Gl = { GL_id: number; GL_name: string; rang_start: number; rang_end: number; ma_id: number; main_account: string; nature: string };

const TITLES: Record<string, string> = {
  ledger: 'GSL Report (Ledger)', 'tb-gl': 'Trial Balance – GL', 'tb-gsl': 'Trial Balance – GSL', 'bs-gl': 'Balance Sheet – GL', 'bs-gsl': 'Balance Sheet – GSL',
  pl: 'Profit & Loss', 'pl-detail': 'Profit & Loss – Overall', 'pl-dept': 'Profit & Loss by Department', vtype: 'Voucher Type Report', activity: 'Daily Activity Report', cashbank: 'Cash & Bank Report',
};

const m = (x: number) => (Math.abs(x) < 0.005 ? '—' : money(x, { rs: false }));
const drcr = (x: number) => (Math.abs(x) < 0.005 ? '—' : `${money(Math.abs(x), { rs: false })} ${x > 0 ? 'Dr' : 'Cr'}`);

export default async function ReportView({ searchParams }: { searchParams: Promise<SP> }) {
  await requireUser('acc.reports');
  const sp = await searchParams;
  const r = sp.r || 'tb-gl';
  const to = sp.to || todayIso();
  const from = sp.from || to.slice(0, 8) + '01';
  const project = await currentProject();

  const [accs, gls] = await Promise.all([
    q<Acc>(`SELECT s.GSL_code AS code, s.GSL_name AS name, s.parent_code AS parent, g.GL_id, g.GL_name, g.rang_start AS gl_start, g.rang_end AS gl_end, ma.ma_id, ma.main_account, ma.nature
              FROM fin_gsl s JOIN fin_gl g ON g.GL_id = s.GL_id JOIN fin_mainaccounts ma ON ma.ma_id = g.ma_id ORDER BY s.GSL_code`),
    q<Gl>('SELECT g.GL_id, g.GL_name, g.rang_start, g.rang_end, ma.ma_id, ma.main_account, ma.nature FROM fin_gl g JOIN fin_mainaccounts ma ON ma.ma_id = g.ma_id ORDER BY g.rang_start'),
  ]);

  const header = (
    <div className="flex flex-wrap justify-between items-start gap-3">
      <div>
        <div className="text-sm font-bold uppercase tracking-wide muted">{project?.name || 'Society'}</div>
        <h1>{TITLES[r] || 'Report'}</h1>
        <p className="text-sm muted mt-1">{r.startsWith('bs') ? `As at ${fdate(to)}` : `${fdate(from)} to ${fdate(to)}`} · authenticated vouchers only</p>
      </div>
      <div className="flex gap-2 no-print">
        <Link href="/accounts/reports" className="btn btn-sm">← Reports</Link>
        <ExportButtons filename={`${r}_${from}_${to}`} />
      </div>
    </div>
  );

  // Sum of (Dr − Cr) of every code in [a, b]
  const sumRange = (map: Map<number, { dr: number; cr: number }>, a: number, b: number) => {
    let dr = 0, cr = 0;
    for (const [code, v] of map) if (code >= a && code <= b) { dr += v.dr; cr += v.cr; }
    return { dr, cr, net: dr - cr };
  };

  // GSL lists: a group is shown as a header with its total, then its own entries (if any) and its sub-accounts.
  // Only the real accounts are counted in totals, so nothing is counted twice.
  const isGroup = (code: number) => accs.some((a) => a.parent === code);
  const inOrder = (list: Acc[]) => list.filter((a) => !a.parent || !list.some((p) => p.code === a.parent))
    .flatMap((a) => (isGroup(a.code) ? [{ ...a, head: true }, { ...a, own: true }, ...list.filter((k) => k.parent === a.code)] : [a]))
    .map((a) => ({ head: false, own: false, ...a }));
  const groupCodes = (code: number) => [code, ...accs.filter((a) => a.parent === code).map((a) => a.code)];
  const sumCodes = (map: Map<number, { dr: number; cr: number }>, codes: number[]) => {
    let dr = 0, cr = 0;
    for (const c of codes) { const v = map.get(c); if (v) { dr += v.dr; cr += v.cr; } }
    return { dr, cr, net: dr - cr };
  };
  const subName = (a: Acc & { own?: boolean }) => (a.own ? `${a.name} (own entries)` : a.name);

  // ───────────── Trial balances ─────────────
  if (r === 'tb-gl' || r === 'tb-gsl') {
    const [open, per] = await Promise.all([movements(null, dayBefore(from)), movements(from, to)]);
    const glFilter = Number(sp.gl || 0);
    const rows = (r === 'tb-gl'
      ? gls.map((g) => ({ key: g.GL_id, code: g.rang_start, name: g.GL_name, link: `/accounts/reports/view?r=tb-gsl&gl=${g.GL_id}&from=${from}&to=${to}`, o: sumRange(open, g.rang_start, g.rang_end).net, p: sumRange(per, g.rang_start, g.rang_end) }))
      : inOrder(accs.filter((a) => !glFilter || a.GL_id === glFilter)).map((a) => {
          const codes = a.head ? groupCodes(a.code) : [a.code];
          return { key: `${a.code}${a.head ? 'h' : a.own ? 'o' : ''}`, code: a.code, name: a.head ? `${a.name} (group total)` : subName(a), head: a.head, child: !!a.parent || a.own,
            link: `/accounts/reports/view?r=ledger&gsl=${a.code}&from=${from}&to=${to}${a.own ? '&own=1' : ''}`, o: sumCodes(open, codes).net, p: sumCodes(per, codes) };
        })
    ).map((x) => ({ head: false, child: false, ...x })).filter((x) => Math.abs(x.o) > 0.005 || x.p.dr || x.p.cr);
    const tot = rows.filter((x) => !x.head).reduce((t, x) => {
      const c = x.o + x.p.dr - x.p.cr;
      return { o: t.o + x.o, dr: t.dr + x.p.dr, cr: t.cr + x.p.cr, cdr: t.cdr + (c > 0 ? c : 0), ccr: t.ccr + (c < 0 ? -c : 0) };
    }, { o: 0, dr: 0, cr: 0, cdr: 0, ccr: 0 });
    return (
      <>
        {header}
        {glFilter > 0 && <p className="text-sm">GL: <b>{gls.find((g) => g.GL_id === glFilter)?.GL_name}</b></p>}
        <section className="card overflow-x-auto">
          <table className="tbl min-w-[860px]" data-export>
            <thead><tr><th>Sr#</th><th>{r === 'tb-gl' ? 'Range' : 'GSL code'}</th><th>{r === 'tb-gl' ? 'GL Name' : 'Account'}</th><th className="num">Opening</th><th className="num">Period Debit</th><th className="num">Period Credit</th><th className="num">Closing Debit</th><th className="num">Closing Credit</th></tr></thead>
            <tbody>
              {rows.map((x, i) => {
                const c = x.o + x.p.dr - x.p.cr;
                return (
                  <tr key={x.key} className={x.head ? 'bg-[#F2F4F7] font-semibold italic' : ''}>
                    <td>{x.head ? '' : rows.slice(0, i + 1).filter((y) => !y.head).length}</td><td className={`tabular-nums ${x.child ? 'pl-6' : ''}`}>{x.code}</td>
                    <td className={x.child ? 'pl-6' : ''}><Link href={x.link} className="link font-medium">{x.name}</Link></td>
                    <td className="num">{drcr(x.o)}</td><td className="num">{m(x.p.dr)}</td><td className="num">{m(x.p.cr)}</td>
                    <td className="num">{c > 0.005 ? m(c) : '—'}</td><td className="num">{c < -0.005 ? m(-c) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr className="font-bold border-t-2 border-[#101828]"><td colSpan={3} className="px-3 py-3">Total</td><td className="num px-3">{drcr(tot.o)}</td><td className="num px-3">{m(tot.dr)}</td><td className="num px-3">{m(tot.cr)}</td><td className="num px-3">{m(tot.cdr)}</td><td className="num px-3">{m(tot.ccr)}</td></tr></tfoot>
          </table>
        </section>
        {!glFilter && <p className={`text-sm font-semibold ${Math.abs(tot.cdr - tot.ccr) < 0.01 ? 'text-[#05603A]' : 'text-[#B42318]'}`}>{Math.abs(tot.cdr - tot.ccr) < 0.01 ? 'Trial balance agrees: closing debits equal closing credits.' : `Difference: ${money(tot.cdr - tot.ccr)}`}</p>}
      </>
    );
  }

  // ───────────── Ledger ─────────────
  if (r === 'ledger') {
    const code = Number(sp.gsl || 0);
    const acc = accs.find((a) => a.code === code);
    if (!acc) return <>{header}<div className="alert-err">Pick an account on the reports page.</div></>;
    // A group's ledger shows its own entries and all its sub-accounts (own=1: only the group's own entries)
    const group = isGroup(code) && sp.own !== '1';
    const codes = group ? groupCodes(code) : [code];
    const nameOf = (c: number) => accs.find((a) => a.code === c)?.name || String(c);
    const [open, lines] = await Promise.all([
      movements(null, dayBefore(from)),
      q<{ VoucherDate: string; RefNo: string; vchr_type: string; mas_vch_id: number; GSL_code: number; Description: string; payee: string | null; Debit: number; Credit: number }>(
        `SELECT m.VoucherDate, m.RefNo, m.vchr_type, m.mas_vch_id, c.GSL_code, c.Description, COALESCE(c.payee, m.Payee) AS payee, c.Debit, c.Credit
           FROM fin_vch_chld c JOIN fin_vch_mas m ON m.mas_vch_id = c.mas_vch_id
          WHERE m.A_T = 'Yes' AND c.GSL_code IN (${codes.map(() => '?').join(',')}) AND m.VoucherDate BETWEEN ? AND ? ORDER BY m.VoucherDate, m.mas_vch_id, c.chld_vch_id`,
        [...codes, from, to],
      ),
    ]);
    let bal = sumCodes(open, codes).net;
    const opening = bal;
    let td = 0, tc = 0;
    return (
      <>
        {header}
        <p className="text-sm">Account: <b>{acc.code} · {acc.parent ? `${nameOf(acc.parent)} › ` : ''}{acc.name}</b> <span className="muted">({acc.GL_name})</span>
          {group && <> · <b>group</b> with {codes.length - 1} sub-account{codes.length === 2 ? '' : 's'} <Link href={`/accounts/reports/view?r=ledger&gsl=${code}&from=${from}&to=${to}&own=1`} className="link no-print">only its own entries</Link></>}
          {isGroup(code) && !group && <> · own entries only <Link href={`/accounts/reports/view?r=ledger&gsl=${code}&from=${from}&to=${to}`} className="link no-print">with sub-accounts</Link></>}</p>
        <section className="card overflow-x-auto">
          <table className="tbl min-w-[860px]" data-export>
            <thead><tr><th>Date</th><th>Voucher</th><th>Type</th>{group && <th>Account</th>}<th>Description</th><th className="num">Debit</th><th className="num">Credit</th><th className="num">Balance</th></tr></thead>
            <tbody>
              <tr className="bg-[#F9FAFB] font-semibold"><td colSpan={group ? 7 : 6}>Opening balance</td><td className="num">{drcr(opening)}</td></tr>
              {lines.map((l, i) => {
                bal += Number(l.Debit) - Number(l.Credit);
                td += Number(l.Debit); tc += Number(l.Credit);
                return (
                  <tr key={i}>
                    <td className="whitespace-nowrap">{dmy(l.VoucherDate)}</td>
                    <td><Link href={`/print/voucher/${l.mas_vch_id}`} target="_blank" className="link">{l.RefNo}</Link></td>
                    <td>{l.vchr_type}</td>{group && <td className="whitespace-nowrap"><span className="tabular-nums">{l.GSL_code}</span> · {l.GSL_code === code ? '(own)' : nameOf(l.GSL_code)}</td>}<td>{l.Description}{l.payee && <div className="text-xs muted">{l.payee}</div>}</td>
                    <td className="num">{m(Number(l.Debit))}</td><td className="num">{m(Number(l.Credit))}</td><td className="num">{drcr(bal)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr className="font-bold border-t-2 border-[#101828]"><td colSpan={group ? 5 : 4} className="px-3 py-3">Closing balance</td><td className="num px-3">{m(td)}</td><td className="num px-3">{m(tc)}</td><td className="num px-3">{drcr(bal)}</td></tr></tfoot>
          </table>
        </section>
      </>
    );
  }

  // ───────────── Balance sheet ─────────────
  if (r === 'bs-gl' || r === 'bs-gsl') {
    const bal = await movements(null, to);
    const items = (nature: string) =>
      (r === 'bs-gl'
        ? gls.filter((g) => g.nature === nature).map((g) => ({ key: g.GL_id, code: g.rang_start, name: g.GL_name, main: g.main_account, net: sumRange(bal, g.rang_start, g.rang_end).net }))
        : inOrder(accs.filter((a) => a.nature === nature)).map((a) => ({ key: `${a.code}${a.head ? 'h' : a.own ? 'o' : ''}`, code: a.code, name: a.head ? `${a.name} (group total)` : subName(a), main: a.main_account,
            head: a.head, child: !!a.parent || a.own, net: sumCodes(bal, a.head ? groupCodes(a.code) : [a.code]).net }))
      ).map((x) => ({ head: false, child: false, ...x })).filter((x) => Math.abs(x.net) > 0.005);
    const assets = items('ASSET');
    const liabs = items('LIABILITY').map((x) => ({ ...x, net: -x.net }));
    const rev = gls.filter((g) => g.nature === 'REVENUE').reduce((t, g) => t - sumRange(bal, g.rang_start, g.rang_end).net, 0);
    const exp = gls.filter((g) => g.nature === 'EXPENSE').reduce((t, g) => t + sumRange(bal, g.rang_start, g.rang_end).net, 0);
    const profit = rev - exp;
    const ta = assets.filter((x) => !x.head).reduce((t, x) => t + x.net, 0);
    const tl = liabs.filter((x) => !x.head).reduce((t, x) => t + x.net, 0) + profit;
    const block = (title: string, list: typeof assets, extra?: React.ReactNode, total?: number) => (
      <section className="card overflow-x-auto basis-[420px] grow">
        <table className="tbl" data-export>
          <thead><tr><th colSpan={2}>{title}</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {list.map((x, i) => (
              <Fragment key={x.key}>
                {(i === 0 || list[i - 1].main !== x.main) && <tr><td colSpan={3} className="font-bold text-brand">{x.main}</td></tr>}
                <tr className={x.head ? 'bg-[#F2F4F7] font-semibold italic' : ''}><td className={`tabular-nums muted ${x.child ? 'pl-6' : ''}`}>{x.code}</td><td className={x.child ? 'pl-6' : ''}>{x.name}</td><td className="num">{m(x.net)}</td></tr>
              </Fragment>
            ))}
            {extra}
          </tbody>
          <tfoot><tr className="font-bold border-t-2 border-[#101828]"><td colSpan={2} className="px-3 py-3">Total</td><td className="num px-3">{m(total ?? 0)}</td></tr></tfoot>
        </table>
      </section>
    );
    return (
      <>
        {header}
        <div className="flex flex-wrap gap-5 items-start">
          {block('Assets', assets, null, ta)}
          {block('Liabilities & Capital', liabs, <tr><td colSpan={2} className="font-semibold">Profit / (loss) to date</td><td className="num font-semibold">{m(profit)}</td></tr>, tl)}
        </div>
        <p className={`text-sm font-semibold ${Math.abs(ta - tl) < 0.01 ? 'text-[#05603A]' : 'text-[#B42318]'}`}>{Math.abs(ta - tl) < 0.01 ? 'Balance sheet balances.' : `Difference: ${money(ta - tl)}`}</p>
      </>
    );
  }

  // ───────────── Profit & loss ─────────────
  if (r === 'pl' || r === 'pl-detail') {
    const per = await movements(from, to);
    const list = (nature: string, sign: number) =>
      (r === 'pl'
        ? gls.filter((g) => g.nature === nature).map((g) => ({ key: g.GL_id, code: g.rang_start, name: g.GL_name, v: sign * sumRange(per, g.rang_start, g.rang_end).net }))
        : inOrder(accs.filter((a) => a.nature === nature)).map((a) => ({ key: `${a.code}${a.head ? 'h' : a.own ? 'o' : ''}`, code: a.code, name: a.head ? `${a.name} (group total)` : subName(a),
            head: a.head, child: !!a.parent || a.own, v: sign * sumCodes(per, a.head ? groupCodes(a.code) : [a.code]).net }))
      ).map((x) => ({ head: false, child: false, ...x })).filter((x) => Math.abs(x.v) > 0.005);
    const rev = list('REVENUE', -1);
    const exp = list('EXPENSE', 1);
    const tr = rev.filter((x) => !x.head).reduce((t, x) => t + x.v, 0);
    const te = exp.filter((x) => !x.head).reduce((t, x) => t + x.v, 0);
    const row = (x: (typeof rev)[number]) => <tr key={x.key} className={x.head ? 'bg-[#F2F4F7] font-semibold italic' : ''}><td className={`tabular-nums muted ${x.child ? 'pl-6' : ''}`}>{x.code}</td><td className={x.child ? 'pl-6' : ''}>{x.name}</td><td className="num">{m(x.v)}</td></tr>;
    return (
      <>
        {header}
        <section className="card overflow-x-auto max-w-3xl">
          <table className="tbl" data-export>
            <thead><tr><th>Code</th><th>Account</th><th className="num">Amount</th></tr></thead>
            <tbody>
              <tr><td colSpan={3} className="font-bold text-brand">Revenue</td></tr>
              {rev.map(row)}
              <tr className="font-bold bg-[#F9FAFB]"><td colSpan={2}>Total revenue</td><td className="num">{m(tr)}</td></tr>
              <tr><td colSpan={3} className="font-bold text-brand">Expenses</td></tr>
              {exp.map(row)}
              <tr className="font-bold bg-[#F9FAFB]"><td colSpan={2}>Total expenses</td><td className="num">{m(te)}</td></tr>
            </tbody>
            <tfoot><tr className="font-bold border-t-2 border-[#101828] text-base"><td colSpan={2} className="px-3 py-3">{tr - te >= 0 ? 'Net profit' : 'Net loss'}</td><td className="num px-3">{money(Math.abs(tr - te), { rs: false })}</td></tr></tfoot>
          </table>
        </section>
      </>
    );
  }

  if (r === 'pl-dept') {
    const rows = await q<{ code: number; dept: number | null; dr: number; cr: number }>(
      `SELECT c.GSL_code AS code, c.Department AS dept, SUM(c.Debit) AS dr, SUM(c.Credit) AS cr
         FROM fin_vch_chld c JOIN fin_vch_mas m ON m.mas_vch_id = c.mas_vch_id
        WHERE m.A_T = 'Yes' AND m.VoucherDate BETWEEN ? AND ? AND c.GSL_code >= 5000000 AND c.GSL_code <= 6999999
        GROUP BY c.GSL_code, c.Department`,
      [from, to],
    );
    const allDepts = await q<{ Code: number; Department: string }>('SELECT * FROM fin_dept ORDER BY Department');
    const deptFilter = Number(sp.dept || 0);
    const depts = [...allDepts.filter((d) => !deptFilter || d.Code === deptFilter), ...(deptFilter ? [] : [{ Code: 0, Department: 'No dept' }])];
    const val = (a: Acc, d: number) => {
      const x = rows.filter((row) => Number(row.code) === a.code && (Number(row.dept) || 0) === d).reduce((t, row) => t + Number(row.dr) - Number(row.cr), 0);
      return a.nature === 'REVENUE' ? -x : x;
    };
    const section = (nature: string) => accs.filter((a) => a.nature === nature).map((a) => ({ a, vals: depts.map((d) => val(a, d.Code)) })).filter((x) => x.vals.some((v) => Math.abs(v) > 0.005));
    const rev = section('REVENUE');
    const exp = section('EXPENSE');
    const colTot = (list: typeof rev) => depts.map((_, i) => list.reduce((t, x) => t + x.vals[i], 0));
    const tr = colTot(rev), te = colTot(exp);
    const sum = (a: number[]) => a.reduce((t, x) => t + x, 0);
    return (
      <>
        {header}
        <section className="card overflow-x-auto">
          <table className="tbl min-w-[800px]" data-export>
            <thead><tr><th>Account</th>{depts.map((d) => <th key={d.Code} className="num">{d.Department}</th>)}<th className="num">Total</th></tr></thead>
            <tbody>
              <tr><td colSpan={depts.length + 2} className="font-bold text-brand">Revenue</td></tr>
              {rev.map((x) => <tr key={x.a.code}><td>{x.a.code} · {x.a.parent ? `${accs.find((p) => p.code === x.a.parent)?.name} › ` : ''}{x.a.name}</td>{x.vals.map((v, i) => <td key={i} className="num">{m(v)}</td>)}<td className="num font-semibold">{m(sum(x.vals))}</td></tr>)}
              <tr className="font-bold bg-[#F9FAFB]"><td>Total revenue</td>{tr.map((v, i) => <td key={i} className="num">{m(v)}</td>)}<td className="num">{m(sum(tr))}</td></tr>
              <tr><td colSpan={depts.length + 2} className="font-bold text-brand">Expenses</td></tr>
              {exp.map((x) => <tr key={x.a.code}><td>{x.a.code} · {x.a.parent ? `${accs.find((p) => p.code === x.a.parent)?.name} › ` : ''}{x.a.name}</td>{x.vals.map((v, i) => <td key={i} className="num">{m(v)}</td>)}<td className="num font-semibold">{m(sum(x.vals))}</td></tr>)}
              <tr className="font-bold bg-[#F9FAFB]"><td>Total expenses</td>{te.map((v, i) => <td key={i} className="num">{m(v)}</td>)}<td className="num">{m(sum(te))}</td></tr>
            </tbody>
            <tfoot><tr className="font-bold border-t-2 border-[#101828]"><td className="px-3 py-3">Net profit / (loss)</td>{tr.map((v, i) => <td key={i} className="num px-3">{m(v - te[i])}</td>)}<td className="num px-3">{m(sum(tr) - sum(te))}</td></tr></tfoot>
          </table>
        </section>
      </>
    );
  }

  // ───────────── Voucher type report ─────────────
  if (r === 'vtype') {
    const type = ['CPV', 'CRV', 'BPV', 'BRV', 'JV'].includes(sp.type || '') ? sp.type! : 'CPV';
    const lines = await q<{ mas_vch_id: number; RefNo: string; VoucherDate: string; Payee: string | null; GSL_code: number; GSL: string; Description: string; Debit: number; Credit: number }>(
      `SELECT m.mas_vch_id, m.RefNo, m.VoucherDate, m.Payee, c.GSL_code, c.GSL, c.Description, c.Debit, c.Credit
         FROM fin_vch_mas m JOIN fin_vch_chld c ON c.mas_vch_id = m.mas_vch_id
        WHERE m.A_T = 'Yes' AND m.vchr_type = ? AND m.VoucherDate BETWEEN ? AND ? ORDER BY m.VoucherDate, m.mas_vch_id, c.chld_vch_id`,
      [type, from, to],
    );
    const td = lines.reduce((t, l) => t + Number(l.Debit), 0);
    return (
      <>
        {header}
        <p className="text-sm">Type: <b>{type}</b> · {new Set(lines.map((l) => l.mas_vch_id)).size} vouchers</p>
        <section className="card overflow-x-auto">
          <table className="tbl min-w-[900px]" data-export>
            <thead><tr><th>Date</th><th>Voucher</th><th>Payee</th><th>A/C</th><th>Description</th><th className="num">Debit</th><th className="num">Credit</th></tr></thead>
            <tbody>
              {lines.map((l, i) => {
                const first = i === 0 || lines[i - 1].mas_vch_id !== l.mas_vch_id;
                return (
                  <tr key={i} className={first && i > 0 ? 'border-t-2 border-[#D0D5DD]' : ''}>
                    <td className="whitespace-nowrap">{first ? dmy(l.VoucherDate) : ''}</td>
                    <td>{first ? <Link href={`/print/voucher/${l.mas_vch_id}`} target="_blank" className="link">{l.RefNo}</Link> : ''}</td>
                    <td>{first ? l.Payee : ''}</td>
                    <td>{l.GSL_code} · {l.GSL}</td><td>{l.Description}</td><td className="num">{m(Number(l.Debit))}</td><td className="num">{m(Number(l.Credit))}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr className="font-bold border-t-2 border-[#101828]"><td colSpan={5} className="px-3 py-3">Total</td><td className="num px-3">{m(td)}</td><td className="num px-3">{m(td)}</td></tr></tfoot>
          </table>
        </section>
      </>
    );
  }

  // ───────────── Daily activity ─────────────
  if (r === 'activity') {
    const rows = await q<{ mas_vch_id: number; RefNo: string; VoucherDate: string; vchr_type: string; Payee: string | null; UserName: string; submiton: string; Authenticate: string | null; A_T: string | null; td: number; tc: number }>(
      `SELECT m.mas_vch_id, m.RefNo, m.VoucherDate, m.vchr_type, m.Payee, m.UserName, m.submiton, m.Authenticate, m.A_T,
              COALESCE(SUM(c.Debit),0) AS td, COALESCE(SUM(c.Credit),0) AS tc
         FROM fin_vch_mas m LEFT JOIN fin_vch_chld c ON c.mas_vch_id = m.mas_vch_id
        WHERE (m.VoucherDate BETWEEN ? AND ?) OR (DATE(m.submiton) BETWEEN ? AND ?)
        GROUP BY m.mas_vch_id ORDER BY m.submiton`,
      [from, to, from, to],
    );
    const byUser = new Map<string, number>();
    rows.forEach((x) => byUser.set(x.UserName, (byUser.get(x.UserName) || 0) + 1));
    return (
      <>
        {header}
        <div className="flex flex-wrap gap-2">{[...byUser].map(([u, c]) => <span key={u} className="badge b-gray text-[13px]">{u}: {c} vouchers</span>)}</div>
        <section className="card overflow-x-auto">
          <table className="tbl min-w-[1000px]" data-export>
            <thead><tr><th>Ref No</th><th>Voucher Date</th><th>Type</th><th>Payee / Narration</th><th>Submitted By</th><th>Added On</th><th>Authenticated By</th><th className="num">Total Debit</th><th className="num">Total Credit</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((x) => (
                <tr key={x.mas_vch_id}>
                  <td><Link href={`/print/voucher/${x.mas_vch_id}`} target="_blank" className="link">{x.RefNo}</Link></td>
                  <td>{dmy(x.VoucherDate)}</td><td>{x.vchr_type}</td><td>{x.Payee}</td><td>{x.UserName}</td><td className="whitespace-nowrap">{x.submiton}</td>
                  <td>{x.A_T === 'Yes' ? x.Authenticate : ''}</td><td className="num">{m(Number(x.td))}</td><td className="num">{m(Number(x.tc))}</td><td>{atLabel(x.A_T)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </>
    );
  }

  // ───────────── Cash & bank ─────────────
  if (r === 'cashbank') {
    const [open, per] = await Promise.all([movements(null, dayBefore(from)), movements(from, to)]);
    const list = accs.filter((a) => (a.code >= RANGE.cash[0] && a.code <= RANGE.cash[1]) || (a.code >= RANGE.bank[0] && a.code <= RANGE.bank[1]));
    const rows = list.map((a) => {
      const o = sumRange(open, a.code, a.code).net;
      const p = sumRange(per, a.code, a.code);
      return { a, o, dr: p.dr, cr: p.cr, c: o + p.dr - p.cr };
    });
    const t = rows.reduce((s, x) => ({ o: s.o + x.o, dr: s.dr + x.dr, cr: s.cr + x.cr, c: s.c + x.c }), { o: 0, dr: 0, cr: 0, c: 0 });
    return (
      <>
        {header}
        <section className="card overflow-x-auto max-w-4xl">
          <table className="tbl" data-export>
            <thead><tr><th>Account</th><th className="num">Opening</th><th className="num">Receipts</th><th className="num">Payments</th><th className="num">Closing</th></tr></thead>
            <tbody>
              {rows.map((x) => (
                <tr key={x.a.code}>
                  <td><Link href={`/accounts/reports/view?r=ledger&gsl=${x.a.code}&from=${from}&to=${to}`} className="link font-medium">{x.a.code} · {x.a.name}</Link><div className="text-xs muted">{x.a.GL_name}</div></td>
                  <td className="num">{drcr(x.o)}</td><td className="num">{m(x.dr)}</td><td className="num">{m(x.cr)}</td><td className="num font-semibold">{drcr(x.c)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr className="font-bold border-t-2 border-[#101828]"><td className="px-3 py-3">Total cash & bank</td><td className="num px-3">{drcr(t.o)}</td><td className="num px-3">{m(t.dr)}</td><td className="num px-3">{m(t.cr)}</td><td className="num px-3">{drcr(t.c)}</td></tr></tfoot>
          </table>
        </section>
      </>
    );
  }

  return <>{header}<div className="alert-err">Unknown report.</div></>;
}
