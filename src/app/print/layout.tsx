import { headers } from 'next/headers';
import { canAny, requireUser } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export default async function PrintLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const path = (await headers()).get('x-pathname') || '';
  // each document needs the matching permission, not just a sign-in
  const kind = path.split('/')[2] || '';
  const ok = kind === 'voucher'
    ? canAny(user, 'acc.vouchers', 'acc.search', 'acc.authenticate', 'acc.reopen', 'acc.reports', 'payments.view')
    : canAny(user, 'customers.view', 'payments.view', 'payments.receive', 'bookings.create', 'bookings.approve');
  if (!ok) {
    await audit({ user, action: 'Print / view document', result: 'DENIED', message: 'No permission', path });
    redirect('/no-access');
  }
  await audit({ user, action: 'Print / view document', result: 'OK', message: path.replace('/print/', '').replace('/', ' #'), path });
  return <div className="bg-[#F6F7F9] min-h-screen print:bg-white">{children}</div>;
}
