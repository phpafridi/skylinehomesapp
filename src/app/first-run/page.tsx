import { redirect } from 'next/navigation';
import { one } from '@/lib/db';
import Form from './Form';

export const dynamic = 'force-dynamic';

export default async function FirstRun({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  const sp = await searchParams;
  const c = await one<{ c: number }>('SELECT COUNT(*) AS c FROM users');
  if (c && Number(c.c) > 0) redirect('/login');
  return (
    <main className="min-h-screen flex items-center justify-center p-6 bg-brand-night">
      <div className="card-pad w-full max-w-md flex flex-col gap-5 p-8">
        {sp.ok && <div className="alert-ok text-sm">{sp.ok}</div>}
        <div><h1>Welcome</h1><p className="muted text-sm mt-1">First time setup. Create the Super Admin account. You can add other users later.</p></div>
        <Form />
      </div>
    </main>
  );
}
