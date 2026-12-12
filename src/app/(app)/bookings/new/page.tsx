import Link from 'next/link';
import { can, requireUser } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { currentProject, regPreviewFor } from '@/lib/project';
import { PageHeader } from '@/components/ui';
import BookingForm, { type AgentOpt, type FeatOpt, type PlotOpt } from './BookingForm';

export default async function NewBooking({ searchParams }: { searchParams: Promise<{ plot?: string; res?: string }> }) {
  const user = await requireUser('bookings.create');
  const project = await currentProject();
  if (!project) return <div className="card-pad">No project yet. <Link href="/setup" className="link">Set one up</Link>.</div>;
  const sp = await searchParams;
  const [plots, features, reservation, agents] = await Promise.all([
    q<PlotOpt>(
      `SELECT p.id, p.plot_no, p.street, p.type, p.block_id, p.category_id, p.feature_id, bl.name AS block, bl.phase, pc.name AS cat, pc.size_marla, pc.base_price, pc.development_charges AS dev,
              r.id AS res_id, r.name AS res_name, DATE_FORMAT(r.reserved_until, '%d %b') AS res_until
         FROM plots p JOIN blocks bl ON bl.id = p.block_id JOIN plot_categories pc ON pc.id = p.category_id
         LEFT JOIN plot_reservations r ON r.id = (SELECT MAX(x.id) FROM plot_reservations x WHERE x.plot_id = p.id AND x.status = 'ACTIVE' AND x.reserved_until >= CURDATE())
        WHERE p.project_id = ? AND p.status = 'AVAILABLE' ORDER BY bl.phase, bl.name, CAST(p.plot_no AS UNSIGNED), p.plot_no`,
      [project.id],
    ),
    q<FeatOpt>('SELECT id, name, charge_pct FROM plot_features WHERE project_id = ? ORDER BY charge_pct, id', [project.id]),
    sp.res ? one<{ id: number; plot_id: number; name: string; cnic: string | null; phone: string | null }>("SELECT id, plot_id, name, cnic, phone FROM plot_reservations WHERE id = ? AND status = 'ACTIVE'", [Number(sp.res)]) : Promise.resolve(null),
    q<AgentOpt>('SELECT id, type, name, default_pct FROM agents WHERE active = 1 ORDER BY name'),
  ]);
  // the next file number for each block: SLH/A/0001, SLH/B/0001 …
  const regPreviews: Record<number, string> = {};
  for (const id of Array.from(new Set(plots.map((p) => p.block_id)))) regPreviews[id] = await regPreviewFor(project, id);
  return (
    <>
      <PageHeader title="New booking" sub="One form fills the Application, Membership, Oath and Payment Plan prints." />
      <BookingForm plots={plots} features={features} agents={agents} canDiscount={can(user, 'discounts.give')} possessionPct={Number(project.possession_pct)} preselect={reservation?.plot_id || Number(sp.plot) || null} regPreviews={regPreviews}
        canPrice={can(user, 'bookings.price')} reservation={reservation ? { id: reservation.id, name: reservation.name, cnic: reservation.cnic || '', phone: reservation.phone || '' } : null} />
    </>
  );
}
