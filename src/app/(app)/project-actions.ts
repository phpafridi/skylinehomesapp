'use server';
import { audited } from '@/lib/audit';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { PROJECT_COOKIE } from '@/lib/project';
import { requireUser } from '@/lib/auth';

async function switchProject__run(fd: FormData) {
  await requireUser();
  (await cookies()).set(PROJECT_COOKIE, String(Number(fd.get('project_id') || 0)), { path: '/', httpOnly: true, sameSite: 'lax' });
  redirect('/dashboard');
}

// Every action is written to the audit log (who, what was entered, result)
export async function switchProject(...args: Parameters<typeof switchProject__run>) {
  return audited('switchProject', switchProject__run, args);
}
