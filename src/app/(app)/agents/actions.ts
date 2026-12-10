'use server';
import { audited } from '@/lib/audit';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { exec, one } from '@/lib/db';
import { readEntry } from '@/lib/entries';
import { suggestCommissionPay } from '@/lib/suggest-server';
import { createAgent, payCommission } from '@/lib/files';
import { n, toIso } from '@/lib/format';

const go = (path: string, msg: { err?: string; ok?: string }): never =>
  redirect(path + (path.includes('?') ? '&' : '?') + (msg.err ? 'err=' + encodeURIComponent(msg.err) : 'ok=' + encodeURIComponent(msg.ok!)));

async function addAgentAction__run(fd: FormData) {
  const user = await requireUser('agents.manage');
  const name = String(fd.get('name') || '').trim();
  if (!name) go('/agents', { err: 'Name is required' });
  let id = 0;
  try {
    id = await createAgent({
      type: fd.get('type') === 'EXECUTIVE' ? 'EXECUTIVE' : 'COMPANY', name,
      phone: String(fd.get('phone') || '').trim() || null, cnic: String(fd.get('cnic') || '').trim() || null, pct: n(fd.get('pct')), gslCode: Number(fd.get('gsl_code') || 0) || null,
    });
  } catch (e) {
    go('/agents', { err: (e as Error).message });
  }
  go(`/agents/${id}`, { ok: `${name} added. Link its account (GSL) below to post commission entries.` });
}

async function updateAgentAction__run(fd: FormData) {
  await requireUser('agents.manage');
  const id = Number(fd.get('id'));
  const name = String(fd.get('name') || '').trim();
  if (!name) go(`/agents/${id}`, { err: 'Name is required' });
  await exec('UPDATE agents SET name = ?, phone = ?, cnic = ?, default_pct = ?, active = ?, gsl_code = ? WHERE id = ?', [
    name, String(fd.get('phone') || '').trim() || null, String(fd.get('cnic') || '').trim() || null, n(fd.get('pct')), fd.get('active') === '1' ? 1 : 0, Number(fd.get('gsl_code') || 0) || null, id,
  ]);
  go(`/agents/${id}`, { ok: 'Saved' });
}

async function payCommissionAction__run(fd: FormData) {
  const user = await requireUser('commission.pay');
  const id = Number(fd.get('agent_id'));
  const date = toIso(String(fd.get('date') || ''));
  if (!date) go(`/agents/${id}`, { err: 'Enter a valid date' });
  let voucherId: number | null = null;
  try {
    const amount = n(fd.get('amount'));
    const mode = String(fd.get('mode') || 'CASH') as 'CASH';
    const bank = Number(fd.get('bank_gsl') || 0) || null;
    const ag = await one<{ name: string }>('SELECT name FROM agents WHERE id = ?', [id]);
    const entry = readEntry(fd, user, await suggestCommissionPay(id, { amount, mode, bank, label: `Commission paid · ${ag?.name}` }));
    const r = await payCommission({
      agentId: id, date: date!, amount, mode, bankCode: bank, instrumentNo: String(fd.get('instrument_no') || '').trim() || null,
      notes: String(fd.get('notes') || '').trim() || null, user: user.username, entry,
    });
    voucherId = r.voucherId;
  } catch (e) {
    go(`/agents/${id}`, { err: (e as Error).message });
  }
  if (voucherId) redirect(`/print/voucher/${voucherId}`);
  go(`/agents/${id}`, { ok: 'Payment recorded (no voucher yet)' });
}

// Every action is written to the audit log (who, what was entered, result)
export async function addAgentAction(...args: Parameters<typeof addAgentAction__run>) {
  return audited('addAgentAction', addAgentAction__run, args);
}
export async function updateAgentAction(...args: Parameters<typeof updateAgentAction__run>) {
  return audited('updateAgentAction', updateAgentAction__run, args);
}
export async function payCommissionAction(...args: Parameters<typeof payCommissionAction__run>) {
  return audited('payCommissionAction', payCommissionAction__run, args);
}
