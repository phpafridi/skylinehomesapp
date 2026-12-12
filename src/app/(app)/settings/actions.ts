'use server';
import { audited } from '@/lib/audit';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { exec, one, q, tx } from '@/lib/db';
import type { PoolConnection as Conn } from 'mysql2/promise';
import { isUnit, toMarla, type AreaUnit, type Measures } from '@/lib/units';
import { blockCode, currentProject, logActivity, normPrefix } from '@/lib/project';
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
    'UPDATE projects SET name=?, reg_prefix=?, city=?, address=?, phone=?, possession_pct=?, application_text=?, oath_text=? WHERE id=?',
    [name, normPrefix(String(fd.get('reg_prefix') || '').trim() || p.reg_prefix), String(fd.get('city') || '').trim() || null, String(fd.get('address') || '').trim() || null,
      String(fd.get('phone') || '').trim() || null, n(fd.get('possession_pct')),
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
  const code = (String(fd.get('code') || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 10)) || blockCode(name, phase);
  try { await exec('INSERT INTO blocks (project_id, phase, name, code) VALUES (?,?,?,?)', [p.id, phase, name, code]); } catch { go({ err: 'That block already exists' }); }
  go({ ok: `Block ${name} added. Add its plots on the Plots page.` });
}

/**
 * Make a category have `target` plots: add new plots (next numbers in the block) or remove free ones
 * (never booked, not reserved, highest numbers first). Returns a short note of what changed.
 */
async function setCategoryPlots(c: Conn, projectId: number, catId: number, catName: string, target: number, blockId: number | null, type: string | null) {
  const have = await q<{ id: number }>('SELECT id FROM plots WHERE category_id = ?', [catId], c);
  const diff = target - have.length;
  if (diff === 0) return '';
  if (diff > 0) {
    // put new plots where this category's plots already are (or the chosen block)
    const where = await one<{ block_id: number; type: string }>(
      'SELECT block_id, type FROM plots WHERE category_id = ? GROUP BY block_id, type ORDER BY COUNT(*) DESC LIMIT 1', [catId], c);
    const block = where?.block_id ?? blockId;
    if (!block) throw new Error(`Choose a block for the new ${catName} plots`);
    const ptype = where?.type ?? (type === 'COMMERCIAL' ? 'COMMERCIAL' : 'RESIDENTIAL');
    const max = await one<{ m: number | null }>("SELECT MAX(CAST(plot_no AS UNSIGNED)) AS m FROM plots WHERE block_id = ? AND plot_no REGEXP '^[0-9]+$'", [block], c);
    let next = Number(max?.m || 0) + 1;
    for (let i = 0; i < diff; i++, next++) {
      await exec('INSERT INTO plots (project_id, block_id, category_id, plot_no, type, status) VALUES (?,?,?,?,?,?)', [projectId, block, catId, String(next), ptype, 'AVAILABLE'], c);
    }
    return `${catName}: ${diff} plot${diff > 1 ? 's' : ''} added`;
  }
  const free = await q<{ id: number }>(
    `SELECT p.id FROM plots p
      WHERE p.category_id = ? AND p.status = 'AVAILABLE'
        AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.plot_id = p.id)
        AND NOT EXISTS (SELECT 1 FROM plot_reservations r WHERE r.plot_id = p.id AND r.status = 'ACTIVE' AND r.reserved_until >= CURDATE())
      ORDER BY CAST(p.plot_no AS UNSIGNED) DESC, p.plot_no DESC LIMIT ?`, [catId, -diff], c);
  if (free.length < -diff) throw new Error(`${catName}: only ${free.length} plot(s) are free to remove (the others are booked, sold, on hold, reserved or have a file history). Lowest possible: ${have.length - free.length}`);
  for (const f of free) {
    await exec('DELETE FROM plot_reservations WHERE plot_id = ?', [f.id], c);
    await exec('DELETE FROM plots WHERE id = ?', [f.id], c);
  }
  return `${catName}: ${-diff} free plot${-diff > 1 ? 's' : ''} removed`;
}

