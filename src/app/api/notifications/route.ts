import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { exec } from '@/lib/db';
import { notifications } from '@/lib/notifications';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: 'Sign in' }, { status: 401 });
  const data = await notifications(user, { limit: 30 });
  return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
}

/** Mark all as read. Only accepted from this site's own pages. */
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: 'Sign in' }, { status: 401 });
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  if (!origin || new URL(origin).host !== host) return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  await exec('UPDATE users SET notif_seen_at = NOW() WHERE id = ?', [user.id]);
  return NextResponse.json({ ok: true });
}
