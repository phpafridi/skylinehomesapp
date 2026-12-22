'use server';
import { audited } from '@/lib/audit';
import { can, getUser } from '@/lib/auth';
import { logActivity } from '@/lib/project';
import { createLink, docInfo, isShareKind, shareSettings, type DocInfo } from '@/lib/share';

export type ShareInfo = { info: DocInfo; canLink: boolean; days: number; footer: string } | { error: string };

/** Who the document is for and their phone numbers, for the WhatsApp panel. */
export async function getShareInfo(kind: string, id: number): Promise<ShareInfo> {
  const user = await getUser();
  if (!user) return { error: 'Please sign in again' };
  if (!isShareKind(kind)) return { error: 'This document cannot be shared' };
  const info = await docInfo(kind, Number(id));
  if (!info) return { error: 'Document not found' };
  const s = await shareSettings();
  return { info, canLink: can(user, 'docs.share'), days: s.days, footer: s.footer };
}

async function createShareLink__run(kind: string, id: number, phone: string): Promise<{ url: string; days: number } | { error: string }> {
  const user = await getUser();
  if (!user) return { error: 'Please sign in again' };
  if (!can(user, 'docs.share')) return { error: 'You are not allowed to send documents. Ask an admin for "Send documents to customers on WhatsApp".' };
  if (!isShareKind(kind)) return { error: 'This document cannot be shared' };
  const info = await docInfo(kind, Number(id));
  if (!info) return { error: 'Document not found' };
  // same format WhatsApp uses: 0344-1234567 → 923441234567
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('03')) digits = '92' + digits.slice(1);
  else if (digits.length === 10 && digits.startsWith('3')) digits = '92' + digits;
  digits = digits.slice(0, 15);
  const { days } = await shareSettings();
  const url = await createLink(info, digits || null, user.username, days);
  await logActivity(user.name, 'Document shared', `${info.title} ${info.ref} · ${info.name || ''}${digits ? ' · +' + digits : ''}`.slice(0, 500));
  return { url, days };
}
export async function createShareLink(...args: Parameters<typeof createShareLink__run>) {
  return audited('createShareLink', createShareLink__run, args);
}
