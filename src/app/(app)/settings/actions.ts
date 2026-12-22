'use server';
import { audited } from '@/lib/audit';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { exec, one, q, tx } from '@/lib/db';
import type { PoolConnection as Conn } from 'mysql2/promise';
import { isUnit, toMarla, type AreaUnit, type Measures } from '@/lib/units';
import { blockCode, currentProject, logActivity, normPrefix } from '@/lib/project';
import { n } from '@/lib/format';
import { COA_DELETE, setFlag } from '@/lib/settings';
import { sniffImage, validHex } from '@/lib/theme';
import { cleanPaper, cleanStyle } from '@/lib/printstyle-shared';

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
  // total plots changed: add plots of the chosen size in the chosen block, or remove free ones of that size
  let note = '';
  const want = Math.round(Number(String(fd.get('total_plots') ?? '').trim()));
  const have = Number((await one<{ n: number }>('SELECT COUNT(*) AS n FROM plots WHERE project_id = ?', [p.id]))?.n || 0);
  if (fd.get('total_plots') !== null && Number.isFinite(want) && want !== have) {
    if (want < 0) go({ err: 'Total plots cannot be below 0' });
    const diff = want - have;
    const cat = await one<{ id: number; name: string }>('SELECT id, name FROM plot_categories WHERE id = ? AND project_id = ?', [Number(fd.get('plots_cat')), p.id]);
    if (!cat) go({ err: 'Choose the size for the new plots (add one in Plot categories first)' });
    try {
      await tx(async (c) => {
        if (diff > 0) {
          const block = await one<{ id: number }>('SELECT id FROM blocks WHERE id = ? AND project_id = ?', [Number(fd.get('plots_block')), p.id], c);
          if (!block) throw new Error('Choose the block for the new plots (add one in Phases & blocks first)');
          const type = fd.get('plots_type') === 'COMMERCIAL' ? 'COMMERCIAL' : 'RESIDENTIAL';
          const max = await one<{ m: number | null }>("SELECT MAX(CAST(plot_no AS UNSIGNED)) AS m FROM plots WHERE block_id = ? AND plot_no REGEXP '^[0-9]+$'", [block.id], c);
          let next = Number(max?.m || 0) + 1;
          for (let i = 0; i < diff; i++, next++) {
            await exec('INSERT INTO plots (project_id, block_id, category_id, plot_no, type, status) VALUES (?,?,?,?,?,?)', [p.id, block.id, cat!.id, String(next), type, 'AVAILABLE'], c);
          }
          note = ` · ${diff} new ${cat!.name} plot${diff > 1 ? 's' : ''} added (${type === 'COMMERCIAL' ? 'commercial' : 'residential'})`;
        } else {
          const inCat = Number((await one<{ n: number }>('SELECT COUNT(*) AS n FROM plots WHERE category_id = ?', [cat!.id], c))?.n || 0);
          note = ' · ' + (await setCategoryPlots(c, p.id, cat!.id, cat!.name, inCat + diff, null, null));
        }
        await exec('UPDATE projects SET total_plots = (SELECT COUNT(*) FROM plots WHERE project_id = ?) WHERE id = ?', [p.id, p.id], c);
      });
    } catch (e) {
      go({ err: (e as Error).message || 'Could not change the number of plots' });
    }
  }
  await logActivity(user.name, 'Settings', `Project details updated${note}`);
  go({ ok: `Project details saved${note}` });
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

const LIMITS = { logo: 500 * 1024, icon: 200 * 1024, print_logo_files: 700 * 1024, print_logo_vouchers: 700 * 1024 };
type ImgKind = keyof typeof LIMITS;
const imgKind = (v: unknown): ImgKind => (['icon', 'print_logo_files', 'print_logo_vouchers'] as const).find((k) => k === v) || 'logo';
const IMG_NAME: Record<ImgKind, string> = { logo: 'logo', icon: 'icon', print_logo_files: 'picture for file documents', print_logo_vouchers: 'picture for receipts & vouchers' };
const goPrint = (msg: { err?: string; ok?: string }): never => redirect('/settings?' + (msg.err ? 'err=' + encodeURIComponent(msg.err) : 'ok=' + encodeURIComponent(msg.ok!)) + '#print');