async function saveCategories__run(fd: FormData) {
  const { user, p } = await ctx();
  const cats = await q<{ id: number; name: string }>('SELECT id, name FROM plot_categories WHERE project_id = ?', [p.id]);
  const notes: string[] = [];
  try {
    await tx(async (c) => {
      for (const cat of cats) {
        if (fd.get(`del_${cat.id}`) === 'on') {
          const used = await q<{ n: number }>('SELECT COUNT(*) AS n FROM plots WHERE category_id = ?', [cat.id], c);
          if (Number(used[0]?.n)) throw new Error('A category that has plots cannot be deleted. Set its plots to 0 first (only free plots can be removed).');
          await exec('DELETE FROM plot_categories WHERE id = ? AND project_id = ?', [cat.id, p.id], c);
          continue;
        }
        const name = String(fd.get(`name_${cat.id}`) || '').trim();
        if (!name) continue;
        if (!(n(fd.get(`size_${cat.id}`)) > 0)) throw new Error(`Size of ${name} must be more than 0 Marla`);
        await exec('UPDATE plot_categories SET name=?, size_marla=?, base_price=?, development_charges=? WHERE id=? AND project_id=?', [
          name, n(fd.get(`size_${cat.id}`)), n(fd.get(`price_${cat.id}`)), n(fd.get(`dev_${cat.id}`)), cat.id, p.id,
        ], c);
        const raw = String(fd.get(`count_${cat.id}`) ?? '').trim();
        if (raw !== '') {
          const target = Math.round(n(raw));
          if (target < 0 || target > 5000) throw new Error(`${name}: number of plots must be between 0 and 5000`);
          const note = await setCategoryPlots(c, p.id, cat.id, name, target, null, null);
          if (note) notes.push(note);
        }
      }
      const newName = String(fd.get('new_name') || '').trim();
      if (newName) {
        if (!(n(fd.get('new_size')) > 0)) throw new Error(`Size of ${newName} must be more than 0 Marla`);
        const count = Math.round(n(fd.get('new_count')));
        if (count > 0 && !(n(fd.get('new_price')) > 0)) throw new Error(`Enter the plot price for ${newName}`);
        let id = 0;
        try {
          id = (await exec('INSERT INTO plot_categories (project_id, name, size_marla, base_price, development_charges) VALUES (?,?,?,?,?)', [p.id, newName, n(fd.get('new_size')), n(fd.get('new_price')), n(fd.get('new_dev'))], c)).insertId;
        } catch { throw new Error('A category with that name already exists'); }
        if (count > 0) notes.push(await setCategoryPlots(c, p.id, id, newName, count, Number(fd.get('new_block')) || null, String(fd.get('new_type') || '')));
      }
      // the project's plot count is always the real number of plots
      await exec('UPDATE projects SET total_plots = (SELECT COUNT(*) FROM plots WHERE project_id = ?) WHERE id = ?', [p.id, p.id], c);
    });
  } catch (e) {
    go({ err: (e as Error).message });
  }
  await logActivity(user.name, 'Settings', 'Plot categories updated' + (notes.length ? ': ' + notes.join('; ') : ''));
  go({ ok: 'Categories saved' + (notes.length ? '. ' + notes.join('. ') : '') + '. New prices apply to new bookings only.' });
}

