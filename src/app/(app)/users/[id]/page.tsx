import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PERMISSIONS, requireUser } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { Msg, PageHeader } from '@/components/ui';
import { saveUserAccess, signOutEverywhere, unlockUser } from '../actions';

const parse = (t: string | null) => { try { const v = JSON.parse(t || '[]'); return Array.isArray(v) ? (v as string[]) : []; } catch { return []; } };

export default async function UserAccess({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; ok?: string }> }) {
  await requireUser('users.manage');
  const id = Number((await params).id);
  const sp = await searchParams;
  const u = await one<{ id: number; name: string; username: string; active: number; role: string; permissions: string; allow_perms: string | null; deny_perms: string | null; last_login_at: string | null; locked_mins: number | null }>(
    'SELECT u.*, CEIL(TIMESTAMPDIFF(SECOND, NOW(), u.locked_until) / 60) AS locked_mins, r.name AS role, r.permissions FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?', [id]);
  if (!u) notFound();
  const rolePerms = parse(u.permissions);
  const isSuper = rolePerms.includes('*');
  const allow = new Set(parse(u.allow_perms));
  const deny = new Set(parse(u.deny_perms));
  const log = await q<{ created_at: string; action: string; result: string; message: string | null; ip: string | null }>(
    'SELECT created_at, action, result, message, ip FROM audit_log WHERE user_id = ? OR username = ? ORDER BY id DESC LIMIT 25', [id, u.username]);
  return (
    <>
      <PageHeader title={`${u.name} · access`} sub={`${u.username} · role ${u.role}${u.active ? '' : ' · disabled'}`} back={{ href: '/users', label: 'Users & roles' }}>
        <Link href={`/audit?user=${id}`} className="btn btn-sm">Full activity log</Link>
      </PageHeader>
      <Msg sp={sp} />
      <section className={`card-pad flex flex-wrap items-center gap-3 ${Number(u.locked_mins) > 0 ? 'border-2 !border-[#FDA29B]' : ''}`}>
        <div className="grow text-sm">
          <b>Sign-in</b> · last sign-in {u.last_login_at || 'never'}
          {Number(u.locked_mins) > 0
            ? <div className="text-[#B42318] font-semibold mt-0.5">Locked for {u.locked_mins} more minute(s) after too many wrong passwords.</div>
            : <div className="muted text-xs mt-0.5">5 wrong passwords in 15 minutes lock the account for 15 minutes.</div>}
        </div>
        {Number(u.locked_mins) > 0 && <form action={unlockUser}><input type="hidden" name="id" value={id} /><button className="btn btn-primary btn-sm">Unlock now</button></form>}
        <form action={signOutEverywhere}><input type="hidden" name="id" value={id} /><button className="btn btn-sm">Sign out on all devices</button></form>
      </section>
      {isSuper ? (
        <div className="card-pad text-sm">Super Admin always has full access. To limit this person, give them another role first.</div>
      ) : (
        <form action={saveUserAccess} className="card overflow-hidden">
          <input type="hidden" name="id" value={id} />
          <div className="p-4 flex flex-wrap justify-between items-center gap-3">
            <div><h2>What this user can do</h2><p className="text-sm muted">“From role” follows the role. Choose Allow or Deny to change it for this user only.</p></div>
            <button className="btn btn-primary btn-sm">Save access</button>
          </div>
          <div className="overflow-x-auto">
            <table className="tbl min-w-[720px]">
              <thead><tr><th>Permission</th><th>Role gives</th><th>For this user</th><th>Result</th></tr></thead>
              <tbody>
                {PERMISSIONS.map((p, i) => {
                  const fromRole = rolePerms.includes(p.key);
                  const cur = allow.has(p.key) ? 'allow' : deny.has(p.key) ? 'deny' : 'role';
                  const final = cur === 'allow' ? true : cur === 'deny' ? false : fromRole;
                  return (
                    <tr key={p.key}>
                      <td>{(i === 0 || PERMISSIONS[i - 1].group !== p.group) && <div className="text-[11px] font-bold uppercase tracking-wider text-brand">{p.group}</div>}{p.label}</td>
                      <td>{fromRole ? <span className="badge b-green">Yes</span> : <span className="badge b-gray">No</span>}</td>
                      <td>
                        <select name={`perm_${p.key}`} defaultValue={cur} className="input-sm w-40" aria-label={`Access for ${p.label}`}>
                          <option value="role">From role</option><option value="allow">Allow</option><option value="deny">Deny</option>
                        </select>
                      </td>
                      <td>{final ? <span className="badge b-green">Can</span> : <span className="badge b-red">Cannot</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </form>
      )}
      <section className="card overflow-hidden">
        <div className="p-4"><h2>Recent activity</h2></div>
        <div className="overflow-x-auto">
          <table className="tbl min-w-[640px]">
            <thead><tr><th>When</th><th>Action</th><th>Result</th><th>Message</th><th>IP</th></tr></thead>
            <tbody>
              {log.map((l, i) => <tr key={i}><td className="whitespace-nowrap">{l.created_at}</td><td>{l.action}</td><td><span className={`badge ${l.result === 'OK' ? 'b-green' : l.result === 'DENIED' ? 'b-amber' : 'b-red'}`}>{l.result}</span></td><td>{l.message}</td><td>{l.ip}</td></tr>)}
              {log.length === 0 && <tr><td colSpan={5} className="text-center muted py-6">No activity yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
