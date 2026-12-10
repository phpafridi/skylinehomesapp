import Link from 'next/link';
import { can, requireUser } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { currentProject } from '@/lib/project';
import { PageHeader } from '@/components/ui';
import BookingForm, { type AgentOpt, type FeatOpt, type PlotOpt } from './BookingForm';

export default async function NewBooking({ searchParams }: { searchParams: Promise<{ plot?: string }> }) {
  const user = await requireUser('bookings.create');
  const project = await currentProject();
  if (!project) return <div className="card-pad">No project yet. <Link href="/setup" className="link">Set one up</Link>.</div>;
  const sp = await searchParams;
  const [plots, features, counter, agents] = await Promise.all([
    q<PlotOpt>(
      `SELECT p.id, p.plot_no, p.street, p.type, p.block_id, p.category_id, p.feature_id, bl.name AS block, bl.phase, pc.name AS cat, pc.size_marla, pc.base_price, pc.development_charges AS dev
         FROM plots p JOIN blocks bl ON bl.id = p.block_id JOIN plot_categories pc ON pc.id = p.category_id
        WHERE p.project_id = ? AND p.status = 'AVAILABLE' ORDER BY bl.phase, bl.name, CAST(p.plot_no AS UNSIGNED), p.plot_no`,
      [project.id],
    ),
    q<FeatOpt>('SELECT id, name, charge_pct FROM plot_features WHERE project_id = ? ORDER BY charge_pct, id', [project.id]),
    one<{ value: number }>('SELECT value FROM counters WHERE `key` = ?', ['reg:' + project.id]),
    q<AgentOpt>('SELECT id, type, name, default_pct FROM agents WHERE active = 1 ORDER BY name'),
  ]);
  const regPreview = project.reg_prefix + String((counter?.value ?? 0) + 1).padStart(4, '0');
  return (
    <>
      <PageHeader title="New booking" sub="One form fills the Application, Membership, Oath and Payment Plan prints." />
      <BookingForm plots={plots} features={features} agents={agents} canDiscount={can(user, 'discounts.give')} possessionPct={Number(project.possession_pct)} preselect={Number(sp.plot) || null} regPreview={regPreview} />
    </>
  );
}
