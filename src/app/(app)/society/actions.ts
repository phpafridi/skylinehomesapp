'use server';
import { audited } from '@/lib/audit';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { exec, one, q, tx } from '@/lib/db';
import { readEntry, postEntry } from '@/lib/entries';
import { addPlotsToBlock, measuresOf, syncLandTotals } from '@/lib/land';
import { blockCode, currentProject, logActivity } from '@/lib/project';
import { paymentEntry } from '@/lib/suggest';
import { cashCode } from '@/lib/suggest-server';
import { isUnit, toMarla, type AreaUnit } from '@/lib/units';

const go = (m: { ok?: string; err?: string; f?: string }, hash = ''): never =>
  redirect('/society?' + (m.err ? `err=${encodeURIComponent(m.err)}${m.f ? '&f=' + m.f : ''}` : `ok=${encodeURIComponent(m.ok!)}`) + hash);
const n = (v: unknown) => Number(String(v ?? '').replace(/,/g, '')) || 0;
const USE_KINDS = ['AMENITY', 'ROAD', 'WASTAGE', 'OTHER'];

async function ctx() {
  const user = await requireUser('settings.manage');
  const p = await currentProject();
  if (!p) redirect('/setup');
  return { user, p: p! };
}

/** Measures and land uses. Total land and cost come from the purchases. */
async function saveLandProfile__run(fd: FormData) {
  const { user, p } = await ctx();
  const marlaSqft = n(fd.get('marla_sqft'));
  const kanalMarla = n(fd.get('kanal_marla'));
  if (!(marlaSqft >= 100 && marlaSqft <= 1000)) go({ err: '1 Marla must be between 100 and 1,000 sq ft (e.g. 225 or 272.25)' }, '#land');
  if (!(kanalMarla >= 1 && kanalMarla <= 100)) go({ err: 'Marla in a Kanal must be between 1 and 100 (normally 20)' }, '#land');
  const m = { marlaSqft, kanalMarla };
  let uses: { name: string; kind: string; area: string | number; unit?: string; notes?: string; purchaseId?: number | null }[] = [];
  try { uses = JSON.parse(String(fd.get('uses') || '[]')); } catch { go({ err: 'Could not read the land uses' }, '#land'); }
  const clean = uses.filter((u) => String(u.name || '').trim()).map((u) => {
    const unit: AreaUnit = isUnit(u.unit) ? u.unit : 'KANAL';
    return { name: String(u.name).trim().slice(0, 80), kind: USE_KINDS.includes(u.kind) ? u.kind : 'OTHER', value: n(u.area), unit,
      kanal: Math.round((toMarla(n(u.area), unit, m) / kanalMarla) * 100) / 100, notes: String(u.notes || '').trim().slice(0, 255) || null, pid: Number(u.purchaseId) || null };
  });
  if (clean.some((u) => u.value < 0)) go({ err: 'An area cannot be negative' }, '#land');
  await tx(async (c) => {
    await exec('UPDATE projects SET marla_sqft = ?, kanal_marla = ? WHERE id = ?', [marlaSqft, kanalMarla, p.id], c);
    await exec('DELETE FROM project_land_uses WHERE project_id = ?', [p.id], c);
    for (const u of clean) await exec('INSERT INTO project_land_uses (project_id, name, kind, area_kanal, area_value, area_unit, notes, purchase_id) VALUES (?,?,?,?,?,?,?,?)',
      [p.id, u.name, u.kind, u.kanal, u.value, u.unit, u.notes, u.pid], c);
    const has = await one<{ n: number }>('SELECT COUNT(*) AS n FROM land_purchases WHERE project_id = ?', [p.id], c);
    if (Number(has?.n)) await syncLandTotals(c, p.id); // totals use the (maybe new) measures
    else {
      // no purchases yet (very old project): the typed total becomes the first purchase
      const value = n(fd.get('land_value'));
      const unit: AreaUnit = isUnit(fd.get('land_unit')) ? (fd.get('land_unit') as AreaUnit) : 'KANAL';
      if (value > 0) {
        await exec("INSERT INTO land_purchases (project_id, purchase_date, title, area_value, area_unit, cost, created_by_name) VALUES (?, CURDATE(), 'Original land', ?, ?, ?, ?)", [p.id, value, unit, n(fd.get('land_cost')), user.name], c);
        await syncLandTotals(c, p.id);
      }
    }
  });
  await logActivity(user.name, 'Land profile saved', `1 Marla = ${marlaSqft} sq ft · ${clean.length} land uses`);
  go({ ok: 'Land profile saved' }, '#land');
}

type PlotIn = { catId: string | number; count: string | number; block: string; type: string };
type UseIn = { name: string; kind: string; area: string | number; unit?: string };