async function saveFeatures__run(fd: FormData) {
  const { p } = await ctx();
  const feats = await q<{ id: number }>('SELECT id FROM plot_features WHERE project_id = ?', [p.id]);
  for (const f of feats) {
    if (fd.get(`fdel_${f.id}`) === 'on') {
      const used = await q<{ n: number }>('SELECT COUNT(*) AS n FROM plots WHERE feature_id = ?', [f.id]);
      if (Number(used[0]?.n)) go({ err: 'A feature used on plots cannot be deleted. Change those plots first.' });
      await exec('DELETE FROM plot_features WHERE id = ? AND project_id = ?', [f.id, p.id]);
      continue;
    }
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

const USE_KINDS = ['AMENITY', 'ROAD', 'WASTAGE', 'OTHER'];

async function saveLandProfile__run(fd: FormData) {
  const user = await requireUser('settings.manage');
  const p = await currentProject();
  if (!p) redirect('/setup');
  const back = (m: string, ok = false) => redirect('/settings?' + (ok ? 'ok=' : 'err=') + encodeURIComponent(m) + '#land');
  const m: Measures = { marlaSqft: n(fd.get('marla_sqft')), kanalMarla: n(fd.get('kanal_marla')) };
  if (!(m.marlaSqft >= 100 && m.marlaSqft <= 1000)) back('1 Marla must be between 100 and 1,000 sq ft (e.g. 225 or 272.25)');
  if (!(m.kanalMarla >= 1 && m.kanalMarla <= 100)) back('Marla in a Kanal must be between 1 and 100 (normally 20)');
  const value = n(fd.get('land_value'));
  const unit = isUnit(fd.get('land_unit')) ? (fd.get('land_unit') as AreaUnit) : 'KANAL';
  const cost = n(fd.get('land_cost'));
  if (!(value > 0)) back('Total land must be more than 0');
  if (cost < 0) back('Land cost cannot be negative');
  let uses: { name: string; kind: string; area: string | number; unit?: string; notes?: string }[] = [];
  try { uses = JSON.parse(String(fd.get('uses') || '[]')); } catch { back('Could not read the land uses'); }
  const clean = uses.filter((u) => String(u.name || '').trim()).map((u) => {
    const v = Number(String(u.area || 0).replace(/,/g, '')) || 0;
    const un: AreaUnit = isUnit(u.unit) ? u.unit : 'KANAL';
    return { name: String(u.name).trim().slice(0, 80), kind: USE_KINDS.includes(u.kind) ? u.kind : 'OTHER', value: v, unit: un,
      kanal: toMarla(v, un, m) / m.kanalMarla, notes: String(u.notes || '').trim().slice(0, 255) || null };
  });
  if (clean.some((u) => u.value < 0)) back('An area cannot be negative');
  const totalKanal = toMarla(value, unit, m) / m.kanalMarla;
  await tx(async (c) => {
    await exec('UPDATE projects SET marla_sqft = ?, kanal_marla = ?, land_area_value = ?, land_area_unit = ?, total_area_kanal = ?, land_cost = ? WHERE id = ?',
      [m.marlaSqft, m.kanalMarla, value, unit, Math.round(totalKanal * 100) / 100, cost, p!.id], c);
    await exec('DELETE FROM project_land_uses WHERE project_id = ?', [p!.id], c);
    for (const u of clean) await exec('INSERT INTO project_land_uses (project_id, name, kind, area_kanal, area_value, area_unit, notes) VALUES (?,?,?,?,?,?,?)',
      [p!.id, u.name, u.kind, Math.round(u.kanal * 100) / 100, u.value, u.unit, u.notes], c);
  });
  await logActivity(user.name, 'Land profile saved', `${value} ${unit} · 1 Marla = ${m.marlaSqft} sq ft · cost Rs ${cost.toLocaleString('en-US')} · ${clean.length} land uses`);
  back('Land profile saved', true);
}

async function saveBlockCodes__run(fd: FormData) {
  const user = await requireUser('settings.manage');
  const p = await currentProject();
  if (!p) redirect('/setup');
  const blocks = await q<{ id: number; plots: number }>('SELECT b.id, (SELECT COUNT(*) FROM plots x WHERE x.block_id = b.id) AS plots FROM blocks b WHERE b.project_id = ?', [p!.id]);
  const codes = new Map<number, string>();
  const names = new Map<number, string>();
  for (const b of blocks) {
    if (fd.get(`bdel_${b.id}`) === 'on') {
      if (Number(b.plots)) redirect('/settings?err=' + encodeURIComponent('A block with plots cannot be deleted') + '#blocks');
      await exec('DELETE FROM blocks WHERE id = ? AND project_id = ?', [b.id, p!.id]);
      continue;
    }
    const nm = String(fd.get(`bname_${b.id}`) || '').trim();
    if (nm) names.set(b.id, nm.slice(0, 60));
    const v = String(fd.get(`code_${b.id}`) || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 10);
    if (!v) redirect('/settings?err=' + encodeURIComponent('Every block needs a code (e.g. A)') + '#blocks');
    codes.set(b.id, v);
  }
  if (new Set(codes.values()).size !== codes.size) redirect('/settings?err=' + encodeURIComponent('Two blocks have the same code') + '#blocks');
  try {
    for (const [id, code] of codes) await exec('UPDATE blocks SET code = ?, name = COALESCE(?, name) WHERE id = ?', [code, names.get(id) ?? null, id]);
  } catch { redirect('/settings?err=' + encodeURIComponent('Two blocks in the same phase have the same name') + '#blocks'); }
  await logActivity(user.name, 'Settings', 'Blocks changed');
  redirect('/settings?ok=' + encodeURIComponent('Blocks saved. New files get numbers like ' + normPrefix(p!.reg_prefix) + [...codes.values()][0] + '/0001') + '#blocks');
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
export async function saveLandProfile(...args: Parameters<typeof saveLandProfile__run>) {
  return audited('saveLandProfile', saveLandProfile__run, args);
}
export async function saveBlockCodes(...args: Parameters<typeof saveBlockCodes__run>) {
  return audited('saveBlockCodes', saveBlockCodes__run, args);
}
