import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { RANGE, SYS, nextGslCode } from '@/lib/accounts';
import { Msg, PageHeader } from '@/components/ui';
import GroupToggle from '@/components/GroupToggle';
import { addDepartment, addGl, addGsl, addOpeningBalance, deleteGl, deleteGsl, renameDepartment, renameGl, renameGsl, setGlDepartment } from '../actions';
import { COA_DELETE, flag } from '@/lib/settings';
import { todayIso } from '@/lib/format';

type SP = { err?: string; ok?: string; gl?: string; q?: string; new_gl?: string; depts?: string };
type Gsl = { GSL_code: number; GSL_name: string; GL_id: number; GL_name: string; bal: number | null; parent_code: number | null; parent_name?: string | null };

const HINTS: Record<number, string> = {
  2000000: 'Your bank accounts (one per bank account)',
  2001000: 'Cash in hand, petty cash',
  2201000: 'Cars, plots or goods taken in payment',
  3004000: 'Marketing companies and sales executives',
  3100000: 'One account per customer file (plot)',
  6001000: 'Office running costs',
  6003000: 'Commission and advertising',
};

export default async function Coa({ searchParams }: { searchParams: Promise<SP> }) {
  await requireUser('acc.coa');
  const sp = await searchParams;
  const [mains, gls, depts] = await Promise.all([
    q<{ ma_id: number; main_account: string; rang_start: number; rang_end: number }>('SELECT * FROM fin_mainaccounts ORDER BY rang_start'),
    q<{ GL_id: number; ma_id: number; GL_name: string; rang_start: number; rang_end: number; cnt: number; dept_code: number | null }>(
      'SELECT g.*, (SELECT COUNT(*) FROM fin_gsl s WHERE s.GL_id = g.GL_id) AS cnt FROM fin_gl g ORDER BY g.rang_start'),
    q<{ Code: number; Department: string; active: number }>('SELECT * FROM fin_dept ORDER BY Code'),
  ]);
  const glId = Number(sp.gl || 0);
  const gl = gls.find((g) => g.GL_id === glId) || null;
  const newGlMain = mains.find((m) => m.ma_id === Number(sp.new_gl || 0)) || null;
  const search = (sp.q || '').trim();
  const balSql = `(SELECT SUM(c.Debit - c.Credit) FROM fin_vch_chld c JOIN fin_vch_mas m ON m.mas_vch_id = c.mas_vch_id WHERE m.A_T = 'Yes' AND c.GSL_code = s.GSL_code)`;
  const gsls = search
    ? await q<Gsl>(`SELECT s.GSL_code, s.GSL_name, s.GL_id, s.parent_code, p.GSL_name AS parent_name, g.GL_name, ${balSql} AS bal FROM fin_gsl s JOIN fin_gl g ON g.GL_id = s.GL_id LEFT JOIN fin_gsl p ON p.GSL_code = s.parent_code WHERE s.GSL_name LIKE ? OR s.GSL_code LIKE ? ORDER BY s.GSL_code LIMIT 200`, [`%${search}%`, `%${search}%`])
    : gl ? await q<Gsl>(`SELECT s.GSL_code, s.GSL_name, s.GL_id, s.parent_code, ? AS GL_name, ${balSql} AS bal FROM fin_gsl s WHERE s.GL_id = ? ORDER BY s.GSL_code`, [gl.GL_name, gl.GL_id]) : [];
  // Accounts the app posts to by itself stay plain accounts (no sub-accounts)
  const fixed = new Set<number>(gl ? [
    ...Object.values(SYS),
    ...(await q<{ c: number }>('SELECT DISTINCT gsl_code AS c FROM bookings WHERE gsl_code BETWEEN ? AND ?', [gl.rang_start, gl.rang_end])).map((x) => x.c),
    ...(await q<{ c: number }>('SELECT DISTINCT gsl_code AS c FROM agents WHERE gsl_code BETWEEN ? AND ?', [gl.rang_start, gl.rang_end])).map((x) => x.c),
  ] : []);
  const coaDelete = await flag(COA_DELETE);
  const openingCode = Number((await one<{ v: string }>("SELECT v FROM app_settings WHERE k = 'opening_gsl'"))?.v || 0);
  // per account: voucher lines (any status) and earlier opening balances, for the Delete and Opening balance buttons
  const used = new Map<number, number>(gl ? (await q<{ c: number; n: number }>('SELECT GSL_code AS c, COUNT(*) AS n FROM fin_vch_chld WHERE GSL_code BETWEEN ? AND ? GROUP BY GSL_code', [gl.rang_start, gl.rang_end])).map((x) => [x.c, Number(x.n)]) : []);
  const openings = gl ? await q<{ code: number; ref: string; date: string; dr: number; cr: number; text: string; st: string | null }>(
    `SELECT c.GSL_code AS code, m.RefNo AS ref, DATE_FORMAT(m.VoucherDate, '%d/%m/%Y') AS date, c.Debit AS dr, c.Credit AS cr, c.Description AS text, m.A_T AS st
       FROM fin_vch_chld c JOIN fin_vch_mas m ON m.mas_vch_id = c.mas_vch_id WHERE m.Source = 'OPENING' AND c.GSL_code BETWEEN ? AND ? ORDER BY m.mas_vch_id`, [gl.rang_start, gl.rang_end]) : [];
  const cashOrBank = gl ? (gl.rang_start >= RANGE.bank[0] && gl.rang_end <= RANGE.bank[1]) || (gl.rang_start >= RANGE.cash[0] && gl.rang_end <= RANGE.cash[1]) : false;
  const nextCode = gl ? await nextGslCode(gl.GL_id) : null;
  const glMain = gl ? mains.find((m) => m.ma_id === gl.ma_id) : null;
  const nextGlStart = newGlMain ? Math.ceil(((Math.max(newGlMain.rang_start, ...gls.filter((g) => g.ma_id === newGlMain.ma_id).map((g) => g.rang_end))) + 1) / 1000) * 1000 : 0;
  const deptName = (c: number | null) => depts.find((d) => d.Code === c)?.Department;
  const balText = (b: number | null) => { const v = Number(b || 0); return Math.abs(v) < 0.005 ? '—' : `${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${v > 0 ? 'Dr' : 'Cr'}`; };

  return (
    <>
      <PageHeader title="Chart of Accounts" sub="Like folders: Main account → GL (group) → GSL (account) → sub-account. Vouchers use GSL accounts and sub-accounts." />
      <Msg sp={sp} />
      <div className="flex flex-wrap gap-5 items-start">
        {/* ── left: the tree ── */}
        <section className="card basis-[380px] grow overflow-hidden">
          <form className="p-3 border-b border-[#E4E7EC]"><input name="q" defaultValue={search} placeholder="Find an account by name or code…" className="input" aria-label="Find account" /></form>
          {mains.map((m) => (
            <div key={m.ma_id}>
              <div className="px-4 py-2 bg-[#F9FAFB] border-b border-[#E4E7EC] flex justify-between items-center text-sm font-bold">
                <span>{m.main_account}</span>
                <Link href={`/accounts/coa?new_gl=${m.ma_id}`} className="text-xs font-semibold text-brand hover:underline">+ New GL</Link>
              </div>
              {gls.filter((g) => g.ma_id === m.ma_id).map((g) => (
                <Link key={g.GL_id} href={`/accounts/coa?gl=${g.GL_id}`} className={`flex justify-between items-center gap-3 px-4 py-2 pl-6 text-sm border-b border-[#F2F4F7] ${g.GL_id === glId ? 'bg-brand-soft text-brand font-semibold' : 'hover:bg-[#F9FAFB]'}`}>
                  <span className="flex items-center gap-2 min-w-0"><span aria-hidden>📁</span><span className="truncate">{g.GL_name}</span>{g.dept_code && <span className="badge b-blue shrink-0" title="Department">{deptName(g.dept_code)}</span>}</span>
                  <span className={`badge ${g.cnt ? 'b-green' : 'b-gray'}`}>{g.cnt} {g.cnt === 1 ? 'account' : 'accounts'}</span>
                </Link>
              ))}
            </div>
          ))}
        </section>

        {/* ── right: what you are working on ── */}
        <div className="basis-[480px] grow-[2] flex flex-col gap-5 min-w-0">
          {gl && !search && (
            <section className="card overflow-hidden">
              <div className="p-4 flex flex-wrap justify-between gap-3 items-start border-b border-[#E4E7EC]">
                <div>
                  <div className="text-xs muted">{glMain?.main_account} › GL</div>
                  <h2 className="text-lg">📁 {gl.GL_name}</h2>
                  <div className="text-xs muted mt-0.5">{HINTS[gl.rang_start] ? HINTS[gl.rang_start] + ' · ' : ''}codes {gl.rang_start}–{gl.rang_end}</div>
                  <div className="text-xs mt-1">{gl.dept_code ? <>Voucher lines on these accounts go to <b>{deptName(gl.dept_code)}</b> unless another department is picked.</> : <span className="muted">No department set: voucher lines use the one picked on the voucher.</span>}</div>
                </div>
                <form action={setGlDepartment} className="flex items-end gap-2 ml-auto">
                  <input type="hidden" name="gl_id" value={gl.GL_id} />
                  <label className="text-xs font-semibold text-[#475467]">Department
                    <select name="dept_code" className="input-sm w-44 block" defaultValue={gl.dept_code ?? ''} aria-label="GL department">
                      <option value="">None</option>
                      {depts.filter((d) => d.active || d.Code === gl.dept_code).map((d) => <option key={d.Code} value={d.Code}>{d.Department}{d.active ? '' : ' (off)'}</option>)}
                    </select>
                  </label>
                  <button className="btn btn-sm">Set</button>
                </form>
                <form action={deleteGl}>
                  <input type="hidden" name="gl_id" value={gl.GL_id} />
                  <button className="btn btn-sm text-[#B42318]" disabled={!coaDelete || gsls.length > 0}
                    title={!coaDelete ? 'Turned off. Turn it on in Project settings → Accounts.' : gsls.length > 0 ? `Has ${gsls.length} account${gsls.length === 1 ? '' : 's'}; delete them first` : 'Delete this GL'}>Delete GL</button>
                </form>
                <details className="relative">
                  <summary className="btn btn-sm list-none">Rename GL</summary>
                  <form action={renameGl} className="absolute right-0 z-10 mt-1 w-72 card p-3 flex gap-2 shadow-lg">
                    <input type="hidden" name="gl_id" value={gl.GL_id} />
                    <input name="name" className="input-sm" defaultValue={gl.GL_name} aria-label="GL name" />
                    <button className="btn btn-sm btn-primary">Save</button>
                  </form>
                </details>
              </div>
              <form action={addGsl} className="p-4 bg-brand-soft/40 border-b border-[#E4E7EC] flex flex-col gap-2">
                <input type="hidden" name="gl_id" value={gl.GL_id} />
                <h2 className="text-sm">Add GSL (account) to this GL</h2>
                <div className="flex gap-2 flex-wrap">
                  <input name="name" className="input basis-60 grow" required placeholder="Account name, e.g. Meezan Bank A/C 0102" aria-label="Account name" />
                  {!cashOrBank && gsls.some((x) => !x.parent_code && !fixed.has(x.GSL_code)) && (
                    <select name="parent_code" className="input basis-48 grow" defaultValue="" aria-label="Under account">
                      <option value="">Directly in this GL</option>
                      {gsls.filter((x) => !x.parent_code && !fixed.has(x.GSL_code)).map((x) => <option key={x.GSL_code} value={x.GSL_code}>Sub-account of {x.GSL_code} · {x.GSL_name}</option>)}
                    </select>
                  )}
                  <button className="btn btn-primary">Add GSL</button>
                </div>
                <details className="text-xs">
                  <summary className="cursor-pointer muted">It will get code <b>{nextCode ?? '—'}</b> automatically. Choose another code or add a description</summary>
                  <div className="grid sm:grid-cols-2 gap-2 mt-2">
                    <label className="label">Code<input name="code" className="input" inputMode="numeric" placeholder={String(nextCode ?? '')} /></label>
                    <label className="label">Description<input name="description" className="input" /></label>
                  </div>
                </details>
                <details className="text-xs">
                  <summary className="cursor-pointer muted">Opening balance <span className="font-normal">(optional)</span></summary>
                  <div className="mt-2"><ObFields today={todayIso()} /></div>
                </details>
              </form>
              <AccountTable rows={gsls} search={false} balText={balText} canSub={(c) => !cashOrBank && !fixed.has(c)}
                tools={{ coaDelete, today: todayIso(), openings, deleteWhy: (c) => {
                  const n = used.get(c) || 0;
                  if (n) return `it has ${n} voucher line${n === 1 ? '' : 's'}`;
                  if (gsls.some((x) => x.parent_code === c)) return 'it has sub-accounts';
                  if (fixed.has(c)) return 'the app uses it (system, customer file or agent account)';
                  if (c === openingCode) return 'it is the Opening Balances account';
                  return null;
                } }} />
            </section>
          )}

          {search && (
            <section className="card overflow-hidden">
              <div className="p-4 border-b border-[#E4E7EC] flex justify-between items-center"><h2>Results for “{search}”</h2><Link href="/accounts/coa" className="btn btn-sm">Clear</Link></div>
              <AccountTable rows={gsls} search balText={balText} canSub={() => false} />
            </section>
          )}

          {newGlMain && !search && (
            <form action={addGl} className="card-pad flex flex-col gap-3">
              <input type="hidden" name="ma_id" value={newGlMain.ma_id} />
              <div className="text-xs muted">{newGlMain.main_account} › new GL</div>
              <h2 className="text-lg">New GL (group) under {newGlMain.main_account}</h2>
              <label className="label">GL name<input name="name" className="input" required placeholder="e.g. MARKETING EXPENSES" autoFocus /></label>
              <label className="label">Department <span className="font-normal muted">(optional: used for its accounts’ voucher lines)</span>
                <select name="dept_code" className="input" defaultValue=""><option value="">None</option>{depts.filter((d) => d.active).map((d) => <option key={d.Code} value={d.Code}>{d.Department}</option>)}</select>
              </label>
              <details className="text-xs">
                <summary className="cursor-pointer muted">Its codes will be <b>{nextGlStart}–{nextGlStart + 999}</b> automatically. Choose other codes</summary>
                <div className="grid grid-cols-2 gap-2 mt-2">
                  <label className="label">Range start<input name="start" className="input" inputMode="numeric" placeholder={String(nextGlStart)} /></label>
                  <label className="label">Range end<input name="end" className="input" inputMode="numeric" placeholder={String(nextGlStart + 999)} /></label>
                </div>
              </details>
              <div className="flex gap-2"><button className="btn btn-primary">Create GL</button><Link href="/accounts/coa" className="btn">Cancel</Link></div>
            </form>
          )}

          {!gl && !search && !newGlMain && (
            <section className="card-pad flex flex-col gap-4">
              <h2>How to use it</h2>
              <ol className="flex flex-col gap-2 text-sm list-decimal pl-5">
                <li><b>Click a GL</b> on the left (for example <i>Bank</i> or <i>Customer files</i>).</li>
                <li><b>Type the account name</b> and press <i>Add GSL</i>. The code is given automatically.</li>
                <li>Need a new group? Press <b>+ New GL</b> next to Assets, Liabilities, Revenues or Expenses.</li>
              </ol>
              <div>
                <div className="text-xs font-bold uppercase tracking-wider muted mb-2">Common places</div>
                <div className="grid sm:grid-cols-2 gap-2">
                  {gls.filter((g) => HINTS[g.rang_start]).map((g) => (
                    <Link key={g.GL_id} href={`/accounts/coa?gl=${g.GL_id}`} className="rounded-xl border border-[#E4E7EC] px-3 py-2 hover:border-brand">
                      <b className="text-sm">📁 {g.GL_name}</b><span className="block text-xs muted">{HINTS[g.rang_start]}</span>
                    </Link>
                  ))}
                </div>
              </div>
            </section>
          )}

          <details className="card-pad" open={!!sp.depts}>
            <summary className="cursor-pointer font-semibold text-sm">Departments ({depts.filter((d) => d.active).length} in use)</summary>
            <p className="text-xs muted mt-2">Rename a department or switch it off. Set a GL’s department from the GL itself (open a GL on the left).</p>
            <div className="flex flex-col gap-1.5 mt-3">
              {depts.map((d) => {
                const used = gls.filter((g) => g.dept_code === d.Code);
                return (
                  <form key={d.Code} action={renameDepartment} className={`flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 ${d.active ? 'border-[#EAECF0]' : 'border-dashed border-[#D0D5DD] bg-[#F9FAFB]'}`}>
                    <input type="hidden" name="code" value={d.Code} />
                    <span className="tabular-nums text-xs muted w-8">{d.Code}</span>
                    <input name="name" className="input-sm basis-40 grow" defaultValue={d.Department} aria-label={`Department ${d.Code} name`} required />
                    <label className="flex items-center gap-1.5 text-xs font-semibold"><input type="checkbox" name="active" defaultChecked={!!d.active} className="w-4 h-4 accent-brand" />In use</label>
                    <button className="btn btn-sm">Save</button>
                    <span className="basis-full text-xs muted pl-10">{used.length ? 'GLs: ' + used.map((g) => g.GL_name).join(', ') : 'Not set on any GL'}</span>
                  </form>
                );
              })}
            </div>
            <form action={addDepartment} className="flex gap-2 mt-3">
              <input name="name" className="input" required placeholder="New department" aria-label="New department" />
              <button className="btn">Add</button>
            </form>
          </details>
        </div>
      </div>
    </>
  );
}