async function addLandPurchase__run(fd: FormData) {
  const { user, p } = await ctx();
  const date = String(fd.get('date') || '');
  const title = String(fd.get('title') || '').trim().slice(0, 120);
  const value = n(fd.get('area_value'));
  const unit: AreaUnit = isUnit(fd.get('area_unit')) ? (fd.get('area_unit') as AreaUnit) : 'KANAL';
  const cost = n(fd.get('cost'));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) go({ err: 'Choose the purchase date', f: 'date' }, '#buy');
  if (!title) go({ err: 'Give the purchase a name', f: 'title' }, '#buy');
  if (!(value > 0)) go({ err: 'Area bought must be more than 0', f: 'area_value' }, '#buy');
  if (cost < 0) go({ err: 'Price paid cannot be negative', f: 'cost' }, '#buy');
  let plots: PlotIn[] = []; let uses: UseIn[] = [];
  try { plots = JSON.parse(String(fd.get('plots') || '[]')); uses = JSON.parse(String(fd.get('uses') || '[]')); } catch { go({ err: 'Could not read the plots or land uses' }, '#buy'); }
  const m = await measuresOf(p.id);
  const cats = await q<{ id: number; name: string }>('SELECT id, name FROM plot_categories WHERE project_id = ?', [p.id]);
  const blocks = await q<{ id: number }>('SELECT id FROM blocks WHERE project_id = ?', [p.id]);
  const rows = plots.map((r) => ({ cat: Number(r.catId), count: Math.round(n(r.count)), block: r.block, type: r.type })).filter((r) => r.count > 0);
  for (const r of rows) {
    if (!cats.some((c) => c.id === r.cat)) go({ err: 'Choose a plot size for the new plots' }, '#buy');
    if (r.count > 5000) go({ err: 'Too many plots in one row' }, '#buy');
    if (r.block !== 'new' && !blocks.some((b) => String(b.id) === String(r.block))) go({ err: 'Choose a block for the new plots' }, '#buy');
  }
  const wantNew = rows.some((r) => r.block === 'new');
  const nbName = String(fd.get('new_block_name') || '').trim().slice(0, 60);
  const nbPhase = String(fd.get('new_block_phase') || '').trim().slice(0, 30) || 'A';
  if (wantNew && !nbName) go({ err: 'Name the new block', f: 'new_block_name' }, '#buy');
  const label = `${title} · ${value} ${unit.toLowerCase()}`;
  const entry = readEntry(fd, user, paymentEntry({ amount: cost, mode: 'CASH', cash: await cashCode(), bank: null, to: 1001001, label }));
  const notes: string[] = [];
  try {
    await tx(async (c) => {
      const { insertId: pid } = await exec('INSERT INTO land_purchases (project_id, purchase_date, title, area_value, area_unit, cost, seller, notes, created_by_name) VALUES (?,?,?,?,?,?,?,?,?)',
        [p.id, date, title, value, unit, cost, String(fd.get('seller') || '').trim() || null, String(fd.get('notes') || '').trim().slice(0, 500) || null, user.name], c);
      let newBlockId: number | null = null;
      if (wantNew) {
        const code = (String(fd.get('new_block_code') || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 10)) || blockCode(nbName, nbPhase);
        if (await one('SELECT id FROM blocks WHERE project_id = ? AND (code = ? OR (phase = ? AND name = ?))', [p.id, code, nbPhase, nbName], c)) throw new Error(`A block named ${nbName} or with code ${code} already exists`);
        newBlockId = (await exec('INSERT INTO blocks (project_id, phase, name, code) VALUES (?,?,?,?)', [p.id, nbPhase, nbName, code], c)).insertId;
        notes.push(`new block ${nbName} (${code})`);
      }
      for (const r of rows) {
        const blockId = r.block === 'new' ? newBlockId! : Number(r.block);
        const { first, last } = await addPlotsToBlock(c, { projectId: p.id, blockId, catId: r.cat, count: r.count, type: r.type, purchaseId: pid });
        notes.push(`${r.count} × ${cats.find((x) => x.id === r.cat)?.name} (plots ${first}–${last})`);
      }
      for (const u of uses.filter((x) => String(x.name || '').trim() && n(x.area) > 0)) {
        const un: AreaUnit = isUnit(u.unit) ? u.unit : 'KANAL';
        await exec('INSERT INTO project_land_uses (project_id, name, kind, area_kanal, area_value, area_unit, purchase_id) VALUES (?,?,?,?,?,?,?)',
          [p.id, String(u.name).trim().slice(0, 80), USE_KINDS.includes(u.kind) ? u.kind : 'OTHER', Math.round((toMarla(n(u.area), un, m) / m.kanalMarla) * 100) / 100, n(u.area), un, pid], c);
      }
      await syncLandTotals(c, p.id);
      await exec('UPDATE projects SET total_plots = (SELECT COUNT(*) FROM plots WHERE project_id = ?) WHERE id = ?', [p.id, p.id], c);
      if (cost > 0) {
        const v = await postEntry(c, entry, { date, payee: String(fd.get('seller') || '').trim() || title, user: user.username, source: 'LAND' });
        if (v) { await exec('UPDATE land_purchases SET voucher_id = ? WHERE id = ?', [v.id, pid], c); notes.push(`voucher ${v.refNo}`); }
      }
    });
  } catch (e) {
    go({ err: (e as Error).message }, '#buy');
  }
  await logActivity(user.name, 'Land purchased', `${label} · Rs ${cost.toLocaleString('en-US')}${notes.length ? ' · ' + notes.join(', ') : ''}`);
  go({ ok: `${title} saved: ${value} ${unit.toLowerCase()} for Rs ${cost.toLocaleString('en-US')}${notes.length ? '. Added ' + notes.join(', ') : ''}` });
}

