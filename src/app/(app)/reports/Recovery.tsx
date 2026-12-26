import Link from 'next/link';
import { q } from '@/lib/db';
import { fdate, money } from '@/lib/format';
import { instStatus } from '@/lib/society';
import { Empty } from '@/components/ui';

type Row = {
  id: number; reg_no: string; name: string; phone1: string | null; plot_no: string; block: string; cat: string; total_price: number;
  paid: number; due_till: number; overdue: number; overdue_n: number; oldest: string | null; next_due: string | null; next_amt: number | null; inst_n: number;
};
export type RecoveryParams = { asof: string; block?: string; q?: string; show?: string; sort?: string; file?: string };

const pct = (a: number, b: number) => (b > 0.009 ? `${Math.round((a / b) * 1000) / 10}%` : '—');
const daysBetween = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000));

/** One report: price, recovery, what is due till the date, and overdue, for every file (or one plot). */
export default async function Recovery({ pid, p }: { pid: number; p: RecoveryParams }) {
  const asof = p.asof;
  const blockF = Number(p.block || 0);
  const fileF = Number(p.file || 0);
  const term = (p.q || '').trim().slice(0, 60);
  const show = ['all', 'overdue', 'clear', 'paid'].includes(p.show || '') ? p.show! : 'all';
  const sort = ['overdue', 'oldest', 'reg', 'balance'].includes(p.sort || '') ? p.sort! : 'overdue';

  const where = ["b.project_id = ?", "b.status = 'APPROVED'"];
  const args: (string | number)[] = [pid];
  if (blockF) { where.push('p.block_id = ?'); args.push(blockF); }
  if (fileF) { where.push('b.id = ?'); args.push(fileF); }
  if (term) { where.push('(b.reg_no LIKE ? OR p.plot_no = ? OR cu.name LIKE ? OR REPLACE(cu.cnic, \'-\', \'\') LIKE ?)'); args.push(`%${term}%`, term, `%${term}%`, `%${term.replace(/\D/g, '') || term}%`); }

  const [rows, blocks, files] = await Promise.all([
    q<Row>(
      `SELECT b.id, b.reg_no, cu.name, cu.phone1, p.plot_no, bl.name AS block, pc.name AS cat, b.total_price,
              COALESCE(SUM(i.paid_amount), 0) AS paid,
              COALESCE(SUM(IF(i.due_date <= ?, i.amount, 0)), 0) AS due_till,
              COALESCE(SUM(IF(i.due_date < ?, GREATEST(i.amount - i.paid_amount, 0), 0)), 0) AS overdue,
              COALESCE(SUM(i.due_date < ? AND i.amount - i.paid_amount > 0.009), 0) AS overdue_n,
              DATE_FORMAT(MIN(IF(i.due_date < ? AND i.amount - i.paid_amount > 0.009, i.due_date, NULL)), '%Y-%m-%d') AS oldest,
              DATE_FORMAT(MIN(IF(i.due_date >= ? AND i.amount - i.paid_amount > 0.009, i.due_date, NULL)), '%Y-%m-%d') AS next_due,
              (SELECT x.amount - x.paid_amount FROM installments x WHERE x.booking_id = b.id AND x.due_date >= ? AND x.amount - x.paid_amount > 0.009 ORDER BY x.due_date, x.seq LIMIT 1) AS next_amt,
              COUNT(i.id) AS inst_n
         FROM bookings b JOIN customers cu ON cu.id = b.customer_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id
         JOIN plot_categories pc ON pc.id = p.category_id LEFT JOIN installments i ON i.booking_id = b.id
        WHERE ${where.join(' AND ')}
        GROUP BY b.id`,
      [asof, asof, asof, asof, asof, asof, ...args]),
    q<{ id: number; name: string; phase: string }>('SELECT id, name, phase FROM blocks WHERE project_id = ? ORDER BY phase, name', [pid]),
    q<{ id: number; reg_no: string; plot_no: string; block: string; name: string }>(
      `SELECT b.id, b.reg_no, p.plot_no, bl.name AS block, cu.name FROM bookings b JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id JOIN customers cu ON cu.id = b.customer_id
        WHERE b.project_id = ? AND b.status = 'APPROVED' ${blockF ? 'AND p.block_id = ?' : ''} ORDER BY bl.name, CAST(p.plot_no AS UNSIGNED), p.plot_no`, blockF ? [pid, blockF] : [pid]),
  ]);

  const bal = (r: Row) => Math.max(0, Number(r.total_price) - Number(r.paid));
  const shown = rows.filter((r) => {
    const od = Number(r.overdue) > 0.009;
    if (show === 'overdue') return od;
    if (show === 'clear') return !od && bal(r) > 0.009;
    if (show === 'paid') return bal(r) <= 0.009;
    return true;
  }).sort((a, b) =>
    sort === 'reg' ? a.reg_no.localeCompare(b.reg_no, undefined, { numeric: true })
      : sort === 'balance' ? bal(b) - bal(a)
        : sort === 'oldest' ? (a.oldest || '9999').localeCompare(b.oldest || '9999')
          : Number(b.overdue) - Number(a.overdue) || a.reg_no.localeCompare(b.reg_no, undefined, { numeric: true }));

  const T = shown.reduce((t, r) => ({
    price: t.price + Number(r.total_price), paid: t.paid + Number(r.paid), bal: t.bal + bal(r), due: t.due + Number(r.due_till),
    overdue: t.overdue + Number(r.overdue), odFiles: t.odFiles + (Number(r.overdue) > 0.009 ? 1 : 0), paidFiles: t.paidFiles + (bal(r) <= 0.009 ? 1 : 0),
  }), { price: 0, paid: 0, bal: 0, due: 0, overdue: 0, odFiles: 0, paidFiles: 0 });
  const recoveredOfDue = Math.max(0, T.due - T.overdue);

  // how old the overdue money is (by each unpaid installment's due date)
  const ids = shown.map((r) => r.id);
  const aging = ids.length ? (await q<{ b: string; amt: number }>(
    `SELECT CASE WHEN DATEDIFF(?, i.due_date) <= 30 THEN 'a' WHEN DATEDIFF(?, i.due_date) <= 90 THEN 'b' WHEN DATEDIFF(?, i.due_date) <= 180 THEN 'c' ELSE 'd' END AS b,
            SUM(i.amount - i.paid_amount) AS amt
       FROM installments i WHERE i.booking_id IN (${ids.map(() => '?').join(',')}) AND i.due_date < ? AND i.amount - i.paid_amount > 0.009 GROUP BY b`,
    [asof, asof, asof, ...ids, asof])) : [];
  const age = (k: string) => Number(aging.find((a) => a.b === k)?.amt || 0);

  // one file chosen: its full schedule below
  const one = (fileF || term) && shown.length === 1 ? shown[0] : null;
  const sched = one ? await q<{ id: number; seq: number; kind: string; description: string; due_date: string; amount: number; paid_amount: number }>(
    "SELECT id, seq, kind, description, DATE_FORMAT(due_date, '%Y-%m-%d') AS due_date, amount, paid_amount FROM installments WHERE booking_id = ? ORDER BY due_date, seq", [one.id]) : [];

  const Card = ({ l, v, sub, tone }: { l: string; v: string; sub?: string; tone?: 'red' | 'green' }) => (
    <div className="card-pad !py-3 flex flex-col gap-0.5 min-w-0">
      <span className="text-xs uppercase tracking-wide muted font-semibold">{l}</span>
      <span className={`text-lg font-bold tabular-nums whitespace-nowrap ${tone === 'red' ? 'text-[#B42318]' : tone === 'green' ? 'text-[#05603A]' : ''}`}>{v}</span>
      {sub && <span className="text-xs muted">{sub}</span>}
    </div>
  );
  const qs = (patch: Record<string, string>) => '/reports?' + new URLSearchParams({ r: 'recovery', asof, ...(blockF ? { block: String(blockF) } : {}), ...(term ? { q: term } : {}), show, sort, ...patch }).toString();

  return (
    <>
      <form className="card-pad !py-3 flex flex-wrap gap-3 items-end no-print">
        <input type="hidden" name="r" value="recovery" />
        <label className="label">As of<input type="date" name="asof" className="input" defaultValue={asof} /></label>
        <label className="label">Block<select name="block" className="input" defaultValue={blockF || ''}><option value="">All blocks</option>{blocks.map((b) => <option key={b.id} value={b.id}>{b.phase} · {b.name}</option>)}</select></label>
        <label className="label">Plot / file<select name="file" className="input max-w-[280px]" defaultValue={fileF || ''}><option value="">All files</option>{files.map((f) => <option key={f.id} value={f.id}>Plot {f.plot_no} · {f.block} · {f.reg_no} · {f.name}</option>)}</select></label>
        <label className="label">Search<input name="q" className="input w-44" defaultValue={term} placeholder="Plot #, reg #, name, CNIC" /></label>
        <label className="label">Show<select name="show" className="input" defaultValue={show}><option value="all">All files</option><option value="overdue">Overdue only</option><option value="clear">Up to date (not overdue)</option><option value="paid">Fully paid</option></select></label>
        <label className="label">Sort<select name="sort" className="input" defaultValue={sort}><option value="overdue">Most overdue first</option><option value="oldest">Oldest overdue first</option><option value="balance">Biggest balance first</option><option value="reg">Registration #</option></select></label>
        <button className="btn btn-primary">Show</button>
        {(blockF || fileF || term || show !== 'all') ? <Link href={`/reports?r=recovery&asof=${asof}`} className="link text-sm pb-2.5">Clear filters</Link> : null}
      </form>

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        <Card l="Files" v={String(shown.length)} sub={`${T.odFiles} overdue · ${T.paidFiles} fully paid`} />
        <Card l="Total plot price" v={money(T.price)} />
        <Card l="Total recovery" v={money(T.paid)} sub={`${pct(T.paid, T.price)} of total price`} tone="green" />
        <Card l="Balance left" v={money(T.bal)} sub={`${pct(T.bal, T.price)} of total price`} />
        <Card l={`Due till ${fdate(asof)}`} v={money(T.due)} sub={`${pct(recoveredOfDue, T.due)} of it recovered`} />
        <Card l="Overdue" v={money(T.overdue)} sub={`${T.odFiles} file${T.odFiles === 1 ? '' : 's'}`} tone={T.overdue > 0.009 ? 'red' : 'green'} />
      </div>
      {T.overdue > 0.009 && (
        <div className="card-pad !py-3 flex flex-wrap gap-x-8 gap-y-1 text-sm items-center">
          <b>How old the overdue is</b>
          <span>1–30 days <b className="tabular-nums">{money(age('a'))}</b></span>
          <span>31–90 days <b className="tabular-nums">{money(age('b'))}</b></span>
          <span>91–180 days <b className="tabular-nums text-[#B54708]">{money(age('c'))}</b></span>
          <span>Over 180 days <b className="tabular-nums text-[#B42318]">{money(age('d'))}</b></span>
        </div>
      )}

      <section className="card overflow-x-auto">
        <table className="tbl min-w-[1180px]" data-export>
          <thead><tr>
            <th>Reg #</th><th>Customer</th><th>Contact</th><th>Plot</th>
            <th className="num">Total price</th><th className="num">Recovered</th><th className="num">Rec. %</th><th className="num">Balance</th>
            <th className="num">Due till date</th><th className="num">Overdue</th><th className="num">Late inst.</th><th>Oldest due</th><th className="num">Days late</th><th>Next due</th>
          </tr></thead>
          <tbody>
            {shown.map((r) => {
              const od = Number(r.overdue) > 0.009;
              const done = bal(r) <= 0.009;
              return (
                <tr key={r.id}>
                  <td className="whitespace-nowrap"><Link href={qs({ file: String(r.id) })} className="link" title="Show this file's schedule">{r.reg_no}</Link></td>
                  <td><Link href={`/bookings/${r.id}`} className="link">{r.name}</Link></td>
                  <td className="whitespace-nowrap">{r.phone1}</td>
                  <td className="whitespace-nowrap">{r.plot_no} · {r.block}<div className="text-xs muted">{r.cat}</div></td>
                  <td className="num">{money(r.total_price, { rs: false })}</td>
                  <td className="num text-[#05603A]">{money(r.paid, { rs: false })}</td>
                  <td className="num">{pct(Number(r.paid), Number(r.total_price))}</td>
                  <td className="num font-semibold">{done ? <span className="badge b-green">Paid</span> : money(bal(r), { rs: false })}</td>
                  <td className="num">{money(r.due_till, { rs: false })}</td>
                  <td className={`num font-semibold ${od ? 'text-[#B42318]' : 'muted'}`}>{od ? money(r.overdue, { rs: false }) : '—'}</td>
                  <td className="num">{Number(r.overdue_n) || ''}</td>
                  <td className="whitespace-nowrap">{r.oldest ? fdate(r.oldest) : ''}</td>
                  <td className={`num ${r.oldest && daysBetween(r.oldest, asof) > 90 ? 'text-[#B42318] font-semibold' : ''}`}>{r.oldest ? daysBetween(r.oldest, asof) : ''}</td>
                  <td className="whitespace-nowrap">{r.next_due ? <>{fdate(r.next_due)}<div className="text-xs muted">{money(r.next_amt)}</div></> : done ? '' : '—'}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot><tr className="font-bold border-t-2 border-[#101828]">
            <td colSpan={4} className="px-3 py-3">Total ({shown.length} file{shown.length === 1 ? '' : 's'})</td>
            <td className="num px-3">{money(T.price, { rs: false })}</td><td className="num px-3">{money(T.paid, { rs: false })}</td><td className="num px-3">{pct(T.paid, T.price)}</td>
            <td className="num px-3">{money(T.bal, { rs: false })}</td><td className="num px-3">{money(T.due, { rs: false })}</td><td className="num px-3 text-[#B42318]">{money(T.overdue, { rs: false })}</td>
            <td colSpan={4}></td>
          </tr></tfoot>
        </table>
        {shown.length === 0 && <Empty>No files match.</Empty>}
      </section>

      {one && (
        <section className="card overflow-x-auto">
          <div className="px-5 pt-4 pb-2 flex flex-wrap justify-between gap-2 items-baseline">
            <h2>Schedule · Plot {one.plot_no} · {one.block} · {one.name}</h2>
            <span className="flex gap-3 text-sm no-print"><Link href={`/bookings/${one.id}`} className="link">Open file</Link><Link href={`/print/statement/${one.id}`} target="_blank" className="link">Print statement</Link></span>
          </div>
          <table className="tbl min-w-[760px]">
            <thead><tr><th>#</th><th>Due</th><th>Description</th><th className="num">Amount</th><th className="num">Paid</th><th className="num">Left</th><th>Status</th></tr></thead>
            <tbody>{sched.map((i) => {
              const st = instStatus(i, asof);
              const left = Math.max(0, Number(i.amount) - Number(i.paid_amount));
              return <tr key={i.id}><td className="muted">{i.seq}</td><td className="whitespace-nowrap">{fdate(i.due_date)}</td><td>{i.description}</td><td className="num">{money(i.amount, { rs: false })}</td><td className="num">{Number(i.paid_amount) ? money(i.paid_amount, { rs: false }) : ''}</td><td className="num">{left > 0.009 ? money(left, { rs: false }) : ''}</td>
                <td><span className={`badge ${st === 'Paid' ? 'b-green' : st === 'Overdue' ? 'b-red' : st === 'Partial' ? 'b-amber' : st === 'Due' ? 'b-blue' : 'b-gray'}`}>{st}</span></td></tr>;
            })}</tbody>
          </table>
        </section>
      )}
    </>
  );
}
