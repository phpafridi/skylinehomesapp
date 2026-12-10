import { PERMISSIONS, requireUser } from '@/lib/auth';
import { q } from '@/lib/db';
import { fdate } from '@/lib/format';
import { Msg, PageHeader } from '@/components/ui';
import { addRole, addUser, saveRoles, updateUser } from './actions';

export default async function Users({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string }> }) {
  const me = await requireUser('users.manage');
  const sp = await searchParams;
  const [users, roles] = await Promise.all([
    q<{ id: number; name: string; username: string; phone: string | null; role_id: number; role: string; active: number; last_login_at: string | null }>(
      'SELECT u.*, (u.locked_until > NOW()) AS is_locked, r.name AS role FROM users u JOIN roles r ON r.id = u.role_id ORDER BY u.active DESC, u.name',
    ),
    q<{ id: number; name: string; permissions: string; is_system: number }>('SELECT * FROM roles ORDER BY id'),
  ]);
  const perms = new Map(roles.map((r) => [r.id, JSON.parse(r.permissions || '[]') as string[]]));
  return (
    <>
      <PageHeader title="Users & roles" sub="Add staff and choose what each role can do." />
      <Msg sp={sp} />
      <details className="card-pad" open={users.length < 2}>
        <summary className="font-semibold cursor-pointer">+ Add user</summary>
        <form action={addUser} className="flex flex-wrap gap-3 items-end mt-3">
          <label className="label basis-44 grow">Full name<input name="name" className="input" required /></label>
          <label className="label basis-36 grow">Username<input name="username" className="input" required autoComplete="off" /></label>
          <label className="label basis-36 grow">Phone<input name="phone" className="input" /></label>
          <label className="label basis-40 grow">Password (8+)<input name="password" type="password" className="input" required autoComplete="new-password" /></label>
          <label className="label basis-40 grow">Role<select name="role_id" className="input">{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
          <button className="btn btn-primary">Create user</button>
        </form>
      </details>
      <section className="card">
        <div className="overflow-x-auto">
          <table className="tbl min-w-[860px]">
            <thead><tr><th>User</th><th>Role</th><th>Status</th><th>Last login</th><th>Reset password</th><th></th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td colSpan={6} className="!p-0">
                    <form action={updateUser} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                      <input type="hidden" name="id" value={u.id} />
                      <div className="basis-48 grow"><a href={`/users/${u.id}`} className="link">{u.name}</a>{u.id === me.id && <span className="badge b-blue ml-2">You</span>}{Number((u as { is_locked?: number }).is_locked) ? <span className="badge b-red ml-2">Locked</span> : null}<div className="text-xs muted">{u.username}{u.phone ? ' · ' + u.phone : ''}</div></div>
                      <select name="role_id" defaultValue={u.role_id} className="input-sm w-40" aria-label="Role">{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
                      <select name="active" defaultValue={u.active ? '1' : '0'} className="input-sm w-28" aria-label="Status"><option value="1">Active</option><option value="0">Disabled</option></select>
                      <span className="text-xs muted w-28">{u.last_login_at ? fdate(u.last_login_at) : 'Never'}</span>
                      <input name="password" type="password" placeholder="New password" className="input-sm w-40" autoComplete="new-password" aria-label="New password" />
                      <button className="btn btn-sm">Save</button>
                      <a href={`/users/${u.id}`} className="btn btn-sm">Access & log</a>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <form action={saveRoles} className="card overflow-hidden">
        <div className="p-4 flex flex-wrap justify-between items-center gap-3"><h2>Role permissions</h2><button className="btn btn-primary btn-sm">Save permissions</button></div>
        <div className="overflow-x-auto">
          <table className="tbl min-w-[760px]">
            <thead><tr><th>Permission</th>{roles.map((r) => <th key={r.id} className="!text-center">{r.name}</th>)}</tr></thead>
            <tbody>
              {PERMISSIONS.map((p, i) => (
                <tr key={p.key}>
                  <td>{(i === 0 || PERMISSIONS[i - 1].group !== p.group) && <div className="text-[11px] font-bold uppercase tracking-wider text-brand">{p.group}</div>}{p.label}</td>
                  {roles.map((r) => (
                    <td key={r.id} className="text-center">
                      <input type="checkbox" name={`p_${r.id}_${p.key}`} defaultChecked={r.is_system ? true : perms.get(r.id)?.includes(p.key)} disabled={!!r.is_system} className="w-5 h-5 accent-brand" aria-label={`${p.label} for ${r.name}`} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </form>
      <form action={addRole} className="card-pad flex flex-wrap gap-3 items-end max-w-xl">
        <label className="label grow">New role<input name="name" className="input" placeholder="e.g. Recovery officer" required /></label>
        <button className="btn">Add role</button>
      </form>
    </>
  );
}