type Tools = { coaDelete: boolean; today: string; deleteWhy: (code: number) => string | null; openings: { code: number; ref: string; date: string; dr: number; cr: number; text: string; st: string | null }[] };

/** Amount, Debit/Credit, date and narration of an opening balance (used on Add GSL and on each account). */
function ObFields({ today }: { today: string }) {
  return (
    <div className="grid grid-cols-2 gap-2 text-left">
      <label className="label text-xs">Amount<input name="ob_amount" className="input-sm" inputMode="decimal" placeholder="0" aria-label="Opening balance amount" /></label>
      <label className="label text-xs">Side<select name="ob_side" className="input-sm" defaultValue="Debit" aria-label="Opening balance side">
        <option value="Debit">Debit (asset, expense, money owed to us)</option><option value="Credit">Credit (liability, capital, income)</option></select></label>
      <label className="label text-xs">Date<input type="date" name="ob_date" className="input-sm" defaultValue={today} aria-label="Opening balance date" /></label>
      <label className="label text-xs">Narration<input name="ob_narration" className="input-sm" placeholder="Opening balance" aria-label="Opening balance narration" /></label>
      <p className="col-span-2 text-[11px] muted">Made as a JV against “Opening Balances” (Owners Capital) and sent to Authenticate Vouchers, so the trial balance still agrees.</p>
    </div>
  );
}

