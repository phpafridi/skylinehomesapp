import 'server-only';
import { cleanForm, ipFrom } from './security';
import { headers } from 'next/headers';
import { exec } from './db';
import { getUser, type SessionUser } from './auth';

// Readable names for actions in the audit log
const LABELS: Record<string, string> = {
  addLandPurchase: 'Land: buy more land',
  updateLandPurchase: 'Land: edit purchase',
  deleteLandPurchase: 'Land: delete purchase',
  deletePlot: 'Plot: delete',
  updateCustomer: 'Customer: edit',
  runMigrations: 'Database: apply updates',
  resetDatabase: 'Database: reset',
  reservePlot: 'Plot: reserve',
  extendReservation: 'Plot: extend reservation',
  cancelReservation: 'Plot: cancel reservation',
  saveLandProfile: 'Settings: land profile',
  saveBlockCodes: 'Settings: block codes',
  saveTheme: 'Settings: theme colours',
  uploadBrandImage: 'Settings: upload logo/icon',
  removeBrandImage: 'Settings: remove logo/icon',
  unlockUser: 'User: unlock account',
  signOutEverywhere: 'User: sign out everywhere',
  renameDepartment: 'COA: edit department',
  setGlDepartment: 'COA: set GL department',
  login: 'Login', logout: 'Logout', createFirstAdmin: 'Create first admin', createProject: 'Create project', switchProject: 'Switch project',
  generateVoucher: 'Voucher: generate', addVoucherItem: 'Voucher: add item', addJvEntries: 'Voucher: add JV entries', updatePictures: 'Customer: pictures', addOpeningBalance: 'Accounts: opening balance', reversePaymentAction: 'Payment: reverse receipt', saveBookingNotes: 'Booking: notes', savePrintStyle: 'Settings: printed documents', blockIp: 'Security: block IP', unblockIp: 'Security: unblock IP', allowIp: 'Security: trust IP', removeRule: 'Security: remove IP rule', savePaperStyle: 'Settings: pre-printed paper', uploadPaper: 'Settings: paper picture', saveShareSettings: 'Settings: WhatsApp sharing', revokeShareLink: 'WhatsApp: switch off link', createShareLink: 'WhatsApp: share document', deleteGsl: 'Accounts: delete GSL', deleteGl: 'Accounts: delete GL', setCoaDelete: 'Settings: allow GL/GSL delete', editVoucherItem: 'Voucher: edit item', deleteVoucherItem: 'Voucher: delete item',
  updateVoucherHeader: 'Voucher: edit details', submitVoucher: 'Voucher: submit', trashVoucher: 'Voucher: trash', authenticateVoucher: 'Voucher: authenticate / cancel',
  reopenVoucher: 'Voucher: reopen', resolveError: 'Error log: resolve', addGl: 'COA: add GL', addGsl: 'COA: add GSL', renameGsl: 'COA: rename GSL', renameGl: 'COA: rename GL',
  addDepartment: 'COA: add department', createBooking: 'Booking: create', decideBooking: 'Booking: decide', approveBookingAction: 'Booking: approve', rejectBookingAction: 'Booking: reject',
  receivePaymentAction: 'Payment: receive', cancelFileAction: 'File: cancel', refundAction: 'Refund: pay', transferAction: 'File: transfer', possessionAction: 'Possession: update',
  linkFileAccount: 'File: link account', replanAction: 'File: change plan', createFileAccount: 'File: create account', updatePlot: 'Plot: edit', setPlotBlocked: 'Plot: hold / release', addPlots: 'Plots: add',
  addUser: 'User: add', updateUser: 'User: edit', saveRoles: 'Roles: save permissions', addRole: 'Roles: add', saveUserAccess: 'User: change access', changeMyPassword: 'Change own password',
  saveProject: 'Settings: project', addBlock: 'Settings: add block', saveCategories: 'Settings: categories & prices', saveFeatures: 'Settings: features',
  addAgentAction: 'Agent: add', updateAgentAction: 'Agent: edit', payCommissionAction: 'Commission: pay', postLaterAction: 'Accounting entry: post',
};

async function requestInfo() {
  try {
    const h = await headers();
    return {
      ip: ipFrom(h),
      ua: (h.get('user-agent') || '').slice(0, 255) || null,
      path: (h.get('x-pathname') || h.get('referer') || '').slice(0, 255) || null,
    };
  } catch {
    return { ip: null, ua: null, path: null };
  }
}