async function uploadBrandImage__run(fd: FormData) {
  const user = await requireUser('settings.manage');
  const kind = imgKind(fd.get('kind'));
  const back = kind.startsWith('print_') ? goPrint : goTheme;
  const file = fd.get('file');
  if (!(file instanceof File) || file.size === 0) back({ err: `Choose a ${IMG_NAME[kind]} image file` });
  const f = file as File;
  if (f.size > LIMITS[kind]) back({ err: `The ${IMG_NAME[kind]} must be smaller than ${LIMITS[kind] / 1024} KB` });
  const buf = Buffer.from(await f.arrayBuffer());
  const type = sniffImage(buf);
  if (!type) back({ err: 'Use a PNG, JPG, WEBP or ICO image (SVG is not accepted for safety)' });
  await putSetting(kind, `data:${type};base64,${buf.toString('base64')}`, user.username);
  await logActivity(user.name, 'Theme changed', `${IMG_NAME[kind]} uploaded (${Math.max(1, Math.round(f.size / 1024))} KB)`);
  if (kind.startsWith('print_')) goPrint({ ok: `Saved: the ${IMG_NAME[kind]} is used from now on` });
  goTheme({ ok: kind === 'logo' ? 'Logo saved: it shows on the sidebar, login and printed documents' : 'Icon saved: it shows in the browser tab and the sidebar' });
}

async function removeBrandImage__run(fd: FormData) {
  const user = await requireUser('settings.manage');
  const kind = imgKind(fd.get('kind'));
  await putSetting(kind, null, user.username);
  if (kind.startsWith('print_')) goPrint({ ok: `Removed: the main logo is used again for ${kind === 'print_logo_files' ? 'file documents' : 'receipts & vouchers'}` });
  goTheme({ ok: kind === 'logo' ? 'Logo removed' : 'Icon removed' });
}

async function savePrintStyle__run(fd: FormData) {
  const user = await requireUser('settings.manage');
  let raw: Record<string, unknown> = {};
  try { raw = JSON.parse(String(fd.get('style') || '{}')); } catch { goPrint({ err: 'Could not read the settings, please try again' }); }
  const style = { files: cleanStyle(raw.files, 'files'), vouchers: cleanStyle(raw.vouchers, 'vouchers') };
  await putSetting('print_style', JSON.stringify(style), user.username);
  await logActivity(user.name, 'Print layout changed', `files: ${style.files.show ? `${style.files.size}px ${style.files.align}` : 'no logo'}${style.files.wm ? ' + watermark' : ''} · receipts/vouchers: ${style.vouchers.show ? `${style.vouchers.size}px ${style.vouchers.align}` : 'no logo'}${style.vouchers.wm ? ' + watermark' : ''}`);
  goPrint({ ok: 'Printed document layout saved' });
}

const goPaper = (msg: { err?: string; ok?: string }): never => redirect('/settings?' + (msg.err ? 'err=' + encodeURIComponent(msg.err) : 'ok=' + encodeURIComponent(msg.ok!)) + '#paper');

async function savePaperStyle__run(fd: FormData) {
  const user = await requireUser('settings.manage');
  let raw: Record<string, unknown> = {};
  try { raw = JSON.parse(String(fd.get('paper') || '{}')); } catch { goPaper({ err: 'Could not read the settings, please try again' }); }
  const paper = { files: cleanPaper(raw.files, 'files'), vouchers: cleanPaper(raw.vouchers, 'vouchers') };
  await putSetting('paper_style', JSON.stringify(paper), user.username);
  const f = paper.files, v = paper.vouchers;
  await logActivity(user.name, 'Print layout changed', `letterhead paper ${f.on ? `on (top ${f.top} mm, left ${f.left} mm)` : 'off'} · voucher paper ${v.on ? `on (${v.slips} slips, header ${v.slipTop} mm)` : 'off'}`);
  goPaper({ ok: 'Pre-printed paper settings saved' });
}

