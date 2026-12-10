import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { canVoucher, requireUser } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { bankAccounts, departments, isEditable, isVType } from '@/lib/accounts';
import { VOUCHER_TYPES, atLabel, money } from '@/lib/format';
import { Badge, Msg, PageHeader } from '@/components/ui';
import GslSearch from '@/components/GslSearch';
import { addVoucherItem, deleteVoucherItem, editVoucherItem, submitVoucher, updateVoucherHeader } from '../../../actions';

type Line = { chld_vch_id: number; pair_id: number; GSL_code: number; GSL: string; Description: string; Debit: number; Credit: number; Department: number | null; dept: string | null };

export default async function VoucherItems({
  params,
  searchParams,
}: {
  params: Promise<{ type: string; id: string }>;
  searchParams: Promise<{ err?: string; ok?: string; bank?: string }>;
}) {
  const user = await requireUser();
  const { type, id: idStr } = await params;
  const sp = await searchParams;
  const id = Number(idStr);
  if (!isVType(type) || !id) notFound();
  const v = await one<{ mas_vch_id: number; vchr_type: string; RefNo: string; VoucherDate: string; BookNo: string | null; Payee: string | null; A_T: string | null; UserName: string; Source: string }>(
    'SELECT * FROM fin_vch_mas WHERE mas_vch_id = ?',
    [id],
  );
  if (!v) notFound();
  if (v.vchr_type !== type) redirect(`/accounts/voucher/${v.vchr_type}/${id}`);
  if (!canVoucher(user, type)) redirect('/no-access');
  const editable = isEditable(v.A_T);
  const [lines, depts, banks, gsls, lastReason] = await Promise.all([
    q<Line>(
      'SELECT c.*, d.Department AS dept FROM fin_vch_chld c LEFT JOIN fin_dept d ON d.Code = c.Department WHERE c.mas_vch_id = ? ORDER BY c.chld_vch_id',
      [id],
    ),
    departments(),
    type === 'BPV' || type === 'BRV' ? bankAccounts() : Promise.resolve([]),
    q<{ code: number; name: string; gl: string }>('SELECT s.GSL_code AS code, s.GSL_name AS name, g.GL_name AS gl FROM fin_gsl s JOIN fin_gl g ON g.GL_id = s.GL_id ORDER BY s.GSL_code'),
    v.A_T === 'Reopened' ? one<{ request_reason: string; who_requested: string }>('SELECT request_reason, who_requested FROM fin_vch_mas_edit WHERE mas_vch_id = ? ORDER BY request_id DESC LIMIT 1', [id]) : Promise.resolve(null),
  ]);
  const td = lines.reduce((a, l) => a + Number(l.Debit), 0);
  const tc = lines.reduce((a, l) => a + Number(l.Credit), 0);
  const balanced = Math.abs(td - tc) < 0.01;
  const selectedBank = Number(sp.bank || 0) || banks[0]?.GSL_code;
  const firstOfPair = new Set<number>();
  const isBankType = type === 'BPV' || type === 'BRV';

  return (
    <>
      <PageHeader
        title={VOUCHER_TYPES[type]}
        sub={<>Serial No. <b>{v.mas_vch_id}</b> · Voucher No. <b>{v.RefNo}</b> · by {v.UserName} {v.Source !== 'MANUAL' && <>· made by system ({v.Source.toLowerCase()})</>}</>}
      >
        <Badge s={atLabel(v.A_T)} label={atLabel(v.A_T)} />
        <Link href={`/print/voucher/${id}`} className="btn btn-sm" target="_blank">Print</Link>
      </PageHeader>
      <Msg sp={sp} />
      {lastReason && <div className="rounded-xl bg-[#E0EAFF] text-[#3538CD] px-4 py-3 text-sm"><b>Reopened by {lastReason.who_requested}:</b> {lastReason.request_reason}</div>}
      {v.A_T === 'Cancel' && <div className="alert-err">The authenticator sent this voucher back. Correct it and submit again.</div>}
      {!editable && <div className="alert-ok">This voucher is {atLabel(v.A_T).toLowerCase()} and closed for editing. To change it, use ReOpen in Search.</div>}

      {editable && (
        <form action={updateVoucherHeader} className="card-pad flex flex-wrap gap-3 items-end">
          <input type="hidden" name="id" value={id} />
          <label className="label basis-40 grow">Voucher Date<input type="date" name="voucher_date" className="input" defaultValue={v.VoucherDate} required /></label>
          <label className="label basis-40 grow">{type === 'CPV' || type === 'CRV' ? 'Cash Book #' : 'Book #'}<input name="book_no" className="input" defaultValue={v.BookNo || ''} /></label>
          <label className="label basis-64 grow-[2]">{type === 'CRV' || type === 'BRV' ? 'Received from' : 'Payee'}<input name="payee" className="input" defaultValue={v.Payee || ''} /></label>
          <button className="btn">Save details</button>
        </form>
      )}

      {editable && (
        <form key={lines.length} action={addVoucherItem} className="card-pad flex flex-col gap-4">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="page_type" value={type} />
          <h2>Add item</h2>
          <div className="grid md:grid-cols-2 gap-4">
            <label className="label">Payee<input name="payee" className="input" defaultValue={v.Payee || ''} placeholder="Payee" /></label>
            {isBankType && (
              <label className="label">Bank
                <select name="bank" className="input" defaultValue={selectedBank} required>
                  {banks.map((b) => <option key={b.GSL_code} value={b.GSL_code}>{b.GSL_code} · {b.GSL_name}</option>)}
                </select>
              </label>
            )}
          </div>
          {isBankType && banks.length === 0 && <div className="alert-err">No bank accounts yet. Add one under GL “BANK” (2000000–2000999) in Charts of Accounts.</div>}
          <div className="label">Search GSL<GslSearch options={gsls} autoFocus /></div>
          <label className="label">Description<input name="description" className="input" required placeholder="Description" /></label>
          <div className="flex flex-wrap gap-4 items-end">
            <label className="label basis-48 grow">Department
              <select name="department" className="input" defaultValue=""><option value="">Auto (from the account’s GL)</option>{depts.map((d) => <option key={d.Code} value={d.Code}>{d.Department}</option>)}</select>
            </label>
            <label className="label basis-40 grow">Amount<input name="amount" className="input" inputMode="decimal" required /></label>
            {type === 'JV' && (
              <fieldset className="flex rounded-[10px] border border-[#D0D5DD] overflow-hidden h-11">
                <legend className="sr-only">Debit or Credit</legend>
                <label className="flex items-center gap-2 px-4 text-sm font-semibold cursor-pointer has-[:checked]:bg-brand has-[:checked]:text-white"><input type="radio" name="side" value="Debit" defaultChecked className="sr-only" />Debit</label>
                <label className="flex items-center gap-2 px-4 text-sm font-semibold cursor-pointer border-l border-[#D0D5DD] has-[:checked]:bg-brand has-[:checked]:text-white"><input type="radio" name="side" value="Credit" className="sr-only" />Credit</label>
              </fieldset>
            )}
            <button className="btn btn-primary">+ Add item</button>
          </div>
          <p className="text-xs muted">
            {type === 'CPV' && 'Each item: Debit the account, Credit Cash in Hand automatically.'}
            {type === 'CRV' && 'Each item: Credit the account, Debit Cash in Hand automatically.'}
            {type === 'BPV' && 'Each item: Debit the account, Credit the selected bank automatically.'}
            {type === 'BRV' && 'Each item: Credit the account, Debit the selected bank automatically.'}
            {type === 'JV' && 'Add each line as Debit or Credit. Total Debit must equal total Credit.'}
          </p>
        </form>
      )}

      <section className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="tbl min-w-[760px]">
            <thead><tr><th>Dept</th><th>A/C</th><th>Description</th><th className="num">Debit</th><th className="num">Credit</th>{editable && <th></th>}</tr></thead>
            <tbody>
              {lines.map((l) => {
                const first = !firstOfPair.has(l.pair_id);
                firstOfPair.add(l.pair_id);
                const amt = Number(l.Debit) || Number(l.Credit);
                return (
                  <tr key={l.chld_vch_id} className={!balanced ? 'bg-[#FFFBEB]' : ''}>
                    <td>{l.dept || '—'}</td>
                    <td><span className="tabular-nums font-semibold">{l.GSL_code}</span> · {l.GSL}</td>
                    <td>{l.Description}</td>
                    <td className="num">{Number(l.Debit) ? money(l.Debit, { rs: false }) : ''}</td>
                    <td className="num">{Number(l.Credit) ? money(l.Credit, { rs: false }) : ''}</td>
                    {editable && (
                      <td className="whitespace-nowrap">
                        {first && (
                          <div className="flex gap-1.5 items-start">
                            <details className="relative">
                              <summary className="btn btn-sm list-none">Edit</summary>
                              <form action={editVoucherItem} className="absolute right-0 z-10 mt-1 w-80 card p-4 flex flex-col gap-3 shadow-lg">
                                <input type="hidden" name="id" value={id} />
                                <input type="hidden" name="pair" value={l.pair_id} />
                                <label className="label">Description<input name="description" className="input" defaultValue={l.Description} required /></label>
                                <label className="label">Department
                                  <select name="department" className="input" defaultValue={l.Department ?? ''}><option value="">Auto (from the account’s GL)</option>{depts.map((d) => <option key={d.Code} value={d.Code}>{d.Department}</option>)}{l.Department && l.dept && !depts.some((d) => d.Code === l.Department) && <option value={l.Department}>{l.dept} (switched off)</option>}</select>
                                </label>
                                <label className="label">Amount<input name="amount" className="input" defaultValue={amt} inputMode="decimal" required /></label>
                                {type === 'JV' && (
                                  <label className="label">Side<select name="side" className="input" defaultValue={Number(l.Debit) ? 'Debit' : 'Credit'}><option>Debit</option><option>Credit</option></select></label>
                                )}
                                <button className="btn btn-primary btn-sm">Save</button>
                              </form>
                            </details>
                            <form action={deleteVoucherItem}>
                              <input type="hidden" name="id" value={id} />
                              <input type="hidden" name="pair" value={l.pair_id} />
                              <button className="btn btn-sm btn-danger" aria-label="Delete item">Delete</button>
                            </form>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
              {lines.length === 0 && <tr><td colSpan={6} className="text-center muted py-8">No items yet. Add the first item above.</td></tr>}
            </tbody>
            <tfoot>
              <tr className="font-bold border-t-2 border-[#101828]">
                <td colSpan={3} className="px-3 py-3">Total</td>
                <td className="num px-3">{money(td, { rs: false })}</td>
                <td className="num px-3">{money(tc, { rs: false })}</td>
                {editable && <td></td>}
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {editable && (
        <div className="flex flex-wrap gap-3 items-center">
          <div className={`rounded-xl px-4 py-3 text-sm font-bold ${balanced && lines.length >= 2 ? 'bg-[#D1FADF] text-[#05603A]' : 'bg-[#FEE4E2] text-[#B42318]'}`}>
            {lines.length < 2 ? 'Add at least 2 lines' : balanced ? `Balanced · Debit = Credit = ${money(td)}` : `Not balanced · difference ${money(Math.abs(td - tc))}`}
          </div>
          <form action={submitVoucher}>
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="from" value="items" />
            <input type="hidden" name="page_type" value={type} />
            <button className="btn btn-primary" disabled={!balanced || lines.length < 2}>Submit for authentication</button>
          </form>
          <Link href="/accounts/pending" className="btn">Save as pending</Link>
        </div>
      )}
    </>
  );
}
