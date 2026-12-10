import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, requireUser } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { bankAccounts } from '@/lib/accounts';
import { agentTotals } from '@/lib/files';
import { syncAgentFromLedger } from '@/lib/filesync';
import { accountOptions, cashCode } from '@/lib/suggest-server';
import MoneyOutForm from '@/components/MoneyOutForm';
import GslSearch from '@/components/GslSearch';
import { PAYMENT_MODES, fdate, money, todayIso } from '@/lib/format';
import { Msg, PageHeader, Stat } from '@/components/ui';
import { payCommissionAction, updateAgentAction } from '../actions';

export default async function Agent({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; ok?: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  const sp = await searchParams;
  const a = await one<{ id: number; type: string; name: string; phone: string | null; cnic: string | null; default_pct: number; active: number; gsl_code: number | null }>('SELECT * FROM agents WHERE id = ?', [id]);
  if (!a) notFound();
  await syncAgentFromLedger(id, user.username); // commission paid by vouchers made directly in Accounts
  const [comms, pays, pending, banks, totalsA, accounts, cash] = await Promise.all([
    q<{ id: number; booking_id: number; reg_no: string; cust: string; pct: number; base: number; amount: number; earned_at: string; reversed: number; voucher_id: number | null }>(
      'SELECT c.*, b.reg_no, cu.name AS cust FROM commissions c JOIN bookings b ON b.id = c.booking_id JOIN customers cu ON cu.id = b.customer_id WHERE c.agent_id = ? ORDER BY c.id DESC', [id]),
    q<{ id: number; date: string; amount: number; mode: string; instrument_no: string | null; voucher_id: number | null; RefNo: string | null; paid_by_name: string }>(
      'SELECT p.*, m.RefNo FROM commission_payments p LEFT JOIN fin_vch_mas m ON m.mas_vch_id = p.voucher_id WHERE p.agent_id = ? ORDER BY p.id DESC', [id]),
    q<{ id: number; reg_no: string; cust: string; status: string; pct: number }>(
      `SELECT b.id, b.reg_no, cu.name AS cust, b.status, IF(b.company_id = ?, b.company_pct, b.executive_pct) AS pct FROM bookings b JOIN customers cu ON cu.id = b.customer_id
        WHERE (b.company_id = ? OR b.executive_id = ?) AND b.commission_posted = 0 AND b.status IN ('PENDING','APPROVED') ORDER BY b.id DESC`, [id, id, id]),
    bankAccounts(),
    agentTotals(id),
    accountOptions(),
    cashCode(),
  ]);
  const payable = totalsA.payable;
  const vu = can(user, 'acc.vouchers');
  const back = encodeURIComponent(`/agents/${id}`);
  const manage = can(user, 'agents.manage');
  const canPay = can(user, 'commission.pay');
  if (!manage && !can(user, 'agents.view')) return <div className="card-pad">No access.</div>;
  return (
    <>
      <PageHeader title={a.name} sub={`${a.type === 'COMPANY' ? 'Marketing company' : 'Sales executive'} · ${a.gsl_code ? 'account ' + a.gsl_code : 'no account linked'}`} back={{ href: '/agents', label: 'Agents' }}>
        {a.gsl_code && <Link href={`/accounts/reports/view?r=ledger&gsl=${a.gsl_code}&from=2000-01-01`} className="btn btn-sm">Ledger</Link>}
      </PageHeader>
      <Msg sp={sp} />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label="Earned" value={money(comms.filter((c) => !c.reversed).reduce((t, c) => t + Number(c.amount), 0))} sub={`${comms.length} files`} />
        <Stat label="Paid" value={money(pays.reduce((t, p) => t + Number(p.amount), 0))} sub={`${pays.length} payments`} />
        <Stat label="Still to pay" value={money(payable)} tone={payable < 0 ? 'red' : undefined} sub={payable < 0 ? 'agent owes back (cancelled files)' : payable > 0 ? 'owed to the agent · use Pay commission' : 'nothing owed'} />
        <Stat label="Waiting for down payment" value={pending.length} sub="files not yet earned" />
      </div>
      <div className="flex flex-wrap gap-5 items-start">
        <div className="basis-[520px] grow-[2] min-w-0 flex flex-col gap-5">
          <section className="card overflow-hidden">
            <div className="p-4"><h2>Commission earned</h2><p className="text-xs muted mt-1">Two steps: the commission is <b>recorded as owed</b> (its entry: Dr Commission expense / Cr agent), then it is <b>paid</b> (Pay commission, or a CPV in Accounts: Dr agent / Cr cash).</p></div>
            <div className="overflow-x-auto">
              <table className="tbl min-w-[640px]">
                <thead><tr><th>Date</th><th>File</th><th className="num">Net price</th><th className="num">%</th><th className="num">Amount</th><th></th></tr></thead>
                <tbody>
                  {comms.map((c) => (
                    <tr key={c.id}><td>{fdate(c.earned_at)}</td><td><Link href={`/bookings/${c.booking_id}`} className="link">{c.reg_no}</Link><div className="text-xs muted">{c.cust}</div></td>
                      <td className="num">{money(c.base)}</td><td className="num">{Number(c.pct)}%</td><td className="num">{money(c.amount)}</td><td>{c.reversed ? <span className="badge b-red">Reversed (cancelled)</span> : c.voucher_id ? <span className="badge b-green" title="Recorded in the books as owed to the agent. Paying it is a separate step.">Recorded as owed</span> : vu ? <Link href={`/entries?kind=commission&id=${c.booking_id}&back=${back}`} className="link">Post entry</Link> : <span className="badge b-amber">Not posted</span>}</td></tr>
                  ))}
                  {pending.map((b) => (
                    <tr key={'p' + b.id} className="text-[#475467]"><td>—</td><td><Link href={`/bookings/${b.id}`} className="link">{b.reg_no}</Link><div className="text-xs">{b.cust}</div></td><td></td><td className="num">{Number(b.pct)}%</td><td></td><td><span className="badge b-gray">Waiting for down payment</span></td></tr>
                  ))}
                  {comms.length + pending.length === 0 && <tr><td colSpan={6} className="text-center muted py-6">No files yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
          <section className="card overflow-hidden">
            <div className="p-4"><h2>Payments</h2></div>
            <div className="overflow-x-auto">
              <table className="tbl min-w-[560px]">
                <thead><tr><th>Date</th><th>Mode</th><th className="num">Amount</th><th>Voucher</th><th>By</th></tr></thead>
                <tbody>
                  {pays.map((p) => <tr key={p.id}><td>{fdate(p.date)}</td><td>{PAYMENT_MODES[p.mode]}{p.instrument_no ? ' ' + p.instrument_no : ''}{(p as { from_voucher?: number }).from_voucher ? <div><span className="badge b-blue">From Accounts</span></div> : null}</td><td className="num">{money(p.amount)}</td><td>{p.voucher_id ? <Link href={`/print/voucher/${p.voucher_id}`} target="_blank" className="link">{p.RefNo}</Link> : vu ? <Link href={`/entries?kind=commission_payment&id=${p.id}&back=${back}`} className="link">Post entry</Link> : <span className="badge b-amber">Not posted</span>}</td><td>{p.paid_by_name}</td></tr>)}
                  {pays.length === 0 && <tr><td colSpan={5} className="text-center muted py-6">No payments yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        </div>
        {(manage || canPay) && (
          <div className="basis-[320px] grow min-w-0 flex flex-col gap-5">
            {canPay && <section className="card-pad border-2 !border-brand flex flex-col gap-3">
              <h2>Pay commission</h2>
              <MoneyOutForm key={`${pays.length}-${a.gsl_code}`} action={payCommissionAction} hidden={{ agent_id: id }} defaultAmount={payable} toCode={a.gsl_code} cashCode={cash}
                banks={banks.map((b) => ({ code: b.GSL_code, name: b.GSL_name }))} accounts={accounts} canEdit={vu} label={`Commission paid · ${a.name}`} submit="Pay commission" disabled={payable <= 0} />
            </section>}
            {manage && <form action={updateAgentAction} className="card-pad flex flex-col gap-3">
              <h2>Details</h2>
              <input type="hidden" name="id" value={id} />
              <label className="label">Name<input name="name" className="input" defaultValue={a.name} /></label>
              <div className="grid grid-cols-2 gap-3">
                <label className="label">Phone<input name="phone" className="input" defaultValue={a.phone || ''} /></label>
                <label className="label">CNIC / NTN<input name="cnic" className="input" defaultValue={a.cnic || ''} /></label>
                <label className="label">Default %<input name="pct" className="input" defaultValue={Number(a.default_pct)} /></label>
                <label className="label">Status<select name="active" className="input" defaultValue={a.active ? '1' : '0'}><option value="1">Active</option><option value="0">Inactive</option></select></label>
              </div>
              <div className="label">Account (GSL)<GslSearch options={accounts} name="gsl_code" initial={a.gsl_code} /></div>
              <button className="btn self-start">Save</button>
            </form>}
          </div>
        )}
      </div>
    </>
  );
}
