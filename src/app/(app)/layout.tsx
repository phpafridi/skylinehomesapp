import { NavHide, NavShow } from '@/components/NavToggle';
import { Suspense } from 'react';
import BrandMark from '@/components/BrandMark';
import Bell from '@/components/Bell';
import { UrlErrorFocus } from '@/components/ErrorFocus';
import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { can, canAny, canVoucher, requireUser } from '@/lib/auth';
import { allProjects, currentProject } from '@/lib/project';
import { one } from '@/lib/db';
import NavLink from '@/components/NavLink';
import Icon from '@/components/Icon';
import { logout } from '../login/actions';
import { switchProject } from './project-actions';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const project = await currentProject();
  const path = (await headers()).get('x-pathname') || '';
  if (!project && !path.startsWith('/setup')) {
    if (can(user, 'settings.manage')) redirect('/setup');
  }
  const projects = await allProjects();
  const c = await one<{ pend: number; fwd: number; reo: number; err: number; bk: number }>(
    `SELECT (SELECT COUNT(*) FROM fin_vch_mas WHERE A_T IS NULL) AS pend,
            (SELECT COUNT(*) FROM fin_vch_mas WHERE A_T = 'Forward') AS fwd,
            (SELECT COUNT(*) FROM fin_vch_mas WHERE A_T = 'Reopened') AS reo,
            (SELECT COUNT(*) FROM fin_vch_error_log WHERE resolved = 0) AS err,
            (SELECT COUNT(*) FROM bookings WHERE status = 'PENDING') AS bk`,
  );
  const N = (x: unknown) => Number(x || 0);
  const acc = ['CPV', 'CRV', 'BPV', 'BRV', 'JV'].some((t) => canVoucher(user, t));
  const auth = can(user, 'acc.authenticate');

  const sections: { title: string; items: { href: string; label: string; icon: string; badge?: number; show: boolean; exact?: boolean }[] }[] = [
    {
      title: 'Society',
      items: [
        { href: '/dashboard', label: 'Dashboard', icon: 'dash', show: true },
        { href: '/society', label: 'Society profile', icon: 'map', show: canAny(user, 'settings.manage', 'reports.view') },
        { href: '/plots', label: 'Plots', icon: 'plots', show: can(user, 'plots.view') },
        { href: '/bookings/new', label: 'New booking', icon: 'plus', show: can(user, 'bookings.create') },
        { href: '/bookings', label: 'Bookings', icon: 'list', show: can(user, 'customers.view'), badge: can(user, 'bookings.approve') ? N(c?.bk) : 0, exact: true },
        { href: '/customers', label: 'Customers', icon: 'users', show: can(user, 'customers.view') },
        { href: '/collections', label: 'Collections', icon: 'cash', show: canAny(user, 'payments.receive', 'payments.view') },
        { href: '/agents', label: 'Agents & commission', icon: 'users', show: canAny(user, 'agents.manage', 'agents.view', 'commission.pay') },
        { href: '/reports', label: 'Society reports', icon: 'chart', show: can(user, 'reports.view') },
      ],
    },
    {
      title: 'Accounts',
      items: [
        { href: '/accounts/voucher/CPV', label: 'CPV', icon: 'doc', show: canVoucher(user, 'CPV') },
        { href: '/accounts/voucher/CRV', label: 'CRV', icon: 'doc', show: canVoucher(user, 'CRV') },
        { href: '/accounts/voucher/BPV', label: 'BPV', icon: 'doc', show: canVoucher(user, 'BPV') },
        { href: '/accounts/voucher/BRV', label: 'BRV', icon: 'doc', show: canVoucher(user, 'BRV') },
        { href: '/accounts/voucher/JV', label: 'JV', icon: 'doc', show: canVoucher(user, 'JV') },
        { href: '/accounts/search', label: 'Search', icon: 'search', show: acc || canAny(user, 'acc.search', 'acc.authenticate', 'acc.reopen') },
        { href: '/accounts/pending', label: 'Pending Vouchers', icon: 'clock', show: acc || can(user, 'acc.trash'), badge: N(c?.pend) },
        { href: '/accounts/coa', label: 'Charts of Accounts', icon: 'tree', show: can(user, 'acc.coa') },
        { href: '/accounts/authenticate', label: 'Authenticate Vouchers', icon: 'check', show: auth, badge: N(c?.fwd) },
        { href: '/accounts/reopened', label: 'Reopened Vouchers', icon: 'undo', show: acc || canAny(user, 'acc.search', 'acc.reopen'), badge: N(c?.reo) },
        { href: '/accounts/reports', label: 'Finance Reports', icon: 'chart', show: can(user, 'acc.reports') },
        { href: '/accounts/deleted-logs', label: 'Deleted Logs', icon: 'trash', show: acc || canAny(user, 'acc.search', 'acc.authenticate', 'acc.trash') },
        { href: '/accounts/error-logs', label: 'Error Logs', icon: 'warn', show: acc || canAny(user, 'acc.search', 'acc.authenticate', 'acc.trash'), badge: N(c?.err) },
      ],
    },
    {
      title: 'Admin',
      items: [
        { href: '/users', label: 'Users & roles', icon: 'user', show: can(user, 'users.manage') },
        { href: '/settings', label: 'Project settings', icon: 'gear', show: can(user, 'settings.manage') },
        { href: '/security', label: 'Security', icon: 'shield', show: can(user, 'users.manage') },
        { href: '/audit', label: 'Audit log', icon: 'list', show: can(user, 'audit.view') },
        { href: '/notifications', label: 'Notifications', icon: 'bell', show: true },
        { href: '/database', label: 'Database', icon: 'gear', show: user.perms.includes('*') },
      ],
    },
  ];

  return (
    <div className="min-h-screen flex flex-wrap">
      <nav id="app-nav" className="no-print basis-[256px] grow max-w-[256px] max-md:max-w-none bg-brand-night px-3 py-4 flex flex-col gap-0.5 md:min-h-screen">
        <div className="flex items-center gap-2.5 px-2 pb-3">
          <BrandMark name={project?.name || 'Skyline Homes'} />
          <div className="min-w-0">
            <div className="font-bold text-sm text-white truncate">{project?.name || 'Society Manager'}</div>
            {projects.length > 1 ? (
              <form action={switchProject} className="flex gap-1">
                <select name="project_id" defaultValue={project?.id} className="bg-brand-mid text-white/80 text-xs rounded px-1 py-0.5 border border-brand-line max-w-[140px]">
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <button className="text-xs text-gold">Go</button>
              </form>
            ) : (
              <div className="text-xs text-white/60">Society Manager</div>
            )}
          </div>
          <div className="ml-auto flex items-center gap-0.5"><Bell /><span className="max-md:hidden"><NavHide /></span></div>
        </div>
        {can(user, 'customers.view') && (
          <form action="/customers" className="px-1 pb-2">
            <input name="q" placeholder="Search name, CNIC, plot, reg #" aria-label="Search customers" className="w-full h-9 px-3 rounded-lg border border-brand-line bg-brand-mid text-white text-[13px] placeholder:text-white/45" />
          </form>
        )}
        <Suspense>
          {sections.map((s) => {
            const items = s.items.filter((i) => i.show);
            if (!items.length) return null;
            return (
              <div key={s.title} className="flex flex-col gap-0.5">
                <span className="px-3 pt-3 pb-1 text-[11px] font-bold tracking-wider uppercase text-white/45">{s.title}</span>
                {items.map((i) => <NavLink key={i.href} href={i.href} label={i.label} badge={i.badge} exact={i.exact} icon={<Icon name={i.icon} />} />)}
              </div>
            );
          })}
        </Suspense>
        <div className="mt-auto pt-4 border-t border-brand-line flex items-center gap-2.5 px-2">
          <div className="w-8 h-8 rounded-full bg-brand-sel text-white text-xs font-bold flex items-center justify-center">{user.name.slice(0, 2).toUpperCase()}</div>
          <div className="flex flex-col min-w-0">
            <span className="text-[13px] font-semibold text-white truncate">{user.name}</span>
            <span className="text-xs text-white/60">{user.roleName} · <a href="/settings/password" className="hover:text-white">password</a></span>
          </div>
          <form action={logout} className="ml-auto"><button className="text-xs text-gold font-semibold">Log out</button></form>
        </div>
      </nav>
      <NavShow />
      <main id="app-main" className="grow basis-[560px] min-w-0 p-6 md:p-8 flex flex-col gap-5">{children}</main>
      <Suspense><UrlErrorFocus /></Suspense>
    </div>
  );
}
