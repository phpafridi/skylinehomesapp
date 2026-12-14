'use server';
import { audited } from '@/lib/audit';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { isUnit, toMarla, type AreaUnit, type Measures } from '@/lib/units';
import { requireUser } from '@/lib/auth';
import { exec, tx } from '@/lib/db';
import { DEFAULT_APPLICATION_TEXT, DEFAULT_OATH_TEXT, PROJECT_COOKIE, blockCode, logActivity, normPrefix } from '@/lib/project';

const Schema = z.object({
  name: z.string().trim().min(2, 'Project name is required'),
  regPrefix: z.string().trim().min(1, 'Registration prefix is required'),
  city: z.string().trim().optional(),
  address: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  totalAreaKanal: z.coerce.number().min(0).default(0), // worked out from the land form below
  totalPlots: z.coerce.number().int().positive('Total plots must be more than 0'),
  blocks: z.array(z.object({ phase: z.string().trim().min(1), name: z.string().trim().min(1), code: z.string().trim().max(10).optional() })).min(1, 'Add at least one block'),
  landCost: z.union([z.string(), z.number()]).optional(),
  categories: z
    .array(
      z.object({
        name: z.string().trim().min(1),
        sizeMarla: z.coerce.number().positive(),
        count: z.coerce.number().int().min(0),
        type: z.enum(['RESIDENTIAL', 'COMMERCIAL']),
        block: z.coerce.number().int().min(0),
        basePrice: z.coerce.number().min(0),
        dev: z.coerce.number().min(0),
      }),
    )
    .min(1, 'Add at least one category'),
  features: z.array(z.object({ name: z.string().trim().min(1), pct: z.coerce.number().min(0).max(100) })).min(1),
});

