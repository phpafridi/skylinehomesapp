'use server';
import { audited } from '@/lib/audit';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { exec, q } from '@/lib/db';
import { currentProject, logActivity } from '@/lib/project';
import { n } from '@/lib/format';
import { sniffImage, validHex } from '@/lib/theme';

const go = (msg: { err?: string; ok?: string }): never => redirect('/settings?' + (msg.err ? 'err=' + encodeURIComponent(msg.err) : 'ok=' + encodeURIComponent(msg.ok!)));

async function ctx() {
  const user = await requireUser('settings.manage');
  const p = await currentProject();
  if (!p) redirect('/setup');
  return { user, p: p! };
}

async function saveProject__run(fd: FormData) {
  const { user, p } = await ctx();
  const name = String(fd.get('name') || '').trim();
  if (!name) go({ err: 'Project name is required' });
  await exec(
    'UPDATE projects SET name=?, reg_prefix=?, city=?, address=?, phone=?, total_area_kanal=?, total_plots=?, possession_pct=?, application_text=?, oath_text=? WHERE id=?',
    [name, String(fd.get('reg_prefix') || '').trim() || p.reg_prefix, String(fd.get('city') || '').trim() || null, String(fd.get('address') || '').trim() || null,
      String(fd.get('phone') || '').trim() || null, n(fd.get('total_area_kanal')), Math.round(n(fd.get('total_plots'))), n(fd.get('possession_pct')),
      String(fd.get('application_text') || ''), String(fd.get('oath_text') || ''), p.id],
  );
  await logActivity(user.name, 'Settings', 'Project details updated');
  go({ ok: 'Project details saved' });
}

async function addBlock__run(fd: FormData) {
  const { p } = await ctx();
  const phase = String(fd.get('phase') || '').trim();
  const name = String(fd.get('name') || '').trim();
  if (!phase || !name) go({ err: 'Phase and block name are required' });
  try { await exec('INSERT INTO blocks (project_id, phase, name) VALUES (?,?,?)', [p.id, phase, name]); } catch { go({ err: 'That block already exists' }); }
  go({ ok: `Block ${name} added. Add its plots on the Plots page.` });
}

async function saveCategories__run(fd: FormData) {
  const { user, p } = await ctx();
  const cats = await q<{ id: number }>('SELECT id FROM plot_categories WHERE project_id = ?', [p.id]);
  for (const c of cats) {
    const name = String(fd.get(`name_${c.id}`) || '').trim();
    if (!name) continue;
    await exec('UPDATE plot_categories SET name=?, size_marla=?, base_price=?, development_charges=? WHERE id=? AND project_id=?', [
      name, n(fd.get(`size_${c.id}`)), n(fd.get(`price_${c.id}`)), n(fd.get(`dev_${c.id}`)), c.id, p.id,
    ]);
  }
  const newName = String(fd.get('new_name') || '').trim();
  if (newName) {
    try {
      await exec('INSERT INTO plot_categories (project_id, name, size_marla, base_price, development_charges) VALUES (?,?,?,?,?)', [p.id, newName, n(fd.get('new_size')), n(fd.get('new_price')), n(fd.get('new_dev'))]);
    } catch { go({ err: 'A category with that name already exists' }); }
  }
  await logActivity(user.name, 'Settings', 'Plot prices / categories updated');
  go({ ok: 'Categories saved. New prices apply to new bookings only.' });
}

async function saveFeatures__run(fd: FormData) {
  const { p } = await ctx();
  const feats = await q<{ id: number }>('SELECT id FROM plot_features WHERE project_id = ?', [p.id]);
  for (const f of feats) {
    const name = String(fd.get(`fname_${f.id}`) || '').trim();
    if (name) await exec('UPDATE plot_features SET name=?, charge_pct=? WHERE id=? AND project_id=?', [name, n(fd.get(`fpct_${f.id}`)), f.id, p.id]);
  }
  const newName = String(fd.get('new_fname') || '').trim();
  if (newName) {
    try { await exec('INSERT INTO plot_features (project_id, name, charge_pct) VALUES (?,?,?)', [p.id, newName, n(fd.get('new_fpct'))]); } catch { go({ err: 'A feature with that name already exists' }); }
  }
  go({ ok: 'Features saved' });
}

