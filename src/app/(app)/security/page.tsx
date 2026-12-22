import { requireUser } from '@/lib/auth';
import { q } from '@/lib/db';
import { Msg, PageHeader } from '@/components/ui';
import { LOGIN, clientIp } from '@/lib/security';
import { allowIp, blockIp, removeRule, unblockIp } from './actions';

type Rule = { ip: string; action: 'BLOCK' | 'ALLOW'; scope: 'LOGIN' | 'ALL'; until: string | null; reason: string | null; auto: number; blocks_count: number; created_by: string | null; updated_at: string; live: number };
type Fail = { ip: string; n: number; users: string | null; last_at: string; ok_n: number };

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string }> }) {
  await requireUser('users.manage');
  const sp = await searchParams;
  const me = await clientIp();
  let rules: Rule[] = [];
  let missing = false;
  try {
    rules = await q<Rule>(
      `SELECT ip, action, scope, DATE_FORMAT(until, '%d %b %Y %H:%i') AS until, reason, auto, blocks_count, created_by, DATE_FORMAT(updated_at, '%d %b %Y %H:%i') AS updated_at,
              (action = 'ALLOW' OR until IS NULL OR until > NOW()) AS live
         FROM ip_rules ORDER BY live DESC, action, updated_at DESC LIMIT 200`);
  } catch { missing = true; }
  const fails = await q<Fail>(
    `SELECT ip, SUM(ok = 0) AS n, SUM(ok = 1) AS ok_n, GROUP_CONCAT(DISTINCT IF(ok = 0, username, NULL) ORDER BY username SEPARATOR ', ') AS users, DATE_FORMAT(MAX(created_at), '%d %b %H:%i') AS last_at
       FROM login_attempts WHERE created_at > NOW() - INTERVAL 1 DAY GROUP BY ip HAVING n > 0 ORDER BY n DESC LIMIT 50`);
  const recent = await q<{ ip: string; username: string; ok: number; at: string }>(
    "SELECT ip, username, ok, DATE_FORMAT(created_at, '%d %b %H:%i:%s') AS at FROM login_attempts ORDER BY id DESC LIMIT 40");
  const rule = new Map(rules.filter((r) => Number(r.live)).map((r) => [r.ip, r]));
  const active = rules.filter((r) => r.action === 'BLOCK' && Number(r.live));
  const trusted = rules.filter((r) => r.action === 'ALLOW');
  const past = rules.filter((r) => r.action === 'BLOCK' && !Number(r.live)).slice(0, 20);
  const BlockBtn = ({ ip, label = 'Block' }: { ip: string; label?: string }) => (
    <form action={blockIp} className="inline"><input type="hidden" name="ip" value={ip} /><input type="hidden" name="scope" value="LOGIN" /><input type="hidden" name="days" value="7" /><input type="hidden" name="reason" value="Blocked by admin (failed sign-ins)" /><button className="btn btn-sm btn-danger">{label}</button></form>
  );
  return (
    <>
      <PageHeader title="Security" sub="Who is trying to sign in, and which internet addresses (IPs) are blocked." />
      <Msg sp={sp} />
      {missing && <div className="card-pad border-2 border-[#FDA29B] text-sm"><b>Database update 018 is not run yet.</b> Run its SQL (ip_rules table) to switch on IP blocking.</div>}

      <section className="card-pad flex flex-col gap-2 text-sm">
        <h2>How sign-in is protected</h2>
        <ul className="list-disc pl-5 flex flex-col gap-1 text-[#344054]">
          <li><b>{LOGIN.userFailures} wrong passwords</b> for one username in {LOGIN.windowMin} minutes → that account is locked for {LOGIN.lockMin} minutes (unlock it in Users &amp; roles).</li>
          <li><b>{LOGIN.ipFailures} failed sign-ins</b> (any username, unknown usernames, wrong shared links) from one IP in {LOGIN.windowMin} minutes → that IP is <b>blocked automatically</b> for {LOGIN.ipBlockHours} hour. Each new block within a week lasts 4× longer (4 h, 16 h, 64 h … up to 30 days).</li>
          <li>Blocked IPs cannot sign in or open shared WhatsApp links. A block for the <b>whole app</b> also signs out anyone using that IP.</li>
          <li>An IP that <b>2 or more staff</b> signed in from this week is treated as shared and is not blocked automatically (only the guessed accounts get locked), so one person cannot lock out the whole office.</li>
          <li><b>Trusted IPs</b> (e.g. your office internet) are never blocked automatically. Your current IP is <b className="font-mono">{me}</b>{rule.get(me)?.action === 'ALLOW' ? ' (trusted)' : ''}.</li>
        </ul>
        {me === 'local' && <p className="text-xs text-[#B54708]">Your IP shows as “local”: the app cannot see visitors’ real addresses. If the app runs behind nginx, keep TRUST_PROXY=1 (default) and make sure nginx sends X-Forwarded-For. If people reach the app directly (no nginx), set TRUST_PROXY=0.</p>}
      </section>

      <div className="flex flex-wrap gap-5 items-start">
        <section className="card-pad basis-[420px] grow flex flex-col gap-3">
          <h2>Block an IP</h2>
          <form action={blockIp} className="grid sm:grid-cols-2 gap-3 items-end">
            <label className="label">IP address<input name="ip" className="input font-mono" placeholder="e.g. 39.45.120.7" required /></label>
            <label className="label">Block from<select name="scope" className="input"><option value="LOGIN">Signing in &amp; shared links</option><option value="ALL">The whole app (also signs out)</option></select></label>
            <label className="label">For<select name="days" className="input" defaultValue="30"><option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option><option value="365">1 year</option><option value="0">Until I unblock it</option></select></label>
            <label className="label">Reason<input name="reason" className="input" maxLength={255} placeholder="optional" /></label>
            <button className="btn btn-danger self-start">Block IP</button>
          </form>
        </section>
        <section className="card-pad basis-[420px] grow flex flex-col gap-3">
          <h2>Trust an IP</h2>
          <form action={allowIp} className="grid sm:grid-cols-[1fr_1fr_auto] gap-3 items-end">
            <label className="label">IP address<input name="ip" className="input font-mono" defaultValue={me !== 'local' && rule.get(me)?.action !== 'ALLOW' ? me : ''} required /></label>
            <label className="label">Note<input name="reason" className="input" maxLength={255} placeholder="e.g. Office PTCL" /></label>
            <button className="btn">Trust</button>
          </form>
          <p className="text-xs muted">Filled in with your current IP. Only trust fixed office connections: mobile data IPs change and are shared by many people.</p>
          {trusted.length > 0 && (
            <table className="tbl"><tbody>
              {trusted.map((r) => (
                <tr key={r.ip}><td className="font-mono">{r.ip}</td><td>{r.reason}<div className="text-xs muted">by {r.created_by}</div></td>
                  <td className="text-right"><form action={removeRule}><input type="hidden" name="ip" value={r.ip} /><button className="btn btn-sm">Remove</button></form></td></tr>
              ))}
            </tbody></table>
          )}
        </section>
      </div>

      <section className="card overflow-hidden">
        <div className="px-5 pt-4 pb-2"><h2>Blocked now <span className="muted text-sm font-normal">({active.length})</span></h2></div>
        <div className="overflow-x-auto">
          <table className="tbl min-w-[760px]">
            <thead><tr><th>IP</th><th>Blocked from</th><th>Until</th><th>Reason</th><th>By</th><th></th></tr></thead>
            <tbody>
              {active.map((r) => (
                <tr key={r.ip}>
                  <td className="font-mono font-semibold">{r.ip}</td>
                  <td>{r.scope === 'ALL' ? <span className="badge b-red">Whole app</span> : <span className="badge b-amber">Sign-in</span>}</td>
                  <td className="whitespace-nowrap">{r.until || 'Until unblocked'}</td>
                  <td>{r.reason}</td>
                  <td>{r.auto ? 'Automatic' : r.created_by}</td>
                  <td className="text-right"><form action={unblockIp}><input type="hidden" name="ip" value={r.ip} /><button className="btn btn-sm">Unblock</button></form></td>
                </tr>
              ))}
            </tbody>
          </table>
          {active.length === 0 && <p className="px-5 pb-4 text-sm muted">No IP is blocked.</p>}
        </div>
      </section>

      <section className="card overflow-hidden">
        <div className="px-5 pt-4 pb-2"><h2>Failed sign-ins, last 24 hours</h2><p className="text-sm muted">Grouped by IP. Many failures with different usernames is someone guessing.</p></div>
        <div className="overflow-x-auto">
          <table className="tbl min-w-[760px]">
            <thead><tr><th>IP</th><th className="num">Failed</th><th className="num">OK</th><th>Usernames tried</th><th>Last</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {fails.map((f) => {
                const r = rule.get(f.ip);
                return (
                  <tr key={f.ip}>
                    <td className="font-mono">{f.ip}{f.ip === me && <span className="badge b-blue ml-1.5">you</span>}</td>
                    <td className="num font-semibold">{f.n}</td><td className="num">{f.ok_n}</td>
                    <td className="max-w-xs truncate" title={f.users || ''}>{f.users}</td>
                    <td className="whitespace-nowrap">{f.last_at}</td>
                    <td>{r?.action === 'BLOCK' ? <span className="badge b-red">Blocked</span> : r?.action === 'ALLOW' ? <span className="badge b-green">Trusted</span> : <span className="muted">—</span>}</td>
                    <td className="text-right">{!r && f.ip !== me && f.ip !== 'local' && <BlockBtn ip={f.ip} label="Block 7 days" />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {fails.length === 0 && <p className="px-5 pb-4 text-sm muted">No failed sign-ins in the last 24 hours.</p>}
        </div>
      </section>

      <div className="flex flex-wrap gap-5 items-start">
        <section className="card overflow-hidden basis-[460px] grow">
          <div className="px-5 pt-4 pb-2"><h2>Latest sign-in attempts</h2></div>
          <div className="overflow-x-auto max-h-[420px]">
            <table className="tbl"><thead><tr><th>Time</th><th>IP</th><th>Username</th><th>Result</th></tr></thead>
              <tbody>{recent.map((r, i) => <tr key={i}><td className="whitespace-nowrap">{r.at}</td><td className="font-mono">{r.ip}</td><td>{r.username}</td><td>{r.ok ? <span className="badge b-green">OK</span> : <span className="badge b-red">Failed</span>}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
        {past.length > 0 && (
          <section className="card overflow-hidden basis-[380px] grow">
            <div className="px-5 pt-4 pb-2"><h2>Earlier blocks</h2></div>
            <table className="tbl"><thead><tr><th>IP</th><th>Ended</th><th className="num">Blocks</th><th></th></tr></thead>
              <tbody>{past.map((r) => <tr key={r.ip}><td className="font-mono">{r.ip}<div className="text-xs muted">{r.reason}</div></td><td className="whitespace-nowrap">{r.until || r.updated_at}</td><td className="num">{r.blocks_count}</td>
                <td className="text-right"><form action={removeRule}><input type="hidden" name="ip" value={r.ip} /><button className="btn btn-sm" title="Forget its history (next automatic block starts at 1 hour again)">Forget</button></form></td></tr>)}</tbody>
            </table>
          </section>
        )}
      </div>
    </>
  );
}