async function createProject__run(_: unknown, fd: FormData): Promise<{ error: string }> {
  const user = await requireUser('settings.manage');
  let data: z.infer<typeof Schema>;
  try {
    data = Schema.parse(JSON.parse(String(fd.get('payload') || '{}')));
  } catch (e) {
    const msg = e instanceof z.ZodError ? e.issues[0]?.message : 'Please check the form';
    return { error: msg || 'Please check the form' };
  }
  const catNames = data.categories.map((c) => c.name.toLowerCase());
  if (new Set(catNames).size !== catNames.length) return { error: 'Two categories have the same name' };
  const blockKeys = data.blocks.map((b) => (b.phase + '|' + b.name).toLowerCase());
  if (new Set(blockKeys).size !== blockKeys.length) return { error: 'Two blocks have the same phase and name' };
  if (data.categories.some((c) => c.block >= data.blocks.length)) return { error: 'A category points to a block that does not exist' };
  const codes = data.blocks.map((b) => (b.code || blockCode(b.name, b.phase)).toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 10) || 'X');
  if (new Set(codes).size !== codes.length) return { error: 'Two blocks have the same code. Give each block its own code (A, B …)' };
  // land and measures (from the land form)
  const num = (v: unknown) => Number(String(v ?? '').replace(/,/g, '')) || 0;
  const measures: Measures = { marlaSqft: num(fd.get('marla_sqft')) || 225, kanalMarla: num(fd.get('kanal_marla')) || 20 };
  if (measures.marlaSqft < 100 || measures.marlaSqft > 1000) return { error: '1 Marla must be between 100 and 1,000 sq ft' };
  const landValue = num(fd.get('land_value'));
  const landUnit: AreaUnit = isUnit(fd.get('land_unit')) ? (fd.get('land_unit') as AreaUnit) : 'KANAL';
  if (!(landValue > 0)) return { error: 'Enter the total land' };
  data.totalAreaKanal = Math.round((toMarla(landValue, landUnit, measures) / measures.kanalMarla) * 100) / 100;
  const landCost = num(fd.get('land_cost') ?? data.landCost);
  let uses: { name: string; kind: string; area: string | number; unit?: string; notes?: string }[] = [];
  try { uses = JSON.parse(String(fd.get('uses') || '[]')); } catch { uses = []; }
  const landUses = uses.filter((u) => String(u.name || '').trim() && num(u.area) > 0).map((u) => {
    const unit: AreaUnit = isUnit(u.unit) ? u.unit : 'KANAL';
    return { name: String(u.name).trim().slice(0, 80), kind: ['AMENITY', 'ROAD', 'WASTAGE', 'OTHER'].includes(u.kind) ? u.kind : 'OTHER',
      value: num(u.area), unit, kanal: Math.round((toMarla(num(u.area), unit, measures) / measures.kanalMarla) * 100) / 100, notes: String(u.notes || '').trim().slice(0, 255) || null };
  });
  // skip empty categories (no plots, no price); every plot must belong to a priced category
  data.categories = data.categories.filter((c) => c.count > 0 || c.basePrice > 0);
  const noPrice = data.categories.find((c) => c.count > 0 && !(c.basePrice > 0));
  if (noPrice) return { error: `Enter the plot price for ${noPrice.name}` };
  const allocated = data.categories.reduce((a, c) => a + c.count, 0);
  if (allocated !== data.totalPlots) return { error: `Categories add up to ${allocated} plots but Total plots is ${data.totalPlots}. Make them the same.` };

  const projectId = await tx(async (c) => {
    // rows left behind by a deleted project (e.g. from an imported database) would block the new one
    for (const t of ['plots', 'plot_categories', 'plot_features', 'blocks']) {
      await exec(`DELETE FROM ${t} WHERE project_id NOT IN (SELECT id FROM projects)`, [], c);
    }
    const { insertId: pid } = await exec(
      'INSERT INTO projects (name, reg_prefix, city, address, phone, total_area_kanal, total_plots, application_text, oath_text, land_cost, marla_sqft, kanal_marla, land_area_value, land_area_unit) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [data.name, normPrefix(data.regPrefix), data.city || null, data.address || null, data.phone || null, data.totalAreaKanal, data.totalPlots, DEFAULT_APPLICATION_TEXT, DEFAULT_OATH_TEXT, landCost, measures.marlaSqft, measures.kanalMarla, landValue, landUnit],
      c,
    );
    const blockIds: number[] = [];
    for (const [i, b] of data.blocks.entries()) blockIds.push((await exec('INSERT INTO blocks (project_id, phase, name, code) VALUES (?,?,?,?)', [pid, b.phase, b.name, codes[i]], c)).insertId);
    await exec("INSERT INTO land_purchases (project_id, purchase_date, title, area_value, area_unit, cost, created_by_name) VALUES (?, CURDATE(), 'Original land', ?, ?, ?, ?)", [pid, landValue, landUnit, landCost, user.name], c);
    for (const u of landUses) await exec('INSERT INTO project_land_uses (project_id, name, kind, area_kanal, area_value, area_unit, notes) VALUES (?,?,?,?,?,?,?)', [pid, u.name, u.kind, u.kanal, u.value, u.unit, u.notes], c);
    for (const f of data.features) await exec('INSERT INTO plot_features (project_id, name, charge_pct) VALUES (?,?,?)', [pid, f.name, f.pct], c);
    const nextNo = blockIds.map(() => 1);
    for (const cat of data.categories) {
      const { insertId: cid } = await exec(
        'INSERT INTO plot_categories (project_id, name, size_marla, base_price, development_charges) VALUES (?,?,?,?,?)',
        [pid, cat.name, cat.sizeMarla, cat.basePrice, cat.dev],
        c,
      );
      if (cat.count > 0) {
        const rows: (string | number)[][] = [];
        for (let i = 0; i < cat.count; i++) rows.push([pid, blockIds[cat.block], cid, String(nextNo[cat.block]++), cat.type]);
        for (let i = 0; i < rows.length; i += 500) {
          await c.query('INSERT INTO plots (project_id, block_id, category_id, plot_no, type) VALUES ?', [rows.slice(i, i + 500)]);
        }
      }
    }
    return pid;
  });
  await logActivity(user.name, 'Project created', `${data.name}: ${data.totalPlots} plots, ${data.totalAreaKanal} Kanal`);
  (await cookies()).set(PROJECT_COOKIE, String(projectId), { path: '/', httpOnly: true, sameSite: 'lax' });
  redirect('/dashboard?ok=' + encodeURIComponent('Project created. Your plots are ready.'));
}

// Every action is written to the audit log (who, what was entered, result)
export async function createProject(...args: Parameters<typeof createProject__run>) {
  return audited('createProject', createProject__run, args);
}
