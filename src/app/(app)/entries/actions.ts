'use server';
import { audited } from '@/lib/audit';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { readEntry } from '@/lib/entries';
import { postCancelEntry, postCommissionEntry, postRecordEntry, postSaleEntry } from '@/lib/files';

async function postLaterAction__run(fd: FormData) {
  const user = await requireUser('acc.vouchers');
  const kind = String(fd.get('kind'));
  const id = Number(fd.get('id'));
  const back = String(fd.get('back') || '/dashboard');
  const entry = readEntry(fd, user, []);
  let vid = 0;
  try {
    if (kind === 'payment' || kind === 'refund' || kind === 'commission_payment') vid = (await postRecordEntry(kind, id, entry, user.username)).id;
    else if (kind === 'sale') vid = (await postSaleEntry(id, entry, user.username)).id;
    else if (kind === 'commission') vid = (await postCommissionEntry(id, entry, user.username)).id;
    else if (kind === 'cancel') vid = (await postCancelEntry(id, entry, user.username)).id;
    else throw new Error('Unknown record');
  } catch (e) {
    redirect(`/entries?kind=${kind}&id=${id}&back=${encodeURIComponent(back)}&err=${encodeURIComponent((e as Error).message)}`);
  }
  redirect(`/print/voucher/${vid}`);
}

// Every action is written to the audit log (who, what was entered, result)
export async function postLaterAction(...args: Parameters<typeof postLaterAction__run>) {
  return audited('postLaterAction', postLaterAction__run, args);
}
