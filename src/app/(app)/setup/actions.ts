'use server';
import { audited } from '@/lib/audit';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { exec, tx } from '@/lib/db';
import { DEFAULT_APPLICATION_TEXT, DEFAULT_OATH_TEXT, PROJECT_COOKIE, logActivity } from '@/lib/project';

const Schema = z.object({
  name: z.string().trim().min(2, 'Project name is required'),
  regPrefix: z.string().trim().min(1, 'Registration prefix is required'),
  city: z.string().trim().optional(),
  address: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  totalAreaKanal: z.coerce.number().positive('Total area must be more than 0'),
  totalPlots: z.coerce.number().int().positive('Total plots must be more than 0'),
  blocks: z.array(z.object({ phase: z.string().trim().min(1), name: z.string().trim().min(1) })).min(1, 'Add at least one block'),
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

  const projectId = await tx(async (c) => {
    const { insertId: pid } = await exec(
      'INSERT INTO projects (name, reg_prefix, city, address, phone, total_area_kanal, total_plots, application_text, oath_text) VALUES (?,?,?,?,?,?,?,?,?)',
      [data.name, data.regPrefix, data.city || null, data.address || null, data.phone || null, data.totalAreaKanal, data.totalPlots, DEFAULT_APPLICATION_TEXT, DEFAULT_OATH_TEXT],
      c,
    );
    const blockIds: number[] = [];
    for (const b of data.blocks) blockIds.push((await exec('INSERT INTO blocks (project_id, phase, name) VALUES (?,?,?)', [pid, b.phase, b.name], c)).insertId);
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
