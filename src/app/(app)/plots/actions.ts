'use server';
import { audited } from '@/lib/audit';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { exec, one } from '@/lib/db';
import { currentProject, logActivity } from '@/lib/project';
import { todayIso } from '@/lib/format';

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

const safeBack = (v: FormDataEntryValue | null, dflt: string) => { const b = String(v || ''); return b.startsWith('/') && !b.startsWith('//') ? b : dflt; };

async function reservePlot__run(fd: FormData) {
  const user = await requireUser('plots.reserve');
  const project = await currentProject();
  const plotId = Number(fd.get('plot_id'));
  const back = safeBack(fd.get('back'), `/plots?sel=${plotId}`);
  const name = String(fd.get('name') || '').trim();
  const cnicRaw = String(fd.get('cnic') || '').replace(/\D/g, '');
  const phone = String(fd.get('phone') || '').trim() || null;
  const until = String(fd.get('until') || '');
  const token = Number(String(fd.get('token') || '0').replace(/,/g, '')) || 0;
  const notes = String(fd.get('notes') || '').trim() || null;
  if (name.length < 2) go(back, { err: 'Reserved for: enter the person’s name' });
  if (cnicRaw && cnicRaw.length !== 13) go(back, { err: 'CNIC must be 13 digits, or leave it empty' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until)) go(back, { err: 'Reserved until: choose a date' });
  const today = todayIso();
  if (until < today) go(back, { err: 'Reserved until: the date must be today or later' });
  const plot = await one<{ status: string; project_id: number; plot_no: string }>('SELECT status, project_id, plot_no FROM plots WHERE id = ?', [plotId]);
  if (!plot || plot.project_id !== project?.id) go(back, { err: 'Plot not found' });
  if (plot!.status !== 'AVAILABLE') go(back, { err: 'Only an available plot can be reserved' });
  const active = await one<{ name: string }>("SELECT name FROM plot_reservations WHERE plot_id = ? AND status = 'ACTIVE' AND reserved_until >= CURDATE()", [plotId]);
  if (active) go(back, { err: `Plot is already reserved for ${active.name}` });
  // close any old reservation that has run out
  await exec("UPDATE plot_reservations SET status = 'CANCELLED', closed_at = NOW(), closed_by_name = 'expired' WHERE plot_id = ? AND status = 'ACTIVE'", [plotId]);
  const cnic = cnicRaw ? `${cnicRaw.slice(0, 5)}-${cnicRaw.slice(5, 12)}-${cnicRaw.slice(12)}` : null;
  await exec('INSERT INTO plot_reservations (project_id, plot_id, name, cnic, phone, reserved_until, token_amount, notes, created_by_name) VALUES (?,?,?,?,?,?,?,?,?)',
    [project!.id, plotId, name, cnic, phone, until, token, notes, user.name]);
  await logActivity(user.name, 'Plot reserved', `Plot ${plot!.plot_no} for ${name} until ${until}`);
  go(back, { ok: `Plot ${plot!.plot_no} reserved for ${name} until ${until}` });
}

async function extendReservation__run(fd: FormData) {
  const user = await requireUser('plots.reserve');
  const id = Number(fd.get('id'));
  const back = safeBack(fd.get('back'), '/bookings?s=RESERVED');
  const until = String(fd.get('until') || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until) || until < todayIso()) go(back, { err: 'Choose a new date, today or later' });
  const r = await one<{ name: string; plot_id: number; status: string }>('SELECT name, plot_id, status FROM plot_reservations WHERE id = ?', [id]);
  if (!r || r.status !== 'ACTIVE') go(back, { err: 'This reservation is closed' });
  const p = await one<{ status: string }>('SELECT status FROM plots WHERE id = ?', [r!.plot_id]);
  if (p?.status !== 'AVAILABLE') go(back, { err: 'The plot is no longer available' });
  await exec('UPDATE plot_reservations SET reserved_until = ? WHERE id = ?', [until, id]);
  await logActivity(user.name, 'Reservation extended', `${r!.name} until ${until}`);
  go(back, { ok: `Reservation for ${r!.name} extended until ${until}` });
}

async function cancelReservation__run(fd: FormData) {
  const user = await requireUser('plots.reserve');
  const id = Number(fd.get('id'));
  const back = safeBack(fd.get('back'), '/bookings?s=RESERVED');
  const r = await one<{ name: string }>("SELECT name FROM plot_reservations WHERE id = ? AND status = 'ACTIVE'", [id]);
  if (!r) go(back, { err: 'This reservation is already closed' });
  await exec("UPDATE plot_reservations SET status = 'CANCELLED', closed_at = NOW(), closed_by_name = ? WHERE id = ?", [user.name, id]);
  await logActivity(user.name, 'Reservation cancelled', r!.name);
  go(back, { ok: `Reservation for ${r!.name} cancelled. The plot is free for anyone.` });
}

async function deletePlot__run(fd: FormData) {
  const user = await requireUser('plots.manage');
  const project = await currentProject();
  const id = Number(fd.get('id'));
  const back = safeBack(fd.get('back'), '/plots');
  const plot = await one<{ status: string; project_id: number; plot_no: string }>('SELECT status, project_id, plot_no FROM plots WHERE id = ?', [id]);
  if (!plot || plot.project_id !== project?.id) go(back, { err: 'Plot not found' });
  if (!['AVAILABLE', 'BLOCKED'].includes(plot!.status)) go(back, { err: 'A booked or sold plot cannot be deleted' });
  const used = await one<{ n: number }>('SELECT COUNT(*) AS n FROM bookings WHERE plot_id = ?', [id]);
  if (Number(used?.n)) go(back, { err: 'This plot has bookings in its history (e.g. a cancelled file), so it is kept' });
  await exec('DELETE FROM plot_reservations WHERE plot_id = ?', [id]);
  await exec('DELETE FROM plots WHERE id = ?', [id]);
  await logActivity(user.name, 'Plot deleted', `Plot ${plot!.plot_no}`);
  go(back, { ok: `Plot ${plot!.plot_no} deleted` });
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
export async function reservePlot(...args: Parameters<typeof reservePlot__run>) {
  return audited('reservePlot', reservePlot__run, args);
}
export async function extendReservation(...args: Parameters<typeof extendReservation__run>) {
  return audited('extendReservation', extendReservation__run, args);
}
export async function cancelReservation(...args: Parameters<typeof cancelReservation__run>) {
  return audited('cancelReservation', cancelReservation__run, args);
}
export async function deletePlot(...args: Parameters<typeof deletePlot__run>) {
  return audited('deletePlot', deletePlot__run, args);
}
