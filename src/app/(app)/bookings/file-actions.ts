'use server';
import { audited } from '@/lib/audit';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { cancelFile, payRefund, setPossession, transferFile } from '@/lib/files';
import { n, toIso } from '@/lib/format';
import { readEntry } from '@/lib/entries';
import { fileInfo, suggestCancel, suggestReceipt, suggestRefund } from '@/lib/suggest-server';
import { receiptLabel } from '@/lib/suggest';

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
  try {
    const fee = n(fd.get('fee'));
    const mode = String(fd.get('mode') || 'CASH') as 'CASH';
    const bank = Number(fd.get('bank_gsl') || 0) || null;
    const f = await fileInfo(id);
    const entry = readEntry(fd, user, await suggestReceipt(id, { amount: fee, mode, bank, adj: null, label: receiptLabel(f?.reg_no || '', 'transfer', mode) }));
    const r = await transferFile({
      entry: fee > 0 ? entry : { post: false, lines: [] }, renameAccount: fd.get('rename_account') === 'on',
      bookingId: id,
      to: { name: String(fd.get('name') || ''), fatherName: s(fd, 'father_name'), cnic: String(fd.get('cnic') || ''), phone1: s(fd, 'phone1'), address: s(fd, 'address'), kinName: s(fd, 'kin_name'), kinRelation: s(fd, 'kin_relation'), kinCnic: s(fd, 'kin_cnic') },
      fee, feePaidBy: 'BUYER', mode, // the transfer fee is always paid by the new owner
      bankCode: bank, instrumentNo: s(fd, 'instrument_no'), notes: s(fd, 'notes'), user: user.username,
    });
    transferId = r.transferId;
  } catch (e) {
    go(`/bookings/${id}/transfer`, { err: (e as Error).message });
  }
  redirect(`/print/transfer/${transferId}?new=1`);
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
async function linkFileAccount__run(fd: FormData) {
  await requireUser('acc.vouchers');
  const id = Number(fd.get('id'));
  const code = Number(fd.get('gsl_code') || 0);
  if (!code) go(`/bookings/${id}`, { err: 'Pick an account from the list' });
  const { one, exec } = await import('@/lib/db');
  if (!(await one('SELECT GSL_ID FROM fin_gsl WHERE GSL_code = ?', [code]))) go(`/bookings/${id}`, { err: 'Account not found' });
  await exec('UPDATE bookings SET gsl_code = ? WHERE id = ?', [code, id]);
  go(`/bookings/${id}`, { ok: `File linked to account ${code}` });
}

async function createFileAccount__run(fd: FormData) {
  const user = await requireUser('acc.coa');
  const id = Number(fd.get('id'));
  const glId = Number(fd.get('gl_id'));
  const name = String(fd.get('name') || '').trim();
  if (!name) go(`/bookings/${id}`, { err: 'Account name is required' });
  const { one, exec } = await import('@/lib/db');
  const { nextGslCode } = await import('@/lib/accounts');
  const code = await nextGslCode(glId);
  if (!code) go(`/bookings/${id}`, { err: 'That GL is full or not found' });
  await exec('INSERT INTO fin_gsl (GL_id, GSL_code, GSL_name, Description, gsl_user) VALUES (?,?,?,?,?)', [glId, code, name.slice(0, 100), 'File account', user.username]);
  await exec('UPDATE bookings SET gsl_code = ? WHERE id = ?', [code, id]);
  void one;
  go(`/bookings/${id}`, { ok: `Account ${code} · ${name} created and linked to this file` });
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
export async function possessionAction(...args: Parameters<typeof possessionAction__run>) {
  return audited('possessionAction', possessionAction__run, args);
}
export async function linkFileAccount(...args: Parameters<typeof linkFileAccount__run>) {
  return audited('linkFileAccount', linkFileAccount__run, args);
}
export async function createFileAccount(...args: Parameters<typeof createFileAccount__run>) {
  return audited('createFileAccount', createFileAccount__run, args);
}
