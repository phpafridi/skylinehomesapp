import { can, getUser } from '@/lib/auth';
import { one } from '@/lib/db';

export const dynamic = 'force-dynamic';

/** A customer's profile picture (or ?kind=cnic: CNIC picture), for signed-in staff only. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  if (!user) return new Response('Sign in', { status: 401 });
  if (!can(user, 'customers.view') && !can(user, 'bookings.create')) return new Response('Not allowed', { status: 403 });
  const id = Number((await params).id);
  const kind = new URL(req.url).searchParams.get('kind') === 'cnic' ? 'CNIC' : 'PHOTO';
  const p = id ? await one<{ mime: string; data: Buffer }>('SELECT mime, data FROM customer_photos WHERE customer_id = ? AND kind = ?', [id, kind]) : null;
  if (!p) return new Response('No photo', { status: 404 });
  return new Response(new Uint8Array(p.data), {
    headers: { 'Content-Type': p.mime, 'Cache-Control': 'private, max-age=60', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'inline' },
  });
}
