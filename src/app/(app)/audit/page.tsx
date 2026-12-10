import { requireUser } from '@/lib/auth';
import { q } from '@/lib/db';
import { todayIso } from '@/lib/format';
import { Empty, PageHeader } from '@/components/ui';
import ExportButtons from '@/components/ExportButtons';

type SP = { user?: string; action?: string; result?: string; from?: string; to?: string; text?: string };

export default async function AuditLog({ searchParams }: { searchParams: Promise<SP> }) {
  await requireUser('audit.view');
  const sp = await searchParams;
  const to = sp.to || todayIso();
  const from = sp.from || to;
  const where = ['DATE(a.created_at) BETWEEN ? AND ?'];
  const params: (string | number)[] = [from, to];
  if (sp.user) { where.push('a.user_id = ?'); params.push(Number(sp.user)); }
  if (sp.action) { where.push('a.action = ?'); params.push(sp.action); }
  if (sp.result) { where.push('a.result = ?'); params.push(sp.result); }
  if (sp.text) { where.push('(a.details LIKE ? OR a.message LIKE ? OR a.username LIKE ?)'); params.push(`%${sp.text}%`, `%${sp.text}%`, `%${sp.text}%`); }
  const [rows, users, actions, logins] = await Promise.all([
    q<{ id: number; created_at: string; user_name: string | null; username: string | null; action: string; result: string; message: string | null; details: string | null; ip: string | null; path: string | null }>(
      `SELECT a.* FROM audit_log a WHERE ${where.join(' AND ')} ORDER BY a.id DESC LIMIT 2000`, params),
    q<{ id: number; name: string; username: string }>('SELECT id, name, username FROM users ORDER BY name'),
    q<{ action: string }>('SELECT DISTINCT action FROM audit_log ORDER BY action'),
    q<{ username: string; ok: number; failed: number; last_ok: string | null }>(
      `SELECT username, SUM(result = 'OK') AS ok, SUM(result = 'FAILED') AS failed, MAX(IF(result = 'OK', created_at, NULL)) AS last_ok
         FROM audit_log WHERE action = 'Login' AND DATE(created_at) BETWEEN ? AND ? GROUP BY username ORDER BY last_ok DESC`, [from, to]),
  ]);
  const badge = (r: string) => (r === 'OK' ? 'b-green' : r === 'DENIED' ? 'b-amber' : 'b-red');
  return (
    <>
      <PageHeader title="Audit log" sub="Every login and every action: who, when, from where, what was entered and the result.">
        <ExportButtons filename={`audit_${from}_${to}`} />
      </PageHeader>
      <form className="card-pad flex flex-wrap gap-3 items-end no-print">
        <label className="label">From<input type="date" name="from" className="input" defaultValue={from} /></label>
        <label className="label">To<input type="date" name="to" className="input" defaultValue={to} /></label>
        <label className="label basis-44 grow">User<select name="user" className="input" defaultValue={sp.user || ''}><option value="">Everyone</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.username})</option>)}</select></label>
        <label className="label basis-48 grow">Action<select name="action" className="input" defaultValue={sp.action || ''}><option value="">All actions</option>{actions.map((a) => <option key={a.action}>{a.action}</option>)}</select></label>
        <label className="label basis-32">Result<select name="result" className="input" defaultValue={sp.result || ''}><option value="">All</option><option>OK</option><option>FAILED</option><option>DENIED</option><option>ERROR</option></select></label>
        <label className="label basis-48 grow">Contains<input name="text" className="input" defaultValue={sp.text} placeholder="name, CNIC, voucher #…" /></label>
        <button className="btn btn-primary">Show</button>
      </form>
      {logins.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {logins.map((l) => <span key={l.username} className={`badge text-[13px] ${Number(l.failed) ? 'b-amber' : 'b-gray'}`}>{l.username}: {Number(l.ok)} logins{Number(l.failed) ? `, ${l.failed} failed` : ''}</span>)}
        </div>
      )}
      <section className="card">
        <div className="overflow-x-auto">
          <table className="tbl min-w-[1100px]" data-export>
            <thead><tr><th>When</th><th>User</th><th>Action</th><th>Result</th><th>Message</th><th>Details entered</th><th>IP</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap">{r.created_at}</td>
                  <td className="whitespace-nowrap">{r.user_name || '—'}<div className="text-xs muted">{r.username}</div></td>
                  <td className="whitespace-nowrap">{r.action}</td>
                  <td><span className={`badge ${badge(r.result)}`}>{r.result}</span></td>
                  <td className="max-w-[260px]">{r.message}</td>
                  <td className="text-xs max-w-[420px] break-words">{r.details}</td>
                  <td className="text-xs">{r.ip}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <Empty>Nothing recorded for these filters.</Empty>}
      </section>
    </>
  );
}
