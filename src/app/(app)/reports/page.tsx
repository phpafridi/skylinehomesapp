import { syncAgentFromLedger } from '@/lib/filesync';
import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { q } from '@/lib/db';
import { currentProject } from '@/lib/project';
import { fdate, money, todayIso } from '@/lib/format';
import { kanalMarlaText, type Measures } from '@/lib/units';
import { Empty, PageHeader } from '@/components/ui';
import ExportButtons from '@/components/ExportButtons';
import Recovery from './Recovery';

const R = [['recovery', 'Recovery & overdue'], ['overdue', 'Overdue installments'], ['balances', 'Customer balances'], ['inventory', 'Plot inventory'], ['sales', 'Plot sales'], ['commission', 'Commission'], ['refunds', 'Cancellations & refunds'], ['transfers', 'Transfers'], ['possession', 'Possession']] as const;

export default async function SocietyReports({ searchParams }: { searchParams: Promise<{ r?: string; asof?: string; from?: string; to?: string; block?: string; type?: string; q?: string; show?: string; sort?: string; file?: string }> }) {
  const user = await requireUser('reports.view');
  const project = await currentProject();
  const pid = project?.id ?? 0;
  const sp = await searchParams;
  const r = R.some(([k]) => k === sp.r) ? sp.r! : 'recovery';
  const asof = sp.asof || todayIso();
  const to = sp.to || todayIso();
  const from = sp.from || to.slice(0, 5) + '01-01';

  let body: React.ReactNode = null;
  if (r === 'recovery') {
    body = <Recovery pid={pid} p={{ asof, block: sp.block, q: sp.q, show: sp.show, sort: sp.sort, file: sp.file }} />;
  } else if (r === 'overdue') {
    const rows = await q<{ booking_id: number; name: string; phone1: string | null; reg_no: string; plot_no: string; block: string; n: number; amt: number; oldest: string }>(
      `SELECT b.id AS booking_id, cu.name, cu.phone1, b.reg_no, p.plot_no, bl.name AS block, COUNT(*) AS n, SUM(i.amount - i.paid_amount) AS amt, MIN(i.due_date) AS oldest
         FROM installments i JOIN bookings b ON b.id = i.booking_id JOIN customers cu ON cu.id = b.customer_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id
        WHERE b.project_id = ? AND b.status = 'APPROVED' AND i.due_date < ? AND i.amount - i.paid_amount > 0.009
        GROUP BY b.id ORDER BY oldest`,
      [pid, asof],
    );
    const tot = rows.reduce((t, x) => t + Number(x.amt), 0);
    body = (
      <>
        <form className="flex gap-3 items-end no-print"><input type="hidden" name="r" value="overdue" /><label className="label">As of<input type="date" name="asof" className="input" defaultValue={asof} /></label><button className="btn">Show</button></form>
        <section className="card overflow-x-auto">
          <table className="tbl min-w-[800px]" data-export>
            <thead><tr><th>Customer</th><th>Contact</th><th>Reg #</th><th>Plot</th><th className="num">Installments</th><th>Oldest due</th><th className="num">Amount overdue</th></tr></thead>
            <tbody>{rows.map((x) => <tr key={x.booking_id}><td><Link href={`/bookings/${x.booking_id}`} className="link">{x.name}</Link></td><td>{x.phone1}</td><td>{x.reg_no}</td><td>{x.plot_no} · {x.block}</td><td className="num">{x.n}</td><td>{fdate(x.oldest)}</td><td className="num font-semibold text-[#B42318]">{money(x.amt)}</td></tr>)}</tbody>
            <tfoot><tr className="font-bold border-t-2 border-[#101828]"><td colSpan={6} className="px-3 py-3">Total ({rows.length} customers)</td><td className="num px-3">{money(tot)}</td></tr></tfoot>
          </table>
          {rows.length === 0 && <Empty>Nothing overdue.</Empty>}
        </section>
      </>
    );
  } else if (r === 'balances') {
    const rows = await q<{ id: number; name: string; reg_no: string; plot_no: string; block: string; total_price: number; paid: number; next_due: string | null }>(
      `SELECT b.id, cu.name, b.reg_no, p.plot_no, bl.name AS block, b.total_price,
              (SELECT COALESCE(SUM(paid_amount),0) FROM installments i WHERE i.booking_id = b.id) AS paid,
              (SELECT MIN(due_date) FROM installments i WHERE i.booking_id = b.id AND i.amount - i.paid_amount > 0.009) AS next_due
         FROM bookings b JOIN customers cu ON cu.id = b.customer_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id
        WHERE b.project_id = ? AND b.status = 'APPROVED' ORDER BY cu.name`,
      [pid],
    );
    const t = rows.reduce((a, x) => ({ total: a.total + Number(x.total_price), paid: a.paid + Number(x.paid) }), { total: 0, paid: 0 });
    body = (
      <section className="card overflow-x-auto">
        <table className="tbl min-w-[800px]" data-export>
          <thead><tr><th>Customer</th><th>Reg #</th><th>Plot</th><th className="num">Total price</th><th className="num">Paid</th><th className="num">Balance</th><th>Next due</th></tr></thead>
          <tbody>{rows.map((x) => <tr key={x.id}><td><Link href={`/bookings/${x.id}`} className="link">{x.name}</Link></td><td>{x.reg_no}</td><td>{x.plot_no} · {x.block}</td><td className="num">{money(x.total_price)}</td><td className="num">{money(x.paid)}</td><td className="num font-semibold">{money(Number(x.total_price) - Number(x.paid))}</td><td>{x.next_due ? fdate(x.next_due) : 'Fully paid'}</td></tr>)}</tbody>
          <tfoot><tr className="font-bold border-t-2 border-[#101828]"><td colSpan={3} className="px-3 py-3">Total</td><td className="num px-3">{money(t.total)}</td><td className="num px-3">{money(t.paid)}</td><td className="num px-3">{money(t.total - t.paid)}</td><td></td></tr></tfoot>
        </table>
        {rows.length === 0 && <Empty>No approved bookings yet.</Empty>}
      </section>
    );
  } else if (r === 'inventory') {
    // every plot with its live state: sold (approved), awaiting approval, reserved, available, on hold
    const ms: Measures = { marlaSqft: Number(project?.marla_sqft) || 225, kanalMarla: Number(project?.kanal_marla) || 20 };
    const blockF = Number(sp.block || 0);
    const typeF = sp.type === 'RESIDENTIAL' || sp.type === 'COMMERCIAL' ? sp.type : '';
    const blocks = await q<{ id: number; name: string; phase: string }>('SELECT id, name, phase FROM blocks WHERE project_id = ? ORDER BY phase, name', [pid]);
    type Row = { block_id: number; block: string; phase: string; cat_id: number; cat: string; size: number; type: string; total: number; sold: number; booked: number; reserved: number; available: number; held: number;
      sale_value: number; collected: number; list_left: number };
    const rows = await q<Row>(
      `SELECT bl.id AS block_id, bl.name AS block, bl.phase, pc.id AS cat_id, pc.name AS cat, pc.size_marla AS size, p.type,
              COUNT(*) AS total,
              SUM(p.status = 'SOLD') AS sold, SUM(p.status = 'BOOKED') AS booked,
              SUM(p.status = 'AVAILABLE' AND r.id IS NOT NULL) AS reserved, SUM(p.status = 'AVAILABLE' AND r.id IS NULL) AS available,
              SUM(p.status = 'BLOCKED') AS held,
              COALESCE(SUM(b.total_price), 0) AS sale_value,
              COALESCE(SUM(b.collected), 0) AS collected,
              COALESCE(SUM(CASE WHEN p.status IN ('AVAILABLE','BLOCKED') THEN pc.base_price * (1 + COALESCE(f.charge_pct, 0) / 100) + pc.development_charges END), 0) AS list_left
         FROM plots p
         JOIN blocks bl ON bl.id = p.block_id JOIN plot_categories pc ON pc.id = p.category_id
         LEFT JOIN plot_features f ON f.id = p.feature_id
         LEFT JOIN plot_reservations r ON r.id = (SELECT MAX(x.id) FROM plot_reservations x WHERE x.plot_id = p.id AND x.status = 'ACTIVE' AND x.reserved_until >= CURDATE())
         LEFT JOIN (SELECT bk.plot_id, bk.total_price,
                           (SELECT COALESCE(SUM(pay.amount), 0) FROM payments pay WHERE pay.booking_id = bk.id AND pay.is_transfer_fee = 0 AND pay.is_registration_fee = 0) AS collected
                      FROM bookings bk WHERE bk.status IN ('APPROVED','PENDING')) b ON b.plot_id = p.id AND p.status IN ('SOLD','BOOKED')
        WHERE p.project_id = ? ${blockF ? 'AND p.block_id = ?' : ''} ${typeF ? 'AND p.type = ?' : ''}
        GROUP BY bl.id, pc.id, p.type
        ORDER BY bl.phase, bl.name, pc.size_marla, p.type`,
      [pid, ...(blockF ? [blockF] : []), ...(typeF ? [typeF] : [])],
    );
    const N = (x: unknown) => Number(x) || 0;
    const sum = (list: Row[]) => list.reduce((a, x) => ({
      total: a.total + N(x.total), sold: a.sold + N(x.sold), booked: a.booked + N(x.booked), reserved: a.reserved + N(x.reserved), available: a.available + N(x.available), held: a.held + N(x.held),
      areaAll: a.areaAll + N(x.total) * N(x.size), areaSold: a.areaSold + N(x.sold) * N(x.size), areaBooked: a.areaBooked + N(x.booked) * N(x.size),
      areaLeft: a.areaLeft + (N(x.available) + N(x.reserved)) * N(x.size),
      sale: a.sale + N(x.sale_value), collected: a.collected + N(x.collected), listLeft: a.listLeft + N(x.list_left),
    }), { total: 0, sold: 0, booked: 0, reserved: 0, available: 0, held: 0, areaAll: 0, areaSold: 0, areaBooked: 0, areaLeft: 0, sale: 0, collected: 0, listLeft: 0 });
    const all = sum(rows);
    // by size: rows of the same category (and type) added together
    const bySize = Object.values(rows.reduce((acc, x) => { const k = `${x.cat_id}-${x.type}`; (acc[k] ||= []).push(x); return acc; }, {} as Record<string, Row[]>))
      .map((list) => ({ cat: list[0].cat, size: N(list[0].size), type: list[0].type, ...sum(list) }))
      .sort((a, b) => a.size - b.size || a.type.localeCompare(b.type));
    const pc = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10}%` : '—');
    const km = (marla: number) => kanalMarlaText(marla, ms);
    const qs = (k: string, v: string) => { const u = new URLSearchParams({ r: 'inventory', ...(blockF ? { block: String(blockF) } : {}), ...(typeF ? { type: typeF } : {}) }); if (v) u.set(k, v); else u.delete(k); return '/reports?' + u.toString(); };
    const Bar = ({ x }: { x: { total: number; sold: number; booked: number; reserved: number; available: number; held: number } }) => (
      <div className="flex h-2.5 w-20 shrink-0 rounded-full overflow-hidden bg-[#F2F4F7]" title={`Sold ${x.sold} · Awaiting ${x.booked} · Reserved ${x.reserved} · Available ${x.available} · On hold ${x.held}`}>
        {[['sold', 'bg-[#12B76A]'], ['booked', 'bg-[#F79009]'], ['reserved', 'bg-[#7A5AF8]'], ['available', 'bg-[#D0D5DD]'], ['held', 'bg-[#667085]']].map(([k, c]) => {
          const v = x[k as 'sold']; return v ? <span key={k} className={c} style={{ width: `${(v / (x.total || 1)) * 100}%` }} /> : null;
        })}
      </div>
    );
    const Card = ({ label, n, area, tone, sub }: { label: string; n: number; area?: number; tone?: string; sub?: string }) => (
      <div className="card-pad !p-4 flex flex-col gap-0.5">
        <div className="flex items-center gap-2 text-xs muted">{tone && <span className={`w-2.5 h-2.5 rounded-full ${tone}`} />}{label}</div>
        <b className="text-2xl">{n.toLocaleString('en-US')}</b>
        {area !== undefined && <span className="text-xs text-[#475467]">{km(area)}</span>}
        {sub && <span className="text-xs muted">{sub}</span>}
      </div>
    );
    body = (
      <>
        <div className="flex flex-wrap gap-2 no-print items-center">
          <Link href={qs('block', '')} className={`pill ${!blockF ? 'pill-on' : ''}`}>All blocks</Link>
          {blocks.map((b) => <Link key={b.id} href={qs('block', String(b.id))} className={`pill ${blockF === b.id ? 'pill-on' : ''}`}>{b.name}</Link>)}
          <span className="w-px h-6 bg-[#E4E7EC] mx-1" />
          <Link href={qs('type', '')} className={`pill ${!typeF ? 'pill-on' : ''}`}>All types</Link>
          <Link href={qs('type', 'RESIDENTIAL')} className={`pill ${typeF === 'RESIDENTIAL' ? 'pill-on' : ''}`}>Residential</Link>
          <Link href={qs('type', 'COMMERCIAL')} className={`pill ${typeF === 'COMMERCIAL' ? 'pill-on' : ''}`}>Commercial</Link>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          <Card label="Total plots" n={all.total} area={all.areaAll} />
          <Card label="Sold" n={all.sold} area={all.areaSold} tone="bg-[#12B76A]" sub={`${pc(all.sold, all.total)} of plots`} />
          <Card label="Awaiting approval" n={all.booked} area={all.areaBooked} tone="bg-[#F79009]" />
          <Card label="Reserved" n={all.reserved} tone="bg-[#7A5AF8]" />
          <Card label="Left (for sale)" n={all.available + all.reserved} area={all.areaLeft} tone="bg-[#D0D5DD]" sub={`${pc(all.available + all.reserved, all.total)} of plots · ${all.reserved} reserved`} />
          <Card label="On hold" n={all.held} tone="bg-[#667085]" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="card-pad !p-4"><div className="text-xs muted">Sale value (sold + awaiting)</div><b className="text-lg">{money(all.sale)}</b></div>
          <div className="card-pad !p-4"><div className="text-xs muted">Collected on these plots</div><b className="text-lg">{money(all.collected)}</b><div className="text-xs muted">{pc(all.collected, all.sale)} of sale value</div></div>
          <div className="card-pad !p-4"><div className="text-xs muted">Still to receive</div><b className="text-lg">{money(all.sale - all.collected)}</b></div>
          <div className="card-pad !p-4"><div className="text-xs muted">Plots left at list price</div><b className="text-lg">{money(all.listLeft)}</b><div className="text-xs muted">available, reserved and on hold</div></div>
        </div>

        <section className="card overflow-hidden">
          <div className="p-4 flex flex-wrap justify-between gap-2 items-center"><h2>By size</h2>
            <div className="flex gap-3 text-xs text-[#475467]">{[['Sold', 'bg-[#12B76A]'], ['Awaiting', 'bg-[#F79009]'], ['Reserved', 'bg-[#7A5AF8]'], ['Available', 'bg-[#D0D5DD]'], ['On hold', 'bg-[#667085]']].map(([l, c]) => <span key={l} className="flex items-center gap-1"><span className={`w-2.5 h-2.5 rounded-full ${c}`} />{l}</span>)}</div>
          </div>
          <div className="overflow-x-auto">
            <table className="tbl min-w-[1180px] text-[13px]" data-export>
              <thead><tr><th>Size</th><th>Type</th><th className="num">Total</th><th className="num">Sold</th><th className="num">Awaiting</th><th className="num">Reserved</th><th className="num">Available</th><th className="num">On hold</th><th>Sold %</th><th>Area left</th><th className="num">Sale value</th><th className="num">Collected</th><th className="num">Left at list price</th></tr></thead>
              <tbody>
                {bySize.map((x, i) => (
                  <tr key={i}>
                    <td className="whitespace-nowrap"><b>{x.cat}</b><div className="text-xs muted">{(x.size * ms.marlaSqft).toLocaleString('en-US')} sq ft{/marla|kanal/i.test(x.cat) ? '' : ` · ${x.size} Marla`}</div></td>
                    <td>{x.type === 'COMMERCIAL' ? 'Commercial' : 'Residential'}</td>
                    <td className="num font-semibold">{x.total}</td><td className="num">{x.sold}</td><td className="num">{x.booked}</td><td className="num">{x.reserved}</td><td className="num">{x.available}</td><td className="num">{x.held}</td>
                    <td><div className="flex items-center gap-2"><Bar x={x} /><span className="text-xs w-10">{pc(x.sold, x.total)}</span></div></td>
                    <td className="whitespace-nowrap">{km(x.areaLeft)}</td>
                    <td className="num whitespace-nowrap">{money(x.sale)}</td><td className="num whitespace-nowrap">{money(x.collected)}</td><td className="num whitespace-nowrap">{money(x.listLeft)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr className="font-bold border-t-2 border-[#101828]">
                <td className="px-3 py-3" colSpan={2}>Total</td><td className="num px-3">{all.total}</td><td className="num px-3">{all.sold}</td><td className="num px-3">{all.booked}</td><td className="num px-3">{all.reserved}</td><td className="num px-3">{all.available}</td><td className="num px-3">{all.held}</td>
                <td className="px-3"><div className="flex items-center gap-2"><Bar x={all} /><span className="text-xs">{pc(all.sold, all.total)}</span></div></td>
                <td className="px-3 whitespace-nowrap">{km(all.areaLeft)}</td><td className="num px-3">{money(all.sale)}</td><td className="num px-3">{money(all.collected)}</td><td className="num px-3">{money(all.listLeft)}</td>
              </tr></tfoot>
            </table>
          </div>
          {rows.length === 0 && <Empty>No plots for this filter.</Empty>}
        </section>

        <section className="card overflow-hidden">
          <div className="p-4"><h2>By block and size</h2></div>
          <div className="overflow-x-auto">
            <table className="tbl min-w-[900px]">
              <thead><tr><th>Phase / block</th><th>Size</th><th>Type</th><th className="num">Total</th><th className="num">Sold</th><th className="num">Awaiting</th><th className="num">Reserved</th><th className="num">Available</th><th className="num">On hold</th><th>Area left</th><th></th></tr></thead>
              <tbody>
                {rows.map((x, i) => (
                  <tr key={i}>
                    <td>{x.phase} · {x.block}</td><td>{x.cat}</td><td>{x.type === 'COMMERCIAL' ? 'Commercial' : 'Residential'}</td>
                    <td className="num font-semibold">{x.total}</td><td className="num">{N(x.sold)}</td><td className="num">{N(x.booked)}</td><td className="num">{N(x.reserved)}</td><td className="num">{N(x.available)}</td><td className="num">{N(x.held)}</td>
                    <td className="whitespace-nowrap">{km((N(x.available) + N(x.reserved)) * N(x.size))}</td>
                    <td><Link href={`/plots?block=${x.block_id}`} className="btn btn-sm no-print">Map</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </>
    );
  } else if (r === 'commission') {
    for (const ag of await q<{ id: number }>('SELECT id FROM agents WHERE gsl_code IS NOT NULL')) await syncAgentFromLedger(ag.id, user.username);
    const rows = await q<{ id: number; type: string; name: string; earned: number; reversed: number; paid: number; balance: number }>(
      `SELECT a.id, a.type, a.name,
              (SELECT COALESCE(SUM(amount),0) FROM commissions c WHERE c.agent_id = a.id AND c.earned_at BETWEEN ? AND ?) AS earned,
              (SELECT COALESCE(SUM(amount),0) FROM commissions c WHERE c.agent_id = a.id AND c.reversed = 1 AND c.reversed_at BETWEEN ? AND ?) AS reversed,
              (SELECT COALESCE(SUM(amount),0) FROM commission_payments p WHERE p.agent_id = a.id AND p.date BETWEEN ? AND ?) AS paid,
              ((SELECT COALESCE(SUM(amount),0) FROM commissions c WHERE c.agent_id = a.id AND c.reversed = 0) - (SELECT COALESCE(SUM(amount),0) FROM commission_payments p WHERE p.agent_id = a.id)) AS balance
         FROM agents a ORDER BY a.type, a.name`,
      [from, to, from, to, from, to],
    );
    const t = rows.reduce((a, x) => ({ e: a.e + Number(x.earned), r: a.r + Number(x.reversed), p: a.p + Number(x.paid), b: a.b + Number(x.balance) }), { e: 0, r: 0, p: 0, b: 0 });
    body = (
      <>
        <form className="flex gap-3 items-end no-print"><input type="hidden" name="r" value="commission" /><label className="label">From<input type="date" name="from" className="input" defaultValue={from} /></label><label className="label">To<input type="date" name="to" className="input" defaultValue={to} /></label><button className="btn">Show</button></form>
        <section className="card overflow-x-auto">
          <table className="tbl min-w-[760px]" data-export>
            <thead><tr><th>Agent</th><th>Type</th><th className="num">Earned (period)</th><th className="num">Reversed (period)</th><th className="num">Paid (period)</th><th className="num">Still to pay</th></tr></thead>
            <tbody>{rows.map((x) => <tr key={x.id}><td><Link href={`/agents/${x.id}`} className="link">{x.name}</Link></td><td>{x.type === 'COMPANY' ? 'Marketing company' : 'Sales executive'}</td><td className="num">{money(x.earned)}</td><td className="num">{money(x.reversed)}</td><td className="num">{money(x.paid)}</td><td className="num font-semibold">{money(x.balance)}</td></tr>)}</tbody>
            <tfoot><tr className="font-bold border-t-2 border-[#101828]"><td colSpan={2} className="px-3 py-3">Total</td><td className="num px-3">{money(t.e)}</td><td className="num px-3">{money(t.r)}</td><td className="num px-3">{money(t.p)}</td><td className="num px-3">{money(t.b)}</td></tr></tfoot>
          </table>
          {rows.length === 0 && <Empty>No agents yet.</Empty>}
        </section>
      </>
    );
  } else if (r === 'refunds') {
    const rows = await q<{ id: number; reg_no: string; name: string; plot_no: string; block: string; cancelled_at: string; cancel_paid: number; cancel_deduction: number; refund_due: number; refunded: number; cancel_reason: string }>(
      `SELECT b.id, b.reg_no, cu.name, p.plot_no, bl.name AS block, b.cancelled_at, b.cancel_paid, b.cancel_deduction, b.refund_due, b.cancel_reason,
              (SELECT COALESCE(SUM(amount),0) FROM refunds rf WHERE rf.booking_id = b.id) AS refunded
         FROM bookings b JOIN customers cu ON cu.id = b.customer_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id
        WHERE b.project_id = ? AND b.status = 'CANCELLED' AND b.cancelled_at IS NOT NULL ORDER BY b.cancelled_at DESC`, [pid]);
    const t = rows.reduce((a, x) => ({ p: a.p + Number(x.cancel_paid), d: a.d + Number(x.cancel_deduction), r: a.r + Number(x.refund_due), f: a.f + Number(x.refunded) }), { p: 0, d: 0, r: 0, f: 0 });
    body = (
      <section className="card overflow-x-auto">
        <table className="tbl min-w-[900px]" data-export>
          <thead><tr><th>Reg #</th><th>Customer</th><th>Plot</th><th>Cancelled</th><th className="num">Paid</th><th className="num">Deduction</th><th className="num">Refund due</th><th className="num">Refunded</th><th className="num">Left</th></tr></thead>
          <tbody>{rows.map((x) => <tr key={x.id}><td><Link href={`/bookings/${x.id}`} className="link">{x.reg_no}</Link></td><td>{x.name}<div className="text-xs muted">{x.cancel_reason}</div></td><td>{x.plot_no} · {x.block}</td><td>{fdate(x.cancelled_at)}</td><td className="num">{money(x.cancel_paid)}</td><td className="num">{money(x.cancel_deduction)}</td><td className="num">{money(x.refund_due)}</td><td className="num">{money(x.refunded)}</td><td className="num font-semibold">{money(Number(x.refund_due) - Number(x.refunded))}</td></tr>)}</tbody>
          <tfoot><tr className="font-bold border-t-2 border-[#101828]"><td colSpan={4} className="px-3 py-3">Total</td><td className="num px-3">{money(t.p)}</td><td className="num px-3">{money(t.d)}</td><td className="num px-3">{money(t.r)}</td><td className="num px-3">{money(t.f)}</td><td className="num px-3">{money(t.r - t.f)}</td></tr></tfoot>
        </table>
        {rows.length === 0 && <Empty>No cancelled files.</Empty>}
      </section>
    );
  } else if (r === 'transfers') {
    const rows = await q<{ id: number; booking_id: number; reg_no: string; date: string; from_name: string; to_name: string; plot_no: string; block: string; balance_moved: number; fee: number; fee_paid_by: string }>(
      `SELECT t.id, t.booking_id, b.reg_no, t.date, f.name AS from_name, n.name AS to_name, p.plot_no, bl.name AS block, t.balance_moved, t.fee, t.fee_paid_by
         FROM booking_transfers t JOIN bookings b ON b.id = t.booking_id JOIN customers f ON f.id = t.from_customer_id JOIN customers n ON n.id = t.to_customer_id
         JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id WHERE b.project_id = ? AND t.date BETWEEN ? AND ? ORDER BY t.date DESC`, [pid, from, to]);
    body = (
      <>
        <form className="flex gap-3 items-end no-print"><input type="hidden" name="r" value="transfers" /><label className="label">From<input type="date" name="from" className="input" defaultValue={from} /></label><label className="label">To<input type="date" name="to" className="input" defaultValue={to} /></label><button className="btn">Show</button></form>
        <section className="card overflow-x-auto">
          <table className="tbl min-w-[860px]" data-export>
            <thead><tr><th>Date</th><th>Reg #</th><th>Plot</th><th>From</th><th>To</th><th className="num">Balance moved</th><th className="num">Fee</th><th></th></tr></thead>
            <tbody>{rows.map((x) => <tr key={x.id}><td>{fdate(x.date)}</td><td><Link href={`/bookings/${x.booking_id}`} className="link">{x.reg_no}</Link></td><td>{x.plot_no} · {x.block}</td><td>{x.from_name}</td><td>{x.to_name}</td><td className="num">{money(x.balance_moved)}</td><td className="num">{money(x.fee)} <span className="text-xs muted">({x.fee_paid_by.toLowerCase()})</span></td><td><Link href={`/print/transfer/${x.id}`} target="_blank" className="link">Letter</Link></td></tr>)}</tbody>
            <tfoot><tr className="font-bold border-t-2 border-[#101828]"><td colSpan={6} className="px-3 py-3">Transfer fees ({rows.length})</td><td className="num px-3">{money(rows.reduce((a, x) => a + Number(x.fee), 0))}</td><td></td></tr></tfoot>
          </table>
          {rows.length === 0 && <Empty>No transfers in this period.</Empty>}
        </section>
      </>
    );
  } else if (r === 'possession') {
    const rows = await q<{ id: number; reg_no: string; name: string; plot_no: string; block: string; possession_stage: string; possession_letter_date: string | null; possession_handover_date: string | null; due: number; paid: number }>(
      `SELECT b.id, b.reg_no, cu.name, p.plot_no, bl.name AS block, b.possession_stage, b.possession_letter_date, b.possession_handover_date,
              (SELECT COALESCE(SUM(amount),0) FROM installments i WHERE i.booking_id = b.id) AS due, (SELECT COALESCE(SUM(paid_amount),0) FROM installments i WHERE i.booking_id = b.id) AS paid
         FROM bookings b JOIN customers cu ON cu.id = b.customer_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id
        WHERE b.project_id = ? AND b.status = 'APPROVED' ORDER BY b.possession_stage DESC, b.reg_no`, [pid]);
    const st = (x: (typeof rows)[number]) => x.possession_stage === 'HANDED_OVER' ? ['Handed over', 'b-green'] : x.possession_stage === 'LETTER_ISSUED' ? ['Letter issued', 'b-blue'] : Number(x.due) - Number(x.paid) <= 0.009 ? ['Eligible', 'b-amber'] : ['Not eligible', 'b-gray'];
    body = (
      <section className="card overflow-x-auto">
        <table className="tbl min-w-[860px]" data-export>
          <thead><tr><th>Reg #</th><th>Owner</th><th>Plot</th><th className="num">Still due</th><th>Status</th><th>Letter</th><th>Handed over</th></tr></thead>
          <tbody>{rows.map((x) => { const [l, c] = st(x); return <tr key={x.id}><td><Link href={`/bookings/${x.id}`} className="link">{x.reg_no}</Link></td><td>{x.name}</td><td>{x.plot_no} · {x.block}</td><td className="num">{money(Math.max(0, Number(x.due) - Number(x.paid)))}</td><td><span className={`badge ${c}`}>{l}</span></td><td>{x.possession_letter_date ? fdate(x.possession_letter_date) : ''}</td><td>{x.possession_handover_date ? fdate(x.possession_handover_date) : ''}</td></tr>; })}</tbody>
        </table>
        {rows.length === 0 && <Empty>No approved files.</Empty>}
      </section>
    );
  } else {
    const rows = await q<{ id: number; reg_no: string; created_at: string; name: string; plot_no: string; block: string; cat: string; total_price: number; discount: number; status: string; created_by_name: string }>(
      `SELECT b.id, b.reg_no, b.created_at, cu.name, p.plot_no, bl.name AS block, pc.name AS cat, b.total_price, b.discount, b.status, b.created_by_name
         FROM bookings b JOIN customers cu ON cu.id = b.customer_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id JOIN plot_categories pc ON pc.id = p.category_id
        WHERE b.project_id = ? AND b.status = 'APPROVED' AND DATE(b.approved_at) BETWEEN ? AND ? ORDER BY b.approved_at`,
      [pid, from, to],
    );
    const tot = rows.reduce((t, x) => t + Number(x.total_price), 0);
    body = (
      <>
        <form className="flex gap-3 items-end no-print"><input type="hidden" name="r" value="sales" /><label className="label">From<input type="date" name="from" className="input" defaultValue={from} /></label><label className="label">To<input type="date" name="to" className="input" defaultValue={to} /></label><button className="btn">Show</button></form>
        <section className="card overflow-x-auto">
          <table className="tbl min-w-[800px]" data-export>
            <thead><tr><th>Reg #</th><th>Customer</th><th>Plot</th><th>Size</th><th className="num">Discount</th><th className="num">Total price</th><th>Sales officer</th></tr></thead>
            <tbody>{rows.map((x) => <tr key={x.id}><td><Link href={`/bookings/${x.id}`} className="link">{x.reg_no}</Link></td><td>{x.name}</td><td>{x.plot_no} · {x.block}</td><td>{x.cat}</td><td className="num">{money(x.discount)}</td><td className="num">{money(x.total_price)}</td><td>{x.created_by_name}</td></tr>)}</tbody>
            <tfoot><tr className="font-bold border-t-2 border-[#101828]"><td colSpan={5} className="px-3 py-3">Total ({rows.length} plots)</td><td className="num px-3">{money(tot)}</td><td></td></tr></tfoot>
          </table>
          {rows.length === 0 && <Empty>No approved sales in this period.</Empty>}
        </section>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Society reports" sub={project?.name}><ExportButtons filename={`${r}_${todayIso()}`} /></PageHeader>
      <div className="flex flex-wrap gap-2 no-print">{R.map(([k, l]) => <Link key={k} href={`/reports?r=${k}`} className={`pill ${r === k ? 'pill-on' : ''}`}>{l}</Link>)}</div>
      <h2 className="hidden print:block text-xl">{R.find(([k]) => k === r)?.[1]}</h2>
      {body}
      <p className="text-sm muted no-print">Collections by date are on the <Link href="/collections" className="link">Collections</Link> page. Ledgers, trial balance and P&amp;L are in <Link href="/accounts/reports" className="link">Finance Reports</Link>.</p>
    </>
  );
}