export async function audit(e: { user: SessionUser | null; username?: string | null; action: string; result: string; message?: string | null; details?: string | null; path?: string | null; target?: string | null }) {
  try {
    const r = await requestInfo();
    let u = e.user;
    if (!u && e.username) {
      const { one } = await import('./db');
      const f = await one<{ id: number; name: string; username: string }>('SELECT id, name, username FROM users WHERE username = ?', [e.username]);
      if (f) u = { id: f.id, name: f.name, username: f.username, roleId: 0, roleName: '', perms: [] };
    }
    e = { ...e, user: u };
    await exec(
      'INSERT INTO audit_log (user_id, user_name, username, action, result, message, details, path, ip, user_agent, target) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [e.user?.id ?? null, e.user?.name ?? null, e.user?.username ?? e.username ?? null, e.action.slice(0, 80), e.result, (e.message || '').slice(0, 500) || null,
        (e.details || '').slice(0, 4000) || null, (e.path ?? r.path)?.slice(0, 255) ?? null, r.ip, r.ua, e.target?.slice(0, 255) ?? null],
    );
  } catch {
    /* never block the user because logging failed */
  }
}

/** What was entered, in short readable form. Passwords are never written. */
function summarize(fd: FormData | undefined): string {
  if (!fd) return '';
  const parts: string[] = [];
  for (const [k, v] of fd.entries()) {
    if (k.startsWith('$ACTION') || /password/i.test(k)) continue;
    const val = typeof v === 'string' ? v : `[file ${v.name}]`;
    if (k === 'entry') {
      try {
        const e = JSON.parse(val) as { post: boolean; lines: { code: number | null; dr: number; cr: number }[] };
        parts.push(`entry: ${e.post ? e.lines.map((l) => (l.dr ? `Dr ${l.code} ${l.dr}` : `Cr ${l.code} ${l.cr}`)).join(', ') : 'not posted'}`);
      } catch { /* ignore */ }
      continue;
    }
    if (k === 'payload') {
      try {
        const p = JSON.parse(val);
        const c = p.customer;
        parts.push(c ? `customer: ${c.name} (${c.cnic}), plot id ${p.plotId}, discount ${p.discount}, months ${p.months}, down ${p.downPayment}` : `data: ${val.slice(0, 600)}`);
      } catch { /* ignore */ }
      continue;
    }
    if (val === '') continue;
    parts.push(`${k}: ${val.length > 200 ? val.slice(0, 200) + '…' : val}`);
  }
  return parts.join(' · ');
}

function redirectTarget(e: unknown): string | null {
  const d = (e as { digest?: unknown })?.digest;
  if (typeof d === 'string' && d.startsWith('NEXT_REDIRECT')) return d.split(';')[2] || '';
  return null;
}

/** Run an action and write one audit line: who, what was entered, and the result. */
export async function audited<A extends unknown[], R>(name: string, fn: (...args: A) => Promise<R>, args: A): Promise<R> {
  args = args.map((a) => (a instanceof FormData ? cleanForm(a) : a)) as A;
  const before = await getUser().catch(() => null);
  const fd = args.find((a): a is FormData => a instanceof FormData);
  const details = summarize(fd);
  const username = fd ? String(fd.get('username') || '') || null : null;
  const action = LABELS[name] || name;
  try {
    const out = await fn(...args);
    const err = out && typeof out === 'object' && 'error' in (out as object) ? String((out as { error?: string }).error || '') : '';
    await audit({ user: before, username, action, result: err ? 'FAILED' : 'OK', message: err || null, details });
    return out;
  } catch (e) {
    const to = redirectTarget(e);
    if (to !== null) {
      const u = new URL(to, 'http://x');
      const failed = u.searchParams.get('err');
      const ok = u.searchParams.get('ok');
      const denied = u.pathname === '/no-access';
      const user = before ?? (name === 'login' || name === 'createFirstAdmin' ? await getUser().catch(() => null) : null);
      u.searchParams.delete('ok'); u.searchParams.delete('err'); u.searchParams.delete('f');
      await audit({ user, username, action, result: denied ? 'DENIED' : failed ? 'FAILED' : 'OK', message: denied ? 'No permission' : failed || ok || `→ ${u.pathname}`, details, target: u.pathname + (u.search || '') });
    } else {
      await audit({ user: before, username, action, result: 'ERROR', message: (e as Error)?.message || String(e), details });
    }
    throw e;
  }
}