async function uploadPaper__run(fd: FormData) {
  const user = await requireUser('settings.manage');
  const kind = fd.get('kind') === 'paper_vouchers' ? 'paper_vouchers' : 'paper_files';
  if (fd.get('remove')) {
    await putSetting(kind, null, user.username);
    goPaper({ ok: 'Paper picture removed' });
  }
  const file = fd.get('file');
  if (!(file instanceof File) || file.size === 0) goPaper({ err: 'Choose a picture of the blank paper' });
  const f = file as File;
  if (f.size > 1800 * 1024) goPaper({ err: 'The picture is too big (max 1.8 MB). Use a smaller scan.' });
  const buf = Buffer.from(await f.arrayBuffer());
  const type = sniffImage(buf);
  if (!type || type === 'image/x-icon') goPaper({ err: 'Use a JPG, PNG or WEBP picture' });
  await putSetting(kind, `data:${type};base64,${buf.toString('base64')}`, user.username);
  await logActivity(user.name, 'Print layout changed', `${kind === 'paper_files' ? 'letterhead' : 'voucher'} paper picture uploaded`);
  goPaper({ ok: 'Paper picture saved: it shows behind the page so you can line things up' });
}

async function saveShareSettings__run(fd: FormData) {
  const user = await requireUser('settings.manage');
  const days = Math.round(Number(fd.get('share_days')));
  if (!(days >= 1 && days <= 365)) redirect('/settings?err=' + encodeURIComponent('Link validity must be 1 to 365 days') + '#whatsapp');
  await putSetting('share_days', String(days), user.username);
  await putSetting('share_footer', String(fd.get('share_footer') || '').trim().slice(0, 300) || null, user.username);
  redirect('/settings?ok=' + encodeURIComponent('WhatsApp settings saved') + '#whatsapp');
}

async function revokeShareLink__run(fd: FormData) {
  const user = await requireUser('settings.manage');
  const id = Number(fd.get('id'));
  await exec('UPDATE share_links SET revoked_at = NOW(), revoked_by = ? WHERE id = ? AND revoked_at IS NULL', [user.username, id]);
  redirect('/settings?ok=' + encodeURIComponent('Link switched off: it no longer opens') + '#whatsapp');
}

const USE_KINDS = ['AMENITY', 'ROAD', 'WASTAGE', 'OTHER'];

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
export async function saveBlockCodes(...args: Parameters<typeof saveBlockCodes__run>) {
  return audited('saveBlockCodes', saveBlockCodes__run, args);
}

// Accounts: allow deleting GL / GSL in Charts of Accounts (off by default)
async function setCoaDelete__run(fd: FormData) {
  const user = await requireUser('settings.manage');
  const on = fd.get('allow_coa_delete') === 'on';
  await setFlag(COA_DELETE, on, user.username);
  redirect('/settings?ok=' + encodeURIComponent(on ? 'Delete buttons for GL and GSL are now turned on' : 'Delete buttons for GL and GSL are turned off') + '#accounts');
}
export async function setCoaDelete(...args: Parameters<typeof setCoaDelete__run>) {
  return audited('setCoaDelete', setCoaDelete__run, args);
}
export async function savePrintStyle(...args: Parameters<typeof savePrintStyle__run>) {
  return audited('savePrintStyle', savePrintStyle__run, args);
}
export async function saveShareSettings(...args: Parameters<typeof saveShareSettings__run>) {
  return audited('saveShareSettings', saveShareSettings__run, args);
}
export async function revokeShareLink(...args: Parameters<typeof revokeShareLink__run>) {
  return audited('revokeShareLink', revokeShareLink__run, args);
}
export async function savePaperStyle(...args: Parameters<typeof savePaperStyle__run>) {
  return audited('savePaperStyle', savePaperStyle__run, args);
}
export async function uploadPaper(...args: Parameters<typeof uploadPaper__run>) {
  return audited('uploadPaper', uploadPaper__run, args);
}