const goTheme = (msg: { err?: string; ok?: string }): never => redirect('/settings?' + (msg.err ? 'err=' + encodeURIComponent(msg.err) : 'ok=' + encodeURIComponent(msg.ok!)) + '#theme');
const putSetting = (k: string, v: string | null, by: string) =>
  exec('INSERT INTO app_settings (k, v, updated_by) VALUES (?,?,?) ON DUPLICATE KEY UPDATE v = VALUES(v), updated_by = VALUES(updated_by), updated_at = NOW()', [k, v, by]);

async function saveTheme__run(fd: FormData) {
  const user = await requireUser('settings.manage');
  const color = String(fd.get('theme_color') || '').trim();
  const accent = String(fd.get('accent_color') || '').trim();
  if (!validHex(color)) goTheme({ err: 'Pick a main colour' });
  if (!validHex(accent)) goTheme({ err: 'Pick a highlight colour' });
  await putSetting('theme_color', color.toUpperCase(), user.username);
  await putSetting('accent_color', accent.toUpperCase(), user.username);
  await logActivity(user.name, 'Theme changed', `${color} / ${accent}`);
  goTheme({ ok: 'Theme colours saved' });
}

const LIMITS = { logo: 500 * 1024, icon: 200 * 1024 };

async function uploadBrandImage__run(fd: FormData) {
  const user = await requireUser('settings.manage');
  const kind = String(fd.get('kind')) === 'icon' ? 'icon' : 'logo';
  const file = fd.get('file');
  if (!(file instanceof File) || file.size === 0) goTheme({ err: `Choose a ${kind} image file` });
  const f = file as File;
  if (f.size > LIMITS[kind]) goTheme({ err: `The ${kind} must be smaller than ${LIMITS[kind] / 1024} KB` });
  const buf = Buffer.from(await f.arrayBuffer());
  const type = sniffImage(buf);
  if (!type) goTheme({ err: 'Use a PNG, JPG, WEBP or ICO image (SVG is not accepted for safety)' });
  await putSetting(kind, `data:${type};base64,${buf.toString('base64')}`, user.username);
  await logActivity(user.name, 'Theme changed', `${kind} uploaded (${Math.max(1, Math.round(f.size / 1024))} KB)`);
  goTheme({ ok: kind === 'logo' ? 'Logo saved: it shows on the sidebar, login and printed documents' : 'Icon saved: it shows in the browser tab and the sidebar' });
}

async function removeBrandImage__run(fd: FormData) {
  const user = await requireUser('settings.manage');
  const kind = String(fd.get('kind')) === 'icon' ? 'icon' : 'logo';
  await putSetting(kind, null, user.username);
  goTheme({ ok: kind === 'logo' ? 'Logo removed' : 'Icon removed' });
}

// Every action is written to the audit log (who, what was entered, result)
export async function saveProject(...args: Parameters<typeof saveProject__run>) {
  return audited('saveProject', saveProject__run, args);
}
export async function addBlock(...args: Parameters<typeof addBlock__run>) {
  return audited('addBlock', addBlock__run, args);
}
export async function saveCategories(...args: Parameters<typeof saveCategories__run>) {
  return audited('saveCategories', saveCategories__run, args);
}
export async function saveFeatures(...args: Parameters<typeof saveFeatures__run>) {
  return audited('saveFeatures', saveFeatures__run, args);
}
export async function saveTheme(...args: Parameters<typeof saveTheme__run>) {
  return audited('saveTheme', saveTheme__run, args);
}
export async function uploadBrandImage(...args: Parameters<typeof uploadBrandImage__run>) {
  return audited('uploadBrandImage', uploadBrandImage__run, args);
}
export async function removeBrandImage(...args: Parameters<typeof removeBrandImage__run>) {
  return audited('removeBrandImage', removeBrandImage__run, args);
}
