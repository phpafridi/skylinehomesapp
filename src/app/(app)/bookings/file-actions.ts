'use server';
import { audited } from '@/lib/audit';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { cancelFile, payRefund, replanBooking, reversePayment, setPossession, transferFile } from '@/lib/files';
import type { CustomRow } from '@/lib/plan';
import { can } from '@/lib/auth';
import { money, n, toIso } from '@/lib/format';
import { exec, one } from '@/lib/db';
import { logActivity } from '@/lib/project';
import { readEntry } from '@/lib/entries';
import { cashCode, fileInfo, suggestCancel, suggestRefund } from '@/lib/suggest-server';
import { receiptEntry, receiptLabel } from '@/lib/suggest';


const go = (path: string, msg: { err?: string; ok?: string }): never =>
  redirect(path + (path.includes('?') ? '&' : '?') + (msg.err ? 'err=' + encodeURIComponent(msg.err) : 'ok=' + encodeURIComponent(msg.ok!)));
const s = (fd: FormData, k: string) => String(fd.get(k) || '').trim() || null;

async function cancelFileAction__run(fd: FormData) {
  const user = await requireUser('files.cancel');
  const id = Number(fd.get('id'));
  let msg = '';
  try {
    const deduction = n(fd.get('deduction'));
    const reverse = fd.get('reverse_commission') === 'on';
    const entry = readEntry(fd, user, await suggestCancel(id, deduction, reverse));
    const r = await cancelFile({ bookingId: id, deduction, reason: String(fd.get('reason') || ''), reverseCommission: reverse, user: user.username, entry });
    msg = `File cancelled${r.refNo ? ` (entry ${r.refNo} sent to Authenticate Vouchers)` : ''}. Refund due: Rs ${r.refundDue.toLocaleString('en-US')}. The plot is available for resale.`;
  } catch (e) {
    go(`/bookings/${id}/cancel`, { err: (e as Error).message });
  }
  go(`/bookings/${id}`, { ok: msg });
}

async function refundAction__run(fd: FormData) {
  const user = await requireUser('refunds.pay');
  const id = Number(fd.get('booking_id'));
  const date = toIso(String(fd.get('date') || ''));
  if (!date) go(`/bookings/${id}`, { err: 'Enter a valid date' });
  let voucherId: number | null = null;
  try {
    const amount = n(fd.get('amount'));
    const mode = String(fd.get('mode') || 'CASH') as 'CASH';
    const bank = Number(fd.get('bank_gsl') || 0) || null;
    const f = await fileInfo(id);
    const entry = readEntry(fd, user, await suggestRefund(id, { amount, mode, bank, label: `Refund · ${f?.reg_no} cancelled` }));
    const r = await payRefund({ bookingId: id, date: date!, amount, mode, bankCode: bank, instrumentNo: s(fd, 'instrument_no'), notes: s(fd, 'notes'), user: user.username, entry });
    voucherId = r.voucherId;
  } catch (e) {
    go(`/bookings/${id}`, { err: (e as Error).message });
  }
  if (voucherId) redirect(`/print/voucher/${voucherId}`);
  go(`/bookings/${id}`, { ok: 'Refund recorded (no voucher yet – post it from the refund line)' });
}

async function transferAction__run(fd: FormData) {
  const user = await requireUser('files.transfer');
  const id = Number(fd.get('id'));
  let transferId = 0;
  const changePlan = fd.get('plan') === 'change';
  const linkBuyer = fd.get('buyer_gsl') === 'link';
  const buyerCode = linkBuyer ? Number(fd.get('buyer_gsl_code') || 0) || null : null;
  if (linkBuyer && !buyerCode) go(`/bookings/${id}/transfer`, { err: "Pick the buyer's account (GSL) from the list, or choose Create new GSL" });
  const previewCode = linkBuyer ? null : Number(fd.get('new_gsl_preview') || 0) || null;
  try {
    const fee = n(fd.get('fee'));
    const mode = String(fd.get('mode') || 'CASH') as 'CASH';
    const bank = Number(fd.get('bank_gsl') || 0) || null;
    const f = await fileInfo(id);
    // The fee is credited to the buyer's new account (shown on the form as previewCode, created on transfer)
    const suggestion = receiptEntry({ amount: fee, mode, cash: await cashCode(), bank, adj: null, file: buyerCode ?? previewCode, label: receiptLabel(f?.reg_no || '', 'transfer', mode) });
    const entry = readEntry(fd, user, suggestion);
    const r = await transferFile({
      entry: fee > 0 ? entry : { post: false, lines: [] }, previewCode, buyerCode,
      bookingId: id,
      to: { name: String(fd.get('name') || ''), fatherName: s(fd, 'father_name'), cnic: String(fd.get('cnic') || ''), phone1: s(fd, 'phone1'), address: s(fd, 'address'), kinName: s(fd, 'kin_name'), kinRelation: s(fd, 'kin_relation'), kinCnic: s(fd, 'kin_cnic') },
      fee, feePaidBy: 'BUYER', mode, // the transfer fee is always paid by the new owner
      bankCode: bank, instrumentNo: s(fd, 'instrument_no'), notes: s(fd, 'notes'), user: user.username,
    });
    transferId = r.transferId;
  } catch (e) {
    go(`/bookings/${id}/transfer`, { err: (e as Error).message });
  }
  if (changePlan && canPlan(user)) redirect(`/bookings/${id}/plan?transfer=${transferId}&ok=` + encodeURIComponent('File transferred. Now set the new plan for the buyer.'));
  redirect(`/print/transfer/${transferId}?new=1`);
}

