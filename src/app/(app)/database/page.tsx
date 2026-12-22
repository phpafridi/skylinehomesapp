import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { migrationStatus } from '@/lib/migrate';
import { Msg, PageHeader } from '@/components/ui';
import { resetDatabaseAction, runMigrations } from './actions';

export default async function DatabasePage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const user = await requireUser();
  if (!user.perms.includes('*')) redirect('/no-access');
  const sp = await searchParams;
  const list = await migrationStatus();
  const pending = list.filter((m) => !m.applied);
  const resetOff = (process.env.DISABLE_DB_RESET === '1' || (process.env.NODE_ENV === 'production' && process.env.ALLOW_DB_RESET !== '1'));
  return (
    <>
      <PageHeader title="Database" sub="Updates, backup and reset. Super Admin only." />
      <Msg sp={sp} />
      <section className="card overflow-hidden">
        <div className="p-4 flex flex-wrap justify-between items-center gap-3 border-b border-[#EAECF0]">
          <div>
            <h2>Database updates</h2>
            <p className="text-sm muted">{pending.length ? `${pending.length} update(s) not applied yet. Apply them after uploading new code.` : 'Everything is up to date.'}</p>
          </div>
          {pending.length > 0 && <form action={runMigrations}><button className="btn btn-primary">Apply {pending.length} update{pending.length > 1 ? 's' : ''}</button></form>}
        </div>
        <div className="overflow-x-auto">
          <table className="tbl min-w-[600px]">
            <thead><tr><th>File</th><th>Status</th><th>When</th><th>By</th></tr></thead>
            <tbody>
              {list.map((m) => (
                <tr key={m.name}>
                  <td className="font-mono text-xs">{m.name}</td>
                  <td>{m.applied ? <span className="badge b-green">Applied</span> : <span className="badge b-amber">Not applied</span>}</td>
                  <td className="text-sm">{m.applied_at || '—'}</td>
                  <td className="text-sm">{m.applied_by || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card-pad flex flex-wrap justify-between items-center gap-3">
        <div><h2>Backup</h2><p className="text-sm muted">Downloads all Skyline tables and data as one .sql file. Restore it with phpMyAdmin → Import.</p></div>
        <a href="/api/backup" className="btn">Download backup (.sql)</a>
      </section>

      <section className="card-pad flex flex-col gap-4 border-2 !border-[#FDA29B]">
        <div>
          <h2 className="text-[#B42318]">Reset database</h2>
          <p className="text-sm mt-1">Deletes <b>all data</b>: users, projects, plots, customers, bookings, payments, vouchers, accounts, logs and theme. Then it runs every update file again, so you get a fresh database with only the starting data (chart of accounts, roles, departments). After it you create the Super Admin and run the setup again.</p>
          <p className="text-sm mt-1">A backup is saved on the server first (in the <code>backups</code> folder). Tables of other apps in the same database are not touched.</p>
        </div>
        {resetOff ? (
          <p className="text-sm font-semibold">Reset is switched off on this server: on a live server it stays off unless you add ALLOW_DB_RESET=1 to .env and restart (remove it again afterwards).</p>
        ) : (
          <form action={resetDatabaseAction} className="grid sm:grid-cols-[1fr_1fr_auto] gap-3 items-end max-w-3xl">
            <label className="label"><span>Type <b>RESET ALL DATA</b> to confirm</span><input name="confirm" className="input" autoComplete="off" required /></label>
            <label className="label">Your password<input name="password" type="password" className="input" autoComplete="current-password" required /></label>
            <button className="btn btn-danger">Reset database</button>
          </form>
        )}
      </section>
    </>
  );
}