async function updateLandPurchase__run(fd: FormData) {
  const { user, p } = await ctx();
  const id = Number(fd.get('id'));
  const value = n(fd.get('area_value'));
  const unit: AreaUnit = isUnit(fd.get('area_unit')) ? (fd.get('area_unit') as AreaUnit) : 'KANAL';
  const date = String(fd.get('date') || '');
  const title = String(fd.get('title') || '').trim().slice(0, 120);
  if (!(value > 0)) go({ err: 'Area must be more than 0' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !title) go({ err: 'Date and name are required' });
  const row = await one('SELECT id FROM land_purchases WHERE id = ? AND project_id = ?', [id, p.id]);
  if (!row) go({ err: 'Purchase not found' });
  await tx(async (c) => {
    await exec('UPDATE land_purchases SET purchase_date = ?, title = ?, area_value = ?, area_unit = ?, cost = ?, seller = ?, notes = ? WHERE id = ?',
      [date, title, value, unit, Math.max(0, n(fd.get('cost'))), String(fd.get('seller') || '').trim() || null, String(fd.get('notes') || '').trim().slice(0, 500) || null, id], c);
    await syncLandTotals(c, p.id);
  });
  await logActivity(user.name, 'Land purchase edited', `${title} · ${value} ${unit}`);
  go({ ok: `${title} saved` });
}

async function deleteLandPurchase__run(fd: FormData) {
  const { user, p } = await ctx();
  const id = Number(fd.get('id'));
  const row = await one<{ title: string; voucher_id: number | null }>('SELECT title, voucher_id FROM land_purchases WHERE id = ? AND project_id = ?', [id, p.id]);
  if (!row) go({ err: 'Purchase not found' });
  const count = await one<{ n: number }>('SELECT COUNT(*) AS n FROM land_purchases WHERE project_id = ?', [p.id]);
  if (Number(count?.n) <= 1) go({ err: 'The only land purchase cannot be deleted. Edit it instead.' });
  const plots = await one<{ n: number }>('SELECT COUNT(*) AS n FROM plots WHERE purchase_id = ?', [id]);
  if (Number(plots?.n)) go({ err: `This purchase added ${plots!.n} plots. Remove them first (Plot categories → lower the number), then delete it.` });
  await tx(async (c) => {
    await exec('DELETE FROM project_land_uses WHERE purchase_id = ?', [id], c);
    await exec('DELETE FROM land_purchases WHERE id = ?', [id], c);
    await syncLandTotals(c, p.id);
  });
  await logActivity(user.name, 'Land purchase deleted', row!.title);
  go({ ok: `${row!.title} deleted${row!.voucher_id ? '. Its voucher is still in Accounts: trash or reverse it there if needed.' : ''}` });
}

// Every action is written as name__run and exported through audited() so it lands in the audit log.
export async function saveLandProfile(...args: Parameters<typeof saveLandProfile__run>) {
  return audited('saveLandProfile', saveLandProfile__run, args);
}
export async function addLandPurchase(...args: Parameters<typeof addLandPurchase__run>) {
  return audited('addLandPurchase', addLandPurchase__run, args);
}
export async function updateLandPurchase(...args: Parameters<typeof updateLandPurchase__run>) {
  return audited('updateLandPurchase', updateLandPurchase__run, args);
}
export async function deleteLandPurchase(...args: Parameters<typeof deleteLandPurchase__run>) {
  return audited('deleteLandPurchase', deleteLandPurchase__run, args);
}