const canPlan = (user: Parameters<typeof can>[0]) => can(user, 'files.transfer') || can(user, 'bookings.price');

async function reversePaymentAction__run(fd: FormData) {
  const user = await requireUser('payments.reverse');
  const id = Number(fd.get('booking_id'));
  const paymentId = Number(fd.get('payment_id'));
  const reason = String(fd.get('reason') || '').trim();
  const own = await one<{ id: number }>('SELECT id FROM payments WHERE id = ? AND booking_id = ?', [paymentId, id]);
  if (!own) go(`/bookings/${id}`, { err: 'Receipt not found on this file' });
  let r: Awaited<ReturnType<typeof reversePayment>> | null = null;
  try {
    r = await reversePayment({ paymentId, reason, user: user.username });
  } catch (e) {
    go(`/bookings/${id}`, { err: (e as Error).message });
  }
  go(`/bookings/${id}`, { ok: `Receipt ${r!.original} (${money(r!.amount)}) reversed by receipt ${String(r!.receiptNo).padStart(4, '0')}; ${r!.vNote}. Now receive the correct payment.` });
}
export async function reversePaymentAction(...args: Parameters<typeof reversePaymentAction__run>) {
  return audited('reversePaymentAction', reversePaymentAction__run, args);
}

async function replanAction__run(fd: FormData) {
  const user = await requireUser();
  const id = Number(fd.get('id'));
  const transfer = Number(fd.get('transfer') || 0);
  const back = `/bookings/${id}/plan${transfer ? `?transfer=${transfer}` : ''}`;
  if (!canPlan(user)) go(back, { err: 'Your role cannot change the plan' });
  let custom: CustomRow[] | null = null;
  if (fd.get('plan_mode') === 'custom') {
    try {
      const raw = JSON.parse(String(fd.get('custom_rows') || '[]'));
      if (!Array.isArray(raw) || raw.length > 360) throw new Error();
      custom = raw.map((r) => ({ kind: (['DOWN_PAYMENT', 'INSTALLMENT', 'HALF_YEARLY', 'POSSESSION'].includes(r?.kind) ? r.kind : 'INSTALLMENT') as CustomRow['kind'],
        description: String(r?.description || '').slice(0, 100), dueDate: String(r?.dueDate || ''), amount: Number(r?.amount) || 0 }));
    } catch {
      go(back, { err: 'Could not read the custom plan, please try again' });
    }
  }
  const startDate = custom ? (custom.map((r) => r.dueDate).filter(Boolean).sort()[0] || toIso(String(fd.get('start_date') || ''))) : toIso(String(fd.get('start_date') || ''));
  if (!startDate) go(back + (back.includes('?') ? '&' : '?') + 'f=start_date', { err: 'Enter a valid start date' });
  try {
    await replanBooking({ custom,
      bookingId: id, startDate: startDate!, advance: n(fd.get('advance')), months: Math.floor(n(fd.get('months'))), halfYearly: n(fd.get('half_yearly')),
      possessionFee: n(fd.get('possession_fee')), installmentOverride: n(fd.get('installment')) || null, reason: s(fd, 'reason'), user: user.username,
    });
  } catch (e) {
    go(back, { err: (e as Error).message });
  }
  if (transfer) redirect(`/print/transfer/${transfer}?new=1`);
  go(`/bookings/${id}`, { ok: 'New plan saved' });
}

async function possessionAction__run(fd: FormData) {
  const user = await requireUser('possession.manage');
  const id = Number(fd.get('id'));
  const stage = fd.get('stage') === 'HANDED_OVER' ? 'HANDED_OVER' : 'LETTER_ISSUED';
  const date = toIso(String(fd.get('date') || ''));
  if (!date) go(`/bookings/${id}`, { err: 'Enter a valid date' });
  try {
    await setPossession({ bookingId: id, stage, date: date!, notes: s(fd, 'notes'), user: user.username });
  } catch (e) {
    go(`/bookings/${id}`, { err: (e as Error).message });
  }
  if (stage === 'LETTER_ISSUED') redirect(`/print/possession/${id}`);
  go(`/bookings/${id}`, { ok: 'Possession marked as handed over' });
}

