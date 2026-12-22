import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, requireUser } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { bankAccounts } from '@/lib/accounts';
import { PAYMENT_MODES, fdate, money, todayIso } from '@/lib/format';
import { instStatus, type BookingRow, type InstRow } from '@/lib/society';
import { possessionInfo } from '@/lib/files';
import MoneyOutForm from '@/components/MoneyOutForm';
import EntryBox from '@/components/EntryBox';
import { syncBookingFromLedger } from '@/lib/filesync';
import GslSearch from '@/components/GslSearch';
import { createFileAccount, linkFileAccount, possessionAction, refundAction, reversePaymentAction, saveBookingNotes } from '../file-actions';
import { accountOptions, cashCode, suggestSale } from '@/lib/suggest-server';
import { Badge, Msg, PageHeader } from '@/components/ui';
import PaymentForm from '@/components/PaymentForm';
import FileAccountPrompt from '@/components/FileAccountPrompt';
import { approveBookingAction, receivePaymentAction, rejectBookingAction } from '../actions';

export default async function BookingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; ok?: string }> }) {
  const user = await requireUser('customers.view');
  const id = Number((await params).id);
  const sp = await searchParams;
  await syncBookingFromLedger(id, user.username); // vouchers made directly in Accounts on this file's account
  const b = await one<BookingRow & { company_id: number | null; company_pct: number; executive_id: number | null; executive_pct: number; commission_posted: number; cancel_reason: string | null; cancel_paid: number; cancel_deduction: number; refund_due: number; cancelled_by_name: string | null; cancelled_at: string | null; possession_stage: string; possession_letter_date: string | null; possession_handover_date: string | null; gsl_code: number | null; sale_voucher_id: number | null; cancel_voucher_id: number | null; cust: string; father: string | null; cnic: string; phone1: string | null; plot_no: string; street: string | null; type: string; block: string; phase: string; cat: string; feature: string | null }>(
    `SELECT b.*, cu.name AS cust, cu.father_name AS father, cu.cnic, cu.phone1, p.plot_no, p.street, p.type, bl.name AS block, bl.phase, pc.name AS cat, f.name AS feature
       FROM bookings b JOIN customers cu ON cu.id = b.customer_id JOIN plots p ON p.id = b.plot_id JOIN blocks bl ON bl.id = p.block_id
       JOIN plot_categories pc ON pc.id = p.category_id LEFT JOIN plot_features f ON f.id = p.feature_id WHERE b.id = ?`,
    [id],
  );
  if (!b) notFound();
  const [insts, pays, banks] = await Promise.all([
    q<InstRow>('SELECT * FROM installments WHERE booking_id = ? ORDER BY seq', [id]),
    q<{ id: number; receipt_no: number; date: string; amount: number; mode: string; on_account: string; is_registration_fee: number; received_by_name: string; RefNo: string | null; voucher_id: number | null; A_T: string | null; adj_description: string | null; from_voucher: number; reverses_id: number | null; reverse_reason: string | null }>(
      'SELECT p.*, m.RefNo, m.A_T FROM payments p LEFT JOIN fin_vch_mas m ON m.mas_vch_id = p.voucher_id WHERE p.booking_id = ? ORDER BY p.id DESC',
      [id],
    ),
    bankAccounts(),
  ]);
  const [agents, comms, transfers, refunds, earlier, poss] = await Promise.all([
    q<{ id: number; name: string; type: string }>('SELECT id, name, type FROM agents WHERE id IN (?, ?)', [b.company_id ?? 0, b.executive_id ?? 0]),
    q<{ agent_id: number; amount: number; pct: number; earned_at: string; reversed: number }>('SELECT agent_id, amount, pct, earned_at, reversed FROM commissions WHERE booking_id = ?', [id]),
    q<{ id: number; date: string; from_name: string; to_name: string; balance_moved: number; fee: number; fee_paid_by: string; from_gsl_code: number | null; from_gsl_name: string | null }>(
      'SELECT t.*, f.name AS from_name, tt.name AS to_name, g.GSL_name AS from_gsl_name FROM booking_transfers t JOIN customers f ON f.id = t.from_customer_id JOIN customers tt ON tt.id = t.to_customer_id LEFT JOIN fin_gsl g ON g.GSL_code = t.from_gsl_code WHERE t.booking_id = ? ORDER BY t.id', [id]),
    q<{ id: number; date: string; amount: number; mode: string; voucher_id: number | null; RefNo: string | null }>('SELECT r.*, m.RefNo FROM refunds r LEFT JOIN fin_vch_mas m ON m.mas_vch_id = r.voucher_id WHERE r.booking_id = ? ORDER BY r.id', [id]),
    q<{ id: number; reg_no: string; cust: string }>("SELECT b2.id, b2.reg_no, cu.name AS cust FROM bookings b2 JOIN customers cu ON cu.id = b2.customer_id WHERE b2.plot_id = ? AND b2.id < ? AND b2.status = 'CANCELLED' ORDER BY b2.id", [b.plot_id, id]),
    possessionInfo(id),
  ]);
  const [accounts, cash, gls, saleSug, fileAcc, commOpen] = await Promise.all([
    accountOptions(), cashCode(),
    q<{ GL_id: number; GL_name: string; rang_start: number }>('SELECT GL_id, GL_name, rang_start FROM fin_gl ORDER BY rang_start = 3100000 DESC, rang_start'),
    suggestSale(id),
    b.gsl_code ? one<{ GSL_name: string }>('SELECT GSL_name FROM fin_gsl WHERE GSL_code = ?', [b.gsl_code]) : Promise.resolve(null),
    one<{ c: number }>('SELECT COUNT(*) AS c FROM commissions WHERE booking_id = ? AND reversed = 0 AND voucher_id IS NULL', [id]),
  ]);
  const vu = can(user, 'acc.vouchers');
  const postLink = (kind: string, rid: number) => `/entries?kind=${kind}&id=${rid}&back=${encodeURIComponent(`/bookings/${id}`)}`;
  const refunded = refunds.reduce((t, r) => t + Number(r.amount), 0);
  const refundLeft = Math.round((Number(b.refund_due) - refunded) * 100) / 100;
  const agentRow = (aid: number | null, pct: number, label: string) => {
    if (!aid) return null;
    const a = agents.find((x) => x.id === aid);
    const c = comms.find((x) => x.agent_id === aid);
    return (
      <div className="flex justify-between gap-3 text-sm">
        <span><span className="muted">{label}</span> <Link href={`/agents/${aid}`} className="link">{a?.name}</Link> · {Number(pct)}%</span>
        <span>{c ? (c.reversed ? <span className="badge b-red">Reversed</span> : <><b>{money(c.amount)}</b> <span className="text-xs muted">earned {fdate(c.earned_at)}</span></>) : <span className="badge b-gray">Waiting for down payment</span>}</span>
      </div>
    );
  };
  const paidPlan = insts.reduce((t, i) => t + Number(i.paid_amount), 0);
  const waiting = b.gsl_code ? await q<{ mas_vch_id: number; RefNo: string; A_T: string | null; net: number }>(
    `SELECT m.mas_vch_id, m.RefNo, m.A_T, SUM(CASE WHEN c.GSL_code = ? THEN c.Credit - c.Debit ELSE 0 END) AS net
       FROM fin_vch_mas m JOIN fin_vch_chld c ON c.mas_vch_id = m.mas_vch_id
      WHERE m.Source = 'MANUAL' AND (m.A_T IS NULL OR m.A_T IN ('Forward', 'Reopened', 'Cancel'))
        AND m.mas_vch_id IN (SELECT mas_vch_id FROM fin_vch_chld WHERE GSL_code = ?)
      GROUP BY m.mas_vch_id HAVING ABS(net) > 0.009`, [b.gsl_code, b.gsl_code]) : [];
  const regPaid = pays.filter((p) => p.is_registration_fee).reduce((t, p) => t + Number(p.amount), 0);
  const balance = Number(b.total_price) - paidPlan;
  const overdue = insts.filter((i) => instStatus(i) === 'Overdue');
  const overdueAmt = overdue.reduce((t, i) => t + Number(i.amount) - Number(i.paid_amount), 0);
  const open = insts.filter((i) => Number(i.amount) - Number(i.paid_amount) > 0.009);
  const back = `/bookings/${id}`;

  const canReverse = can(user, 'payments.reverse');
  const canNotes = can(user, 'bookings.create') || can(user, 'customers.edit');
  const pics = await q<{ kind: string; v: string }>("SELECT kind, DATE_FORMAT(updated_at, '%Y%m%d%H%i%s') AS v FROM customer_photos WHERE customer_id = ?", [b.customer_id]);
  const pPhoto = pics.find((x) => x.kind === 'PHOTO'), pCnic = pics.find((x) => x.kind === 'CNIC');
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 -mb-2">
        {pPhoto && <img src={`/photo/customer/${b.customer_id}?v=${pPhoto.v}`} alt="Profile picture" className="w-[52px] h-[62px] rounded-lg object-cover border border-[#D0D5DD]" />}
        {pCnic && <img src={`/photo/customer/${b.customer_id}?kind=cnic&v=${pCnic.v}`} alt="CNIC picture" className="w-[96px] h-[62px] rounded-lg object-contain bg-white border border-[#D0D5DD]" />}
        {can(user, 'customers.edit') && <Link href={`/customers/${b.customer_id}#pictures`} className="link text-sm">{pPhoto || pCnic ? 'Change pictures' : 'Add profile & CNIC pictures'}</Link>}
      </div>
      <PageHeader title={`${b.cust} · ${b.reg_no}`} sub={<>S/o {b.father || '—'} · CNIC {b.cnic} · {b.phone1}</>} back={{ href: `/customers/${b.customer_id}`, label: 'Customer file' }}>
        <Badge s={b.status} label={b.status === 'PENDING' ? 'Awaiting approval' : undefined} />
        {can(user, 'customers.edit') && <Link href={`/customers/${b.customer_id}?edit=1`} className="btn btn-sm">Edit customer</Link>}
        <Link href={`/print/application/${id}`} target="_blank" className="btn btn-sm">Application</Link>
        <Link href={`/print/membership/${id}`} target="_blank" className="btn btn-sm">Membership</Link>
        <Link href={`/print/oath/${id}`} target="_blank" className="btn btn-sm">Oath</Link>
        <Link href={`/print/plan/${id}`} target="_blank" className="btn btn-sm">Payment plan</Link>
        <Link href={`/print/statement/${id}`} target="_blank" className="btn btn-sm">Statement</Link>
        <Link href={`/print/statement/${id}?wa=1`} target="_blank" className="btn btn-sm text-[#128C4A]" title="Send the account statement (or any document) to the customer on WhatsApp">WhatsApp</Link>
        {b.status === 'APPROVED' && (can(user, 'files.transfer') || can(user, 'bookings.price')) && <Link href={`/bookings/${id}/plan`} className="btn btn-sm">Change plan</Link>}
        {b.status === 'APPROVED' && can(user, 'files.transfer') && <Link href={`/bookings/${id}/transfer`} className="btn btn-sm">Transfer file</Link>}
        {b.status === 'APPROVED' && can(user, 'files.cancel') && <Link href={`/bookings/${id}/cancel`} className="btn btn-sm btn-danger">Cancel file</Link>}
      </PageHeader>
      <Msg sp={sp} />

      {b.status === 'PENDING' && can(user, 'bookings.approve') && (
        <form action={approveBookingAction} className="rounded-2xl border-2 border-gold bg-[#FFFBEB] p-4 flex flex-wrap gap-3 items-end">
          <input type="hidden" name="id" value={id} />
          <div className="basis-full text-sm"><b>Waiting for approval.</b> Created by {b.created_by_name} on {fdate(b.created_at)}. Approving allots the plot. A sale entry is optional.</div>
          <div className="basis-full"><EntryBox suggestion={saleSug} accounts={accounts} canEdit={vu} defaultPost={false} note="Optional sale entry. Most societies keep receipts in the file account and pass the sale later." /></div>
          <label className="label grow basis-64">Note (optional)<input name="note" className="input" /></label>
          <button className="btn btn-primary">Approve &amp; allot plot</button>
          <button formAction={rejectBookingAction} className="btn btn-danger">Reject</button>
        </form>
      )}
      {b.decision_note && <div className="text-sm muted">Decision note by {b.approved_by_name}: {b.decision_note}</div>}

      {earlier.length > 0 && <div className="text-sm rounded-xl bg-[#E0EAFF] text-[#3538CD] px-4 py-2.5"><b>Resale.</b> This plot was sold before: {earlier.map((e, i) => <span key={e.id}>{i ? ', ' : ''}<Link href={`/bookings/${e.id}`} className="underline">{e.reg_no}</Link> ({e.cust}, cancelled)</span>)}.</div>}

      {b.status === 'CANCELLED' && b.cancelled_at && (
        <div className="flex flex-wrap gap-5 items-start">
          <section className="card-pad basis-[420px] grow border-2 !border-[#FECDCA] flex flex-col gap-2 text-sm">
            <h2 className="text-[#B42318]">File cancelled on {fdate(b.cancelled_at)} by {b.cancelled_by_name}</h2>
            <p>{b.cancel_reason}</p>
            <div className="rounded-xl bg-[#F6F7F9] p-3 flex flex-col gap-1">
              <div className="flex justify-between"><span>Paid by customer</span><b>{money(b.cancel_paid)}</b></div>
              <div className="flex justify-between"><span>Deduction kept</span><b>{money(b.cancel_deduction)}</b></div>
              <div className="flex justify-between"><span>Refund due</span><b>{money(b.refund_due)}</b></div>
              <div className="flex justify-between"><span>Refunded</span><b className="text-[#05603A]">{money(refunded)}</b></div>
              <div className="flex justify-between border-t border-[#E4E7EC] pt-1"><span>Left to refund</span><b>{money(refundLeft)}</b></div>
            </div>
            {refunds.map((r) => <div key={r.id} className="flex justify-between"><span>{fdate(r.date)} · {PAYMENT_MODES[r.mode]} · {money(r.amount)}</span>{r.voucher_id ? <Link href={`/print/voucher/${r.voucher_id}`} target="_blank" className="link">{r.RefNo}</Link> : vu ? <Link href={postLink('refund', r.id)} className="link">Post entry</Link> : <span className="badge b-amber">Not posted</span>}</div>)}
            {!b.cancel_voucher_id && <div className="flex justify-between items-center border-t border-[#E4E7EC] pt-2"><span className="muted">Cancellation entry not posted</span>{vu && <Link href={postLink('cancel', id)} className="link">Post entry</Link>}</div>}
          </section>
          {refundLeft > 0.009 && can(user, 'refunds.pay') && (
            <section className="card-pad basis-[360px] grow flex flex-col gap-3">
              <h2>Pay refund</h2>
              <MoneyOutForm key={`${refunds.length}-${b.gsl_code}`} action={refundAction} hidden={{ booking_id: id }} defaultAmount={refundLeft} toCode={b.gsl_code} cashCode={cash}
                banks={banks.map((x) => ({ code: x.GSL_code, name: x.GSL_name }))} accounts={accounts} canEdit={vu} label={`Refund · ${b.reg_no} cancelled`} submit="Pay refund" />
            </section>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="card-pad !p-4"><div className="text-[13px] muted">Plot</div><div className="text-lg font-bold">{b.plot_no} · {b.block}</div><div className="text-xs muted">{b.cat} · {b.type === 'COMMERCIAL' ? 'Commercial' : 'Residential'} · {b.feature || 'Standard'}</div></div>
        <div className="card-pad !p-4"><div className="text-[13px] muted">Total price</div><div className="text-lg font-bold">{money(b.total_price)}</div><div className="text-xs muted">{b.duration_months} months from {fdate(b.start_date)}</div></div>
        <div className="card-pad !p-4"><div className="text-[13px] muted">Paid</div><div className="text-lg font-bold text-[#05603A]">{money(paidPlan)}</div><div className="text-xs muted">{Number(b.total_price) ? Math.round((paidPlan / Number(b.total_price)) * 100) : 0}% · reg. fee {money(regPaid)} of {money(b.registration_fee)}</div></div>
        <div className="card-pad !p-4"><div className="text-[13px] muted">Balance</div><div className="text-lg font-bold">{['CANCELLED', 'REJECTED'].includes(b.status) ? 'Closed' : money(balance)}</div><div className={`text-xs ${overdue.length ? 'text-[#B42318] font-semibold' : 'muted'}`}>{overdue.length ? `${overdue.length} overdue · ${money(overdueAmt)}` : 'Nothing overdue'}</div></div>
      </div>

      <div className="flex flex-wrap gap-5 items-start">
        <section className="card basis-[520px] grow-[2] min-w-0 overflow-hidden">
          <div className="p-4 flex justify-between"><h2>Payment schedule</h2><span className="text-xs muted">Price {money(b.plot_price)} + feature {money(b.feature_charge)} − discount {money(b.discount)} + development {money(b.development_charges)}</span></div>
          <div className="overflow-x-auto">
            <table className="tbl min-w-[560px]">
              <thead><tr><th>#</th><th>Due</th><th>Description</th><th className="num">Amount</th><th className="num">Paid</th><th>Status</th></tr></thead>
              <tbody>
                {insts.map((i) => {
                  const s = ['CANCELLED', 'REJECTED'].includes(b.status) && Number(i.paid_amount) < Number(i.amount) ? 'Cancelled' : instStatus(i);
                  return <tr key={i.id}><td className="muted">{i.seq}</td><td>{fdate(i.due_date)}</td><td>{i.description}</td><td className="num">{money(i.amount, { rs: false })}</td><td className="num">{Number(i.paid_amount) ? money(i.paid_amount, { rs: false }) : ''}</td><td><Badge s={s} label={s} /></td></tr>;
                })}
              </tbody>
            </table>
          </div>
        </section>

        {can(user, 'payments.receive') && ['PENDING', 'APPROVED'].includes(b.status) && (
          <section className="card-pad basis-[460px] grow min-w-0 border-2 !border-brand">
            <h2 className="mb-3">Receive payment</h2>
            {!b.gsl_code && (
              <div className="mb-4">
                <FileAccountPrompt bookingId={id} back={`/bookings/${id}`}
                  title="First create or link this customer's account (GSL)"
                  why={`Payments are posted to the file's account in Accounts. Without it, ${b.cust}'s payments cannot go to the ledger.`}
                  defaultName={`${b.reg_no} · Plot ${b.plot_no} ${b.block} · ${b.cust}`}
                  accounts={accounts} gls={gls} canLink={vu} canCreate={can(user, 'acc.coa')} />
              </div>
            )}
            <PaymentForm
              key={`${b.status}-${pays.length}-${b.gsl_code}`}
              action={receivePaymentAction}
              bookingId={id}
              back={back}
              approved={b.status === 'APPROVED'}
              insts={open.map((i) => ({ id: i.id, description: i.description, due: fdate(i.due_date), left: Math.round((Number(i.amount) - Number(i.paid_amount)) * 100) / 100, overdue: instStatus(i) === 'Overdue' }))}
              banks={banks.map((x) => ({ code: x.GSL_code, name: x.GSL_name }))}
              regFeeLeft={Math.max(0, Number(b.registration_fee) - regPaid)}
              regNo={b.reg_no} fileCode={b.gsl_code} cashCode={cash} accounts={accounts} canEdit={vu}
            />
          </section>
        )}
      </div>

      <div className="flex flex-wrap gap-5 items-start">
        <section className="card-pad basis-[300px] grow flex flex-col gap-2.5 text-sm">
          <h2>File account (Accounts)</h2>
          {b.gsl_code ? (
            <div className="flex justify-between gap-2"><span><b className="tabular-nums">{b.gsl_code}</b> · {fileAcc?.GSL_name}</span><Link href={`/accounts/reports/view?r=ledger&gsl=${b.gsl_code}&from=2000-01-01`} className="link whitespace-nowrap">Ledger</Link></div>
          ) : <p className="text-[#B42318] font-semibold">Not linked to an account yet. <a href="#file-account" className="link">Create or link GSL</a></p>}
          {transfers.some((t) => t.from_gsl_code) && (
            <div className="flex flex-col gap-1 border-t border-[#EAECF0] pt-2">
              <span className="text-xs muted">Previous owners’ accounts (kept as history)</span>
              {transfers.filter((t) => t.from_gsl_code).map((t) => (
                <div key={t.id} className="flex justify-between gap-2"><span><b className="tabular-nums">{t.from_gsl_code}</b> · {t.from_gsl_name || t.from_name} <span className="muted text-xs">· until {fdate(t.date)}</span></span><Link href={`/accounts/reports/view?r=ledger&gsl=${t.from_gsl_code}&from=2000-01-01`} className="link whitespace-nowrap">Ledger</Link></div>
              ))}
            </div>
          )}
          {waiting.length > 0 && (
            <div className="rounded-xl bg-[#FFFAEB] border border-[#FEDF89] px-3 py-2 text-xs">
              <b>Made in Accounts, not counted yet:</b>
              {waiting.map((w) => <div key={w.mas_vch_id}><Link href={`/print/voucher/${w.mas_vch_id}`} target="_blank" className="link">{w.RefNo}</Link> · Rs {Math.abs(Number(w.net)).toLocaleString('en-US')} {Number(w.net) > 0 ? 'received' : 'paid back'} · {w.A_T === 'Forward' ? 'waiting for authentication' : 'not submitted yet'}</div>)}
              <div className="muted mt-1">It updates the payment schedule as soon as it is authenticated.</div>
            </div>
          )}
          {b.status === 'APPROVED' && !b.sale_voucher_id && vu && <Link href={postLink('sale', id)} className="link">Post sale entry (optional)</Link>}
          {Number(commOpen?.c) > 0 && (vu ? <Link href={postLink('commission', id)} className="link">Post commission entry</Link> : <span className="badge b-amber self-start">Commission entry not posted</span>)}
          {vu && (
            <details>
              <summary className="link cursor-pointer">{b.gsl_code ? 'Change account' : 'Link or create account'}</summary>
              <form action={linkFileAccount} className="flex flex-col gap-2 mt-2">
                <input type="hidden" name="id" value={id} />
                <div className="label">Existing account<GslSearch options={accounts} name="gsl_code" /></div>
                <button className="btn btn-sm self-start">Link</button>
              </form>
              {can(user, 'acc.coa') && (
                <form action={createFileAccount} className="flex flex-col gap-2 mt-3 pt-3 border-t border-[#E4E7EC]">
                  <input type="hidden" name="id" value={id} />
                  <span className="font-semibold">Or create a new account (GSL)</span>
                  <label className="label">Under GL<select name="gl_id" className="input">{gls.map((g) => <option key={g.GL_id} value={g.GL_id}>{g.rang_start} · {g.GL_name}</option>)}</select></label>
                  <label className="label">Account name<input name="name" className="input" defaultValue={`${b.reg_no} · Plot ${b.plot_no} ${b.block} · ${b.cust}`} /></label>
                  <button className="btn btn-sm self-start">Create &amp; link</button>
                </form>
              )}
            </details>
          )}
        </section>
        <section className="card-pad basis-[300px] grow flex flex-col gap-2.5">
          <h2>Sold by</h2>
          {agentRow(b.company_id, b.company_pct, 'Company')}
          {agentRow(b.executive_id, b.executive_pct, 'Executive')}
          {!b.company_id && !b.executive_id && <p className="text-sm muted">Direct sale · no commission</p>}
        </section>
        <section id="notes" className="card-pad basis-[300px] grow flex flex-col gap-2.5 text-sm">
          <h2>Notes</h2>
          {canNotes ? (
            <form action={saveBookingNotes} className="flex flex-col gap-2">
              <input type="hidden" name="id" value={id} />
              <textarea name="notes" className="input min-h-[84px] py-2" maxLength={500} defaultValue={b.notes || ''} placeholder="No notes yet. Type here and save." aria-label="Booking notes" />
              <button className="btn btn-sm self-start">Save notes</button>
            </form>
          ) : b.notes ? <p className="whitespace-pre-wrap">{b.notes}</p> : <p className="muted">No notes.</p>}
        </section>
        {b.status === 'APPROVED' && (
          <section className="card-pad basis-[300px] grow flex flex-col gap-2.5 text-sm">
            <div className="flex justify-between items-center"><h2>Possession</h2>
              <span className={`badge ${b.possession_stage === 'HANDED_OVER' ? 'b-green' : b.possession_stage === 'LETTER_ISSUED' ? 'b-blue' : poss.eligible ? 'b-amber' : 'b-gray'}`}>
                {b.possession_stage === 'HANDED_OVER' ? 'Handed over' : b.possession_stage === 'LETTER_ISSUED' ? 'Letter issued' : poss.eligible ? 'Eligible' : 'Not eligible'}
              </span>
            </div>
            {!poss.eligible && <p className="muted">Eligible when everything is paid, including the possession fee. Still due: <b>{money(poss.left)}</b></p>}
            {b.possession_letter_date && <div className="flex justify-between"><span className="muted">Letter issued</span><span>{fdate(b.possession_letter_date)} · <Link href={`/print/possession/${id}`} target="_blank" className="link">Print</Link></span></div>}
            {b.possession_handover_date && <div className="flex justify-between"><span className="muted">Handed over</span><span>{fdate(b.possession_handover_date)}</span></div>}
            {poss.eligible && b.possession_stage !== 'HANDED_OVER' && can(user, 'possession.manage') && (
              <form action={possessionAction} className="flex flex-wrap gap-2 items-end">
                <input type="hidden" name="id" value={id} />
                <input type="hidden" name="stage" value={b.possession_stage === 'NONE' ? 'LETTER_ISSUED' : 'HANDED_OVER'} />
                <label className="label grow">Date<input type="date" name="date" className="input" defaultValue={todayIso()} /></label>
                <button className="btn btn-primary">{b.possession_stage === 'NONE' ? 'Issue possession letter' : 'Mark handed over'}</button>
              </form>
            )}
          </section>
        )}
        {transfers.length > 0 && (
          <section className="card-pad basis-[300px] grow flex flex-col gap-2 text-sm">
            <h2>Transfer history</h2>
            {transfers.map((t) => (
              <div key={t.id} className="flex justify-between gap-3">
                <span>{fdate(t.date)} · {t.from_name} → <b>{t.to_name}</b><div className="text-xs muted">balance moved {money(t.balance_moved)} · fee {money(t.fee)} ({t.fee_paid_by.toLowerCase()})</div></span>
                <Link href={`/print/transfer/${t.id}`} target="_blank" className="link whitespace-nowrap">Letter</Link>
              </div>
            ))}
          </section>
        )}
      </div>

      <section className="card overflow-hidden">
        <div className="p-4"><h2>Receipts</h2></div>
        <div className="overflow-x-auto">
          <table className="tbl min-w-[720px]">
            <thead><tr><th>Receipt #</th><th>Date</th><th>On account of</th><th>Mode</th><th className="num">Amount</th><th>Voucher</th><th>By</th><th></th></tr></thead>
            <tbody>
              {pays.map((p) => {
                const reversedBy = pays.find((x) => x.reverses_id === p.id);
                const isRev = !!p.reverses_id;
                const rno = String(p.receipt_no).padStart(4, '0');
                const canRev = canReverse && !isRev && !reversedBy && Number(p.amount) > 0 && !p.from_voucher && ['PENDING', 'APPROVED'].includes(b.status);
                return (
                <tr key={p.id} className={reversedBy ? 'opacity-60' : ''}>
                  <td className="font-semibold">{rno}
                    {reversedBy && <div><span className="badge b-red">Reversed · {String(reversedBy.receipt_no).padStart(4, '0')}</span></div>}
                    {isRev && <div><span className="badge b-amber">Reversal</span></div>}</td><td>{fdate(p.date)}</td><td>{p.on_account}{p.adj_description && <div className="text-xs muted">{p.adj_description}</div>}</td><td>{PAYMENT_MODES[p.mode]}{p.from_voucher ? <div><span className="badge b-blue">From Accounts</span></div> : null}</td>
                  <td className={`num ${Number(p.amount) < 0 ? 'text-[#B42318]' : ''}`}>{money(p.amount)}</td><td>{p.voucher_id ? <Link href={`/print/voucher/${p.voucher_id}`} target="_blank" className="link">{p.RefNo}</Link> : isRev || reversedBy ? <span className="muted">—</span> : vu ? <Link href={postLink('payment', p.id)} className="link">Post entry</Link> : <span className="badge b-amber">Not posted</span>}{p.voucher_id && p.A_T === 'Forward' && <div className="text-xs muted">awaiting authentication</div>}{p.voucher_id && p.A_T === 'Trashed' && <div className="text-xs muted">in Deleted Logs</div>}</td><td>{p.received_by_name}</td>
                  <td className="whitespace-nowrap text-right">
                    {Number(p.amount) > 0 && !reversedBy && <Link href={`/print/receipt/${p.id}?wa=1`} target="_blank" className="btn btn-sm text-[#128C4A] mr-1.5" title="Send this receipt on WhatsApp">WhatsApp</Link>}
                    {Number(p.amount) > 0 && <Link href={`/print/receipt/${p.id}`} target="_blank" className="btn btn-sm">Print</Link>}
                    {canRev && (
                      <details className="relative inline-block ml-1.5">
                        <summary className="btn btn-sm list-none text-[#B42318]">Reverse</summary>
                        <form action={reversePaymentAction} className="absolute right-0 z-20 mt-1 w-[24rem] max-w-[90vw] card p-4 shadow-xl text-left whitespace-normal flex flex-col gap-2.5">
                          <input type="hidden" name="booking_id" value={id} />
                          <input type="hidden" name="payment_id" value={p.id} />
                          <b className="text-sm">Reverse receipt {rno} · {money(p.amount)}</b>
                          <ul className="text-xs muted list-disc pl-4 flex flex-col gap-1">
                            <li>A minus receipt cancels it, and the instalments it paid become unpaid again.</li>
                            <li>{!p.voucher_id ? 'It has no voucher, so nothing changes in Accounts.' : p.A_T === 'Yes' ? `Its voucher ${p.RefNo} is authenticated: a reversal JV (lines swapped) goes to Authenticate Vouchers.` : p.A_T === 'Trashed' ? `Its voucher ${p.RefNo} is already in Deleted Logs.` : `Its voucher ${p.RefNo} is not authenticated yet, so it moves to Deleted Logs.`}</li>
                            <li>Then receive the payment again with the right amount, account or mode.</li>
                          </ul>
                          <label className="label text-xs">Why? *<input name="reason" className="input-sm" required minLength={3} placeholder="e.g. wrong bank account picked" aria-label="Reason for reversal" /></label>
                          <button className="btn btn-sm bg-[#B42318] text-white border-[#B42318] self-start">Reverse receipt {rno}</button>
                        </form>
                      </details>
                    )}
                    {isRev && p.reverse_reason && <div className="text-xs muted whitespace-normal max-w-[14rem] ml-auto">{p.reverse_reason}</div>}
                  </td>
                </tr>
                );
              })}
              {pays.length === 0 && <tr><td colSpan={8} className="text-center muted py-6">No payments yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
