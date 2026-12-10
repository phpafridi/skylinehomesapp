'use server';
import { audited } from '@/lib/audit';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { exec, one } from '@/lib/db';
import { currentProject, logActivity } from '@/lib/project';

const go = (path: string, msg: { err?: string; ok?: string }): never => {
  const k = msg.err ? 'err' : 'ok';
  redirect(path + (path.includes('?') ? '&' : '?') + k + '=' + encodeURIComponent((msg.err || msg.ok)!));
};

async function updatePlot__run(fd: FormData) {
  const user = await requireUser('plots.manage');
  const project = await currentProject();
  const id = Number(fd.get('id'));
  const back = String(fd.get('back') || '/plots') ;
  const plot = await one<{ status: string; project_id: number }>('SELECT status, project_id FROM plots WHERE id = ?', [id]);
  if (!plot || plot.project_id !== project?.id) go(back, { err: 'Plot not found' });
  const plotNo = String(fd.get('plot_no') || '').trim();
  if (!plotNo) go(back, { err: 'Plot number is required' });
  const sold = plot!.status === 'SOLD' || plot!.status === 'BOOKED';
  try {
    if (sold) {
      // price-related fields are locked once booked; number/street can still be corrected
      await exec('UPDATE plots SET plot_no = ?, street = ? WHERE id = ?', [plotNo, String(fd.get('street') || '').trim() || null, id]);
    } else {
      await exec('UPDATE plots SET plot_no = ?, street = ?, block_id = ?, category_id = ?, feature_id = ?, type = ? WHERE id = ?', [
        plotNo, String(fd.get('street') || '').trim() || null, Number(fd.get('block_id')), Number(fd.get('category_id')),
        Number(fd.get('feature_id') || 0) || null, fd.get('type') === 'COMMERCIAL' ? 'COMMERCIAL' : 'RESIDENTIAL', id,
      ]);
    }
  } catch (e) {
    go(back, { err: String((e as Error).message).includes('Duplicate') ? 'That plot number already exists in this block' : (e as Error).message });
  }
  await logActivity(user.name, 'Plot updated', `Plot ${plotNo}`);
  go(back, { ok: `Plot ${plotNo} saved` });
}

async function setPlotBlocked__run(fd: FormData) {
  await requireUser('plots.manage');
  const id = Number(fd.get('id'));
  const back = String(fd.get('back') || '/plots');
  const to = fd.get('to') === 'BLOCKED' ? 'BLOCKED' : 'AVAILABLE';
  const r = await exec("UPDATE plots SET status = ? WHERE id = ? AND status IN ('AVAILABLE','BLOCKED')", [to, id]);
  if (!r.affectedRows) go(back, { err: 'Only available plots can be put on hold' });
  go(back, { ok: to === 'BLOCKED' ? 'Plot put on hold (not for sale)' : 'Plot is available again' });
}

async function addPlots__run(fd: FormData) {
  const user = await requireUser('plots.manage');
  const project = await currentProject();
  if (!project) go('/plots', { err: 'No project' });
  const blockId = Number(fd.get('block_id'));
  const catId = Number(fd.get('category_id'));
  const from = Number(fd.get('from'));
  const to = Number(fd.get('to'));
  const prefix = String(fd.get('prefix') || '').trim();
  if (!(from > 0 && to >= from && to - from < 2000)) go('/plots', { err: 'Enter a valid number range (up to 2000 plots at once)' });
  const rows: (string | number | null)[][] = [];
  for (let i = from; i <= to; i++) rows.push([project!.id, blockId, catId, prefix + i, fd.get('type') === 'COMMERCIAL' ? 'COMMERCIAL' : 'RESIDENTIAL', Number(fd.get('feature_id') || 0) || null]);
  const { pool } = await import('@/lib/db');
  try {
    await pool.query('INSERT INTO plots (project_id, block_id, category_id, plot_no, type, feature_id) VALUES ?', [rows]);
  } catch (e) {
    go('/plots', { err: String((e as Error).message).includes('Duplicate') ? 'Some of these plot numbers already exist in that block' : (e as Error).message });
  }
  await logActivity(user.name, 'Plots added', `${rows.length} plots (${prefix}${from}–${prefix}${to})`);
  go(`/plots?block=${blockId}`, { ok: `${rows.length} plots added` });
}

// Every action is written to the audit log (who, what was entered, result)
export async function updatePlot(...args: Parameters<typeof updatePlot__run>) {
  return audited('updatePlot', updatePlot__run, args);
}
export async function setPlotBlocked(...args: Parameters<typeof setPlotBlocked__run>) {
  return audited('setPlotBlocked', setPlotBlocked__run, args);
}
export async function addPlots(...args: Parameters<typeof addPlots__run>) {
  return audited('addPlots', addPlots__run, args);
}
