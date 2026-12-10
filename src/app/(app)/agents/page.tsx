import Link from 'next/link';
import { can, requireUser } from '@/lib/auth';
import { q } from '@/lib/db';
import { money } from '@/lib/format';
import { Empty, Msg, PageHeader } from '@/components/ui';
import { addAgentAction } from './actions';
import GslSearch from '@/components/GslSearch';
import { accountOptions } from '@/lib/suggest-server';

export default async function Agents({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string }> }) {
  const user = await requireUser();
  if (!can(user, 'agents.manage') && !can(user, 'agents.view')) return <div className="card-pad">No access.</div>;
  const sp = await searchParams;
  const accounts = await accountOptions();
  const raw = await q<{ id: number; type: string; name: string; phone: string | null; default_pct: number; active: number; gsl_code: number | null; earned: number; reversed: number; paid: number; files: number }>(
    `SELECT a.*,
            (SELECT COALESCE(SUM(amount),0) FROM commissions c WHERE c.agent_id = a.id) AS earned,
            (SELECT COALESCE(SUM(amount),0) FROM commissions c WHERE c.agent_id = a.id AND c.reversed = 1) AS reversed,
            (SELECT COALESCE(SUM(amount),0) FROM commission_payments p WHERE p.agent_id = a.id) AS paid,

            (SELECT COUNT(*) FROM bookings b WHERE b.company_id = a.id OR b.executive_id = a.id) AS files
       FROM agents a ORDER BY a.active DESC, a.type, a.name`,
  );
  const rows = raw.map((r) => ({ ...r, balance: Number(r.earned) - Number(r.reversed) - Number(r.paid) }));
  const tot = rows.reduce((t, r) => t + Number(r.balance), 0);
  return (
    <>
      <PageHeader title="Agents & commission" sub={`Marketing companies and sales executives. Total commission payable: ${money(tot)}`} />
      <Msg sp={sp} />
      {can(user, 'agents.manage') && (
        <details className="card-pad" open={rows.length === 0}>
          <summary className="font-semibold cursor-pointer">+ Add agent</summary>
          <form action={addAgentAction} className="flex flex-wrap gap-3 items-end mt-3">
            <label className="label basis-40 grow">Type<select name="type" className="input"><option value="COMPANY">Marketing company</option><option value="EXECUTIVE">Sales executive</option></select></label>
            <label className="label basis-56 grow">Name<input name="name" className="input" required /></label>
            <label className="label basis-36 grow">Phone<input name="phone" className="input" /></label>
            <label className="label basis-40 grow">CNIC / NTN<input name="cnic" className="input" /></label>
            <label className="label basis-24">Default %<input name="pct" className="input" inputMode="decimal" defaultValue="0" /></label>
            <div className="label basis-72 grow">Account (GSL) <span className="font-normal muted">optional – create it in Charts of Accounts</span><GslSearch options={accounts} name="gsl_code" /></div>
            <button className="btn btn-primary">Add</button>
          </form>
        </details>
      )}
      <section className="card">
        <div className="overflow-x-auto">
          <table className="tbl min-w-[900px]">
            <thead><tr><th>Name</th><th>Type</th><th className="num">Default %</th><th className="num">Files</th><th className="num">Earned</th><th className="num">Reversed</th><th className="num">Paid</th><th className="num">Payable</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.active ? '' : 'opacity-50'}>
                  <td><Link href={`/agents/${r.id}`} className="link">{r.name}</Link><div className="text-xs muted">{r.gsl_code ? `A/c ${r.gsl_code}` : 'No account linked'}{r.phone ? ' · ' + r.phone : ''}</div></td>
                  <td>{r.type === 'COMPANY' ? 'Marketing company' : 'Sales executive'}</td>
                  <td className="num">{Number(r.default_pct)}%</td><td className="num">{r.files}</td>
                  <td className="num">{money(r.earned)}</td><td className="num">{Number(r.reversed) ? money(r.reversed) : '—'}</td><td className="num">{money(r.paid)}</td>
                  <td className={`num font-semibold ${Number(r.balance) < 0 ? 'text-[#B42318]' : ''}`}>{money(r.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <Empty>No agents yet.</Empty>}
      </section>
      <p className="text-xs muted">Payable = commission earned − reversed (cancelled files) − paid, from the records. A negative figure means the agent was paid for a file that was later cancelled.</p>
    </>
  );
}
