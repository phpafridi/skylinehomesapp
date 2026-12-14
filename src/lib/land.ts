import 'server-only';
import type { PoolConnection as Conn } from 'mysql2/promise';
import { exec, one, q } from './db';
import { toMarla, type AreaUnit, type Measures } from './units';

export type Purchase = {
  id: number; project_id: number; purchase_date: string; title: string; area_value: number; area_unit: AreaUnit; cost: number;
  seller: string | null; notes: string | null; voucher_id: number | null; created_by_name: string | null; plots: number; uses_kanal: number;
};

export async function measuresOf(projectId: number, c?: Conn): Promise<Measures> {
  const p = await one<{ marla_sqft: number; kanal_marla: number }>('SELECT marla_sqft, kanal_marla FROM projects WHERE id = ?', [projectId], c);
  return { marlaSqft: Number(p?.marla_sqft) || 225, kanalMarla: Number(p?.kanal_marla) || 20 };
}

export async function purchases(projectId: number): Promise<Purchase[]> {
  return q<Purchase>(
    `SELECT lp.*, DATE_FORMAT(lp.purchase_date, '%Y-%m-%d') AS purchase_date,
            (SELECT COUNT(*) FROM plots x WHERE x.purchase_id = lp.id) AS plots,
            (SELECT COALESCE(SUM(u.area_kanal), 0) FROM project_land_uses u WHERE u.purchase_id = lp.id) AS uses_kanal
       FROM land_purchases lp WHERE lp.project_id = ? ORDER BY lp.purchase_date, lp.id`, [projectId]);
}

/** Total land and land cost are the sum of the purchases (worked out with the project's measures). */
export async function syncLandTotals(c: Conn, projectId: number) {
  const m = await measuresOf(projectId, c);
  const rows = await q<{ area_value: number; area_unit: AreaUnit; cost: number }>('SELECT area_value, area_unit, cost FROM land_purchases WHERE project_id = ?', [projectId], c);
  if (!rows.length) return;
  const marla = rows.reduce((a, r) => a + toMarla(Number(r.area_value), r.area_unit, m), 0);
  const kanal = Math.round((marla / m.kanalMarla) * 100) / 100;
  const cost = rows.reduce((a, r) => a + Number(r.cost), 0);
  await exec("UPDATE projects SET total_area_kanal = ?, land_area_value = ?, land_area_unit = 'KANAL', land_cost = ? WHERE id = ?", [kanal, kanal, cost, projectId], c);
}

/** Add `count` plots of a category to a block, numbered after the block's highest plot number. */
export async function addPlotsToBlock(c: Conn, o: { projectId: number; blockId: number; catId: number; count: number; type: string; purchaseId?: number | null }) {
  const max = await one<{ m: number | null }>("SELECT MAX(CAST(plot_no AS UNSIGNED)) AS m FROM plots WHERE block_id = ? AND plot_no REGEXP '^[0-9]+$'", [o.blockId], c);
  let next = Number(max?.m || 0) + 1;
  const first = next;
  for (let i = 0; i < o.count; i++, next++) {
    await exec('INSERT INTO plots (project_id, block_id, category_id, plot_no, type, status, purchase_id) VALUES (?,?,?,?,?,?,?)',
      [o.projectId, o.blockId, o.catId, String(next), o.type === 'COMMERCIAL' ? 'COMMERCIAL' : 'RESIDENTIAL', 'AVAILABLE', o.purchaseId ?? null], c);
  }
  return { first, last: next - 1 };
}
