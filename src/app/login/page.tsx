import { redirect } from 'next/navigation';
import { one } from '@/lib/db';
import BrandMark from '@/components/BrandMark';
import LoginForm from './LoginForm';
import { clientIp, ipBlockedMessage } from '@/lib/security';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  const c = await one<{ c: number }>('SELECT COUNT(*) AS c FROM users');
  if (!c || Number(c.c) === 0) redirect('/first-run');
  const p = await one<{ name: string }>('SELECT name FROM projects ORDER BY id LIMIT 1').catch(() => null);
  const blocked = await ipBlockedMessage(await clientIp(), 'LOGIN');
  return (
    <main className="min-h-screen flex items-center justify-center p-6 bg-brand-night">
      <div className="card-pad w-full max-w-sm flex flex-col gap-5 p-8">
        <div className="flex items-center gap-3">
          <BrandMark name={p?.name || 'Skyline Homes'} size={44} prefer="logo" />
          <div><div className="font-bold">{p?.name || 'Society Manager'}</div><div className="text-sm muted">Sign in to continue</div></div>
        </div>
        {blocked ? <div role="alert" className="rounded-lg bg-[#FEF3F2] border border-[#FECDCA] text-[#B42318] px-3 py-2.5 text-sm">{blocked}</div> : <LoginForm />}
      </div>
    </main>
  );
}
