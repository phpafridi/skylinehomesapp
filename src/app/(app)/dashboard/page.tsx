import Link from 'next/link';
import { can, requireUser } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { currentProject } from '@/lib/project';
import { RANGE } from '@/lib/accounts';
import { fdate, money, todayIso } from '@/lib/format';
import { Badge, Msg, PageHeader, Stat } from '@/components/ui';

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const project = await currentProject();
  if (!project) {
    return <div className="card-pad max-w-lg">No project has been set up yet. {can(user, 'users.manage') ? <Link href="/setup" className="link">Set it up now</Link> : 'Ask the Super Admin to set it up.'}</div>;
  }
  const t = todayIso();
  const week = new Date(t + 'T00:00:00Z');
  week.setUTCDate(week.getUTCDate() + 7);
  const weekIso = week.toISOString().slice(0, 10);
  const [plots, month, overdue, pendingB, fwd, cash, bank, due, cats, activity] = await Promise.all([
    q<{ status: string; c: number }>('SELECT status, COUNT(*) AS c FROM plots WHERE project_id = ? GROUP BY status', [project.id]),
    one<{ s: number; c: number }>('SELECT COALESCE(SUM(pm.amount),0) AS s, SUM(pm.amount > 0 AND pm.reverses_id IS NULL AND NOT EXISTS (SELECT 1 FROM payments rv WHERE rv.reverses_id = pm.id)) AS c FROM payments pm JOIN bookings b ON b.id = pm.booking_id WHERE b.project_id = ? AND pm.date >= ?', [project.id, t.slice(0, 8) + '01']),
    one<{ c: number; s: number }>("SELECT COUNT(*) AS c, COALESCE(SUM(i.amount - i.paid_amount),0) AS s FROM installments i JOIN bookings b ON b.id = i.booking_id WHERE b.project_id = ? AND b.status = 'APPROVED' AND i.due_date < ? AND i.amount - i.paid_amount > 0.009", [project.id, t]),
    one<{ c: number }>("SELECT COUNT(*) AS c FROM bookings WHERE project_id = ? AND status = 'PENDING'", [project.id]),
    one<{ c: number }>("SELECT COUNT(*) AS c FROM fin_vch_mas WHERE A_T = 'Forward'"),
    one<{ b: number }>("SELECT COALESCE(SUM(c.Debit - c.Credit),0) AS b FROM fin_vch_chld c JOIN fin_vch_mas m ON m.mas_vch_id = c.mas_vch_id WHERE m.A_T = 'Yes' AND c.GSL_code BETWEEN ? AND ?", [...RANGE.cash]),
    one<{ b: number }>("SELECT COALESCE(SUM(c.Debit - c.Credit),0) AS b FROM fin_vch_chld c JOIN fin_vch_mas m ON m.mas_vch_id = c.mas_vch_id WHERE m.A_T = 'Yes' AND c.GSL_code BETWEEN ? AND ?", [...RANGE.bank]),
    q<{ id: number; booking_id: number; description: string; due_date: string; amount: number; paid_amount: number; name: string; reg_no: string; plot_no: string; block: string }>(
      `SELECT i.*, cu.name, b.reg_no, p.plot_no, bl.name AS block FROM installments i JOIN bookings b ON b.id = i.booking_id JOIN customers cu ON cu.id = b.customer_id
         JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id
        WHERE b.project_id = ? AND b.status = 'APPROVED' AND i.amount - i.paid_amount > 0.009 AND i.due_date <= ? ORDER BY i.due_date LIMIT 12`,
      [project.id, weekIso],
    ),
    q<{ name: string; total: number; sold: number }>(
      "SELECT pc.name, COUNT(p.id) AS total, SUM(p.status IN ('SOLD','BOOKED')) AS sold FROM plot_categories pc LEFT JOIN plots p ON p.category_id = pc.id WHERE pc.project_id = ? GROUP BY pc.id ORDER BY pc.size_marla",
      [project.id],
    ),
    q<{ user_name: string; action: string; message: string; created_at: string }>('SELECT * FROM activity_log ORDER BY id DESC LIMIT 6'),
  ]);
  const pc = (s: string) => Number(plots.find((p) => p.status === s)?.c || 0);
  const totalPlots = plots.reduce((a, p) => a + Number(p.c), 0);
  const approvals = (can(user, 'bookings.approve') ? Number(pendingB?.c) : 0) + (can(user, 'acc.authenticate') ? Number(fwd?.c) : 0);

  return (
    <>
      <PageHeader title="Dashboard" sub={`${project.name} · ${Number(project.total_area_kanal)} Kanal · ${totalPlots} plots`}>
        {can(user, 'payments.receive') && <Link href="/collections" className="btn">Receive payment</Link>}
        {can(user, 'bookings.create') && <Link href="/bookings/new" className="btn btn-primary">+ New booking</Link>}
      </PageHeader>
      <Msg sp={sp} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="Available plots" value={pc('AVAILABLE')} sub={`of ${totalPlots} total`} />
        <Stat label="Booked / sold" value={pc('BOOKED') + pc('SOLD')} sub={`${pc('BOOKED')} awaiting approval`} />
        <Stat label="Collected this month" value={money(month?.s)} sub={`${month?.c ?? 0} receipts`} />
        <Stat label="Overdue installments" value={Number(overdue?.c || 0)} sub={`${money(overdue?.s)} pending`} tone={Number(overdue?.c) ? 'red' : undefined} />
      </div>
      <div className="grid md:grid-cols-3 gap-4">
        {approvals > 0 ? (
          <Link href={can(user, 'bookings.approve') && Number(pendingB?.c) ? '/bookings?s=PENDING' : '/accounts/authenticate'} className="rounded-2xl border border-gold bg-[#FFFBEB] p-4 flex justify-between items-center">
            <span><b>Waiting for your approval</b><div className="text-[13px] muted">{can(user, 'bookings.approve') ? `${pendingB?.c} bookings` : ''}{can(user, 'bookings.approve') && can(user, 'acc.authenticate') ? ' · ' : ''}{can(user, 'acc.authenticate') ? `${fwd?.c} vouchers` : ''}</div></span>
            <span className="font-bold text-[#93370D]">Review →</span>
          </Link>
        ) : <div className="card-pad !p-4 text-sm muted flex items-center">Nothing waiting for approval.</div>}
        <div className="card-pad !p-4 flex justify-between items-center"><span><span className="text-[13px] muted">Cash in hand</span><div className="text-lg font-bold">{money(cash?.b)}</div></span><span className="text-xs muted">from Accounts</span></div>
        <div className="card-pad !p-4 flex justify-between items-center"><span><span className="text-[13px] muted">Bank balance</span><div className="text-lg font-bold">{money(bank?.b)}</div></span><span className="text-xs muted">all banks</span></div>
      </div>
      <div className="flex flex-wrap gap-5 items-start">
        <section className="card basis-[480px] grow-[2] min-w-0 overflow-hidden">
          <div className="p-4 flex justify-between"><h2>Installments due &amp; overdue</h2><Link href="/reports?r=overdue" className="link text-sm">View all</Link></div>
          <div className="overflow-x-auto">
            <table className="tbl min-w-[560px]">
              <thead><tr><th>Customer</th><th>Plot</th><th>Due</th><th className="num">Amount</th><th>Status</th></tr></thead>
              <tbody>
                {due.map((d) => (
                  <tr key={d.id}>
                    <td><Link href={`/bookings/${d.booking_id}`} className="font-semibold hover:underline">{d.name}</Link><div className="text-xs muted">{d.reg_no} · {d.description}</div></td>
                    <td>{d.plot_no} · {d.block}</td><td>{fdate(d.due_date)}</td><td className="num">{money(Number(d.amount) - Number(d.paid_amount))}</td>
                    <td><Badge s={d.due_date < t ? 'Overdue' : 'Due'} label={d.due_date < t ? 'Overdue' : 'Due'} /></td>
                  </tr>
                ))}
                {due.length === 0 && <tr><td colSpan={5} className="text-center muted py-6">Nothing due this week.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
        <section className="card-pad basis-[300px] grow min-w-0 flex flex-col gap-4">
          <h2>Plots by category</h2>
          {cats.map((c) => (
            <div key={c.name} className="flex flex-col gap-1.5">
              <div className="flex justify-between text-sm"><b>{c.name}</b><span className="muted">{Number(c.sold || 0)} sold / {c.total}</span></div>
              <div className="h-2 rounded-full bg-[#E4E7EC]"><div className="h-2 rounded-full bg-brand" style={{ width: `${Number(c.total) ? (Number(c.sold || 0) / Number(c.total)) * 100 : 0}%` }} /></div>
            </div>
          ))}
        </section>
      </div>
      <section className="card-pad flex flex-col gap-2">
        <h2 className="mb-1">Recent activity</h2>
        {activity.map((a, i) => (
          <div key={i} className="flex flex-wrap justify-between gap-2 text-sm"><span><b>{a.action}</b> · {a.message}</span><span className="muted">{a.created_at.slice(0, 16)} · {a.user_name}</span></div>
        ))}
        {activity.length === 0 && <span className="text-sm muted">No activity yet.</span>}
      </section>
    </>
  );
}