// ───────── File account (GSL): linked or created by the user ─────────
// Where to return after linking: the booking page, or one of its own sub-pages (e.g. transfer)
const backOf = (fd: FormData, id: number) => {
  const b = String(fd.get('back') || '');
  return b === `/bookings/${id}` || b.startsWith(`/bookings/${id}/`) || b.startsWith(`/bookings/${id}?`) ? b.replace(/[?&](ok|err|f)=[^&]*/g, '') : `/bookings/${id}`;
};

async function linkFileAccount__run(fd: FormData) {
  await requireUser('acc.vouchers');
  const id = Number(fd.get('id'));
  const back = backOf(fd, id);
  const code = Number(fd.get('gsl_code') || 0);
  if (!code) go(back, { err: 'Pick an account from the list' });
  const { one, exec } = await import('@/lib/db');
  if (!(await one('SELECT GSL_ID FROM fin_gsl WHERE GSL_code = ?', [code]))) go(back, { err: 'Account not found' });
  await exec('UPDATE bookings SET gsl_code = ? WHERE id = ?', [code, id]);
  go(back, { ok: `File linked to account ${code}` });
}

async function createFileAccount__run(fd: FormData) {
  const user = await requireUser('acc.coa');
  const id = Number(fd.get('id'));
  const back = backOf(fd, id);
  const glId = Number(fd.get('gl_id'));
  const name = String(fd.get('name') || '').trim();
  if (!name) go(back, { err: 'Account name is required' });
  const { exec } = await import('@/lib/db');
  const { nextGslCode } = await import('@/lib/accounts');
  const code = await nextGslCode(glId);
  if (!code) go(back, { err: 'That GL is full or not found' });
  await exec('INSERT INTO fin_gsl (GL_id, GSL_code, GSL_name, Description, gsl_user) VALUES (?,?,?,?,?)', [glId, code, name.slice(0, 100), 'File account', user.username]);
  await exec('UPDATE bookings SET gsl_code = ? WHERE id = ?', [code, id]);
  go(back, { ok: `Account ${code} · ${name} created and linked to this file` });
}

// Every action is written to the audit log (who, what was entered, result)
export async function cancelFileAction(...args: Parameters<typeof cancelFileAction__run>) {
  return audited('cancelFileAction', cancelFileAction__run, args);
}
export async function refundAction(...args: Parameters<typeof refundAction__run>) {
  return audited('refundAction', refundAction__run, args);
}
export async function transferAction(...args: Parameters<typeof transferAction__run>) {
  return audited('transferAction', transferAction__run, args);
}
export async function replanAction(...args: Parameters<typeof replanAction__run>) {
  return audited('replanAction', replanAction__run, args);
}
export async function possessionAction(...args: Parameters<typeof possessionAction__run>) {
  return audited('possessionAction', possessionAction__run, args);
}
export async function linkFileAccount(...args: Parameters<typeof linkFileAccount__run>) {
  return audited('linkFileAccount', linkFileAccount__run, args);
}
export async function createFileAccount(...args: Parameters<typeof createFileAccount__run>) {
  return audited('createFileAccount', createFileAccount__run, args);
}

async function saveBookingNotes__run(fd: FormData) {
  const user = await requireUser();
  const id = Number(fd.get('id'));
  const back = `/bookings/${id}`;
  const done = (ok: string): never => redirect(`${back}?ok=${encodeURIComponent(ok)}#notes`);
  if (!can(user, 'bookings.create') && !can(user, 'customers.edit')) go(back, { err: 'You are not allowed to change notes' });
  const b = await one<{ reg_no: string; notes: string | null }>('SELECT reg_no, notes FROM bookings WHERE id = ?', [id]);
  if (!b) go('/bookings', { err: 'Booking not found' });
  const notes = String(fd.get('notes') || '').trim().slice(0, 500) || null;
  if ((b!.notes || null) === notes) done('Notes unchanged');
  await exec('UPDATE bookings SET notes = ? WHERE id = ?', [notes, id]);
  await logActivity(user.name, 'Notes changed', `${b!.reg_no} · ${notes ? notes.slice(0, 120) : '(cleared)'}`);
  done('Notes saved');
}
export async function saveBookingNotes(...args: Parameters<typeof saveBookingNotes__run>) {
  return audited('saveBookingNotes', saveBookingNotes__run, args);
}