function AccountTable({ rows, search, balText, canSub, tools }: { rows: Gsl[]; search: boolean; balText: (b: number | null) => string; canSub: (code: number) => boolean; tools?: Tools }) {
  // Groups first, each followed by its sub-accounts (search results stay in code order)
  const kids = (c: number) => rows.filter((r) => r.parent_code === c);
  const ordered = search ? rows : rows.filter((r) => !r.parent_code || !rows.some((p) => p.GSL_code === r.parent_code)).flatMap((r) => [r, ...kids(r.GSL_code)]);
  return (
    <div className="overflow-x-auto">
      <table className="tbl">
        <thead><tr><th>Code</th><th>Account (GSL)</th>{search && <th>GL</th>}<th className="num">Balance</th><th></th></tr></thead>
        <tbody>
          {ordered.map((s) => {
            const sub = kids(s.GSL_code);
            const isGroup = sub.length > 0;
            const isChild = !!s.parent_code && !search;
            const bal = isGroup ? Number(s.bal || 0) + sub.reduce((a, k) => a + Number(k.bal || 0), 0) : s.bal;
            return (
              <tr key={s.GSL_code} className={isGroup ? 'bg-[#F9FAFB]' : ''} data-parent={isChild ? s.parent_code ?? undefined : undefined}>
                <td className={`tabular-nums font-semibold ${isChild ? 'pl-8' : ''}`}>{isChild && <span className="muted mr-1" aria-hidden>└</span>}{s.GSL_code}</td>
                <td className={isChild ? 'pl-8' : ''}>
                  {isGroup && !search && <GroupToggle code={s.GSL_code} count={sub.length} />}
                  {isGroup && <span aria-hidden className="mr-1">🗂️</span>}
                  {search && s.parent_name ? <span className="muted">{s.parent_name} › </span> : null}{s.GSL_name}
                  {isGroup && <span className="badge b-blue ml-2">group · {sub.length} sub-account{sub.length === 1 ? '' : 's'}</span>}
                </td>
                {search && <td><Link href={`/accounts/coa?gl=${s.GL_id}`} className="link">{s.GL_name}</Link></td>}
                <td className={`num whitespace-nowrap ${isGroup ? 'font-semibold' : ''}`} title={isGroup ? 'Group total (its own entries + all sub-accounts)' : undefined}>{balText(bal)}</td>
                <td className="text-right whitespace-nowrap">
                  <Link href={`/accounts/reports/view?r=ledger&gsl=${s.GSL_code}`} className="btn btn-sm">Ledger</Link>
                  {!search && (() => {
                    const why = tools ? tools.deleteWhy(s.GSL_code) : null;
                    const sec = 'flex flex-col gap-2 py-3 border-t border-[#EAECF0] first:border-t-0 first:pt-0';
                    return (
                      <details className="relative inline-block ml-1.5">
                        <summary className="btn btn-sm list-none" aria-label={`More for ${s.GSL_code}`}>⋯ More</summary>
                        <div className="absolute right-0 z-20 mt-1 w-[26rem] max-w-[90vw] card p-4 shadow-xl text-left whitespace-normal flex flex-col">
                          <form action={renameGsl} className={sec}>
                            <b className="text-xs">Rename</b>
                            <input type="hidden" name="code" value={s.GSL_code} />
                            <input type="hidden" name="gl_id" value={s.GL_id} />
                            <div className="flex gap-2"><input name="name" className="input-sm grow" defaultValue={s.GSL_name} aria-label="Account name" /><button className="btn btn-sm btn-primary">Save</button></div>
                          </form>
                          {!s.parent_code && canSub(s.GSL_code) && (
                            <form action={addGsl} className={sec}>
                              <b className="text-xs">Add sub-account under {s.GSL_name}</b>
                              <input type="hidden" name="gl_id" value={s.GL_id} />
                              <input type="hidden" name="parent_code" value={s.GSL_code} />
                              <div className="flex gap-2"><input name="name" className="input-sm grow" required placeholder="e.g. Engineer Ali Raza" aria-label="Sub-account name" /><button className="btn btn-sm btn-primary">Add</button></div>
                              <span className="text-[11px] muted">Gets the next free code of this GL.{!isGroup && Math.abs(Number(s.bal || 0)) > 0.005 ? ` Its current balance stays on ${s.GSL_name}; new vouchers go to its sub-accounts.` : ''}</span>
                            </form>
                          )}
                          {tools && !isGroup && (
                            <form action={addOpeningBalance} className={sec}>
                              <b className="text-xs">Opening balance</b>
                              <input type="hidden" name="code" value={s.GSL_code} />
                              <input type="hidden" name="gl_id" value={s.GL_id} />
                              {tools.openings.filter((o) => o.code === s.GSL_code).map((o) => (
                                <span key={o.ref} className="text-xs rounded-lg bg-[#F6F7F9] px-2 py-1">{o.date} · {o.ref} · {Number(o.dr) ? `Dr ${Number(o.dr).toLocaleString('en-US')}` : `Cr ${Number(o.cr).toLocaleString('en-US')}`} · {o.text} <span className="muted">({o.st === 'Yes' ? 'authenticated' : 'waiting for authentication'})</span></span>
                              ))}
                              <ObFields today={tools.today} />
                              <button className="btn btn-sm btn-primary self-start">Save opening balance</button>
                            </form>
                          )}
                          {tools && (
                            <form action={deleteGsl} className={sec}>
                              <input type="hidden" name="code" value={s.GSL_code} />
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs muted">{!tools.coaDelete ? 'Delete is turned off (Project settings → Accounts).' : why ? `Cannot delete: ${why}.` : 'Never used, so it can be deleted.'}</span>
                                <button className="btn btn-sm text-[#B42318] shrink-0" disabled={!tools.coaDelete || !!why}
                                  title={!tools.coaDelete ? 'Turned off. Turn it on in Project settings → Accounts.' : why ? `Cannot delete: ${why}` : 'Delete this account'}>Delete</button>
                              </div>
                            </form>
                          )}
                        </div>
                      </details>
                    );
                  })()}
                </td>
              </tr>
            );
          })}
          {rows.length === 0 && <tr><td colSpan={5} className="text-center muted py-6">No accounts yet. Type a name above and press Add GSL.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
