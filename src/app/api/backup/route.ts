import { getUser } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { backupSql } from '@/lib/migrate';

export const dynamic = 'force-dynamic';

/** Download a full SQL backup of the Skyline tables (Super Admin only). */
export async function GET() {
  const user = await getUser();
  if (!user || !user.perms.includes('*')) return new Response('Not allowed', { status: 403 });
  const sql = await backupSql();
  await audit({ user, action: 'Database: download backup', result: 'OK', message: `${Math.round(sql.length / 1024)} KB` });
  const name = `skyline-backup-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.sql`;
  return new Response(sql, { headers: { 'Content-Type': 'application/sql; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' } });
}
