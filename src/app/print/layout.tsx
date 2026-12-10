import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export default async function PrintLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const path = (await headers()).get('x-pathname') || '';
  await audit({ user, action: 'Print / view document', result: 'OK', message: path.replace('/print/', '').replace('/', ' #'), path });
  return <div className="bg-[#F6F7F9] min-h-screen print:bg-white">{children}</div>;
}
