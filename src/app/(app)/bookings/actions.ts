'use server';
import { readPhoto, savePhoto } from '@/lib/photos';
import { audited } from '@/lib/audit';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { can, requireUser } from '@/lib/auth';
import { exec, one, tx } from '@/lib/db';
import { buildPlan, customPlan, planSummary } from '@/lib/plan';
import { approveBooking, insertPlan, receivePayment, rejectBooking } from '@/lib/society';
import { currentProject, nextRegNo } from '@/lib/project';
import { readEntry } from '@/lib/entries';
import { fileInfo, suggestReceipt, suggestSale } from '@/lib/suggest-server';
import { receiptLabel } from '@/lib/suggest';
import { n, toIso } from '@/lib/format';

const go = (path: string, msg?: { err?: string; ok?: string }): never => {
  const sp = new URLSearchParams();
  if (msg?.err) sp.set('err', msg.err);
  if (msg?.ok) sp.set('ok', msg.ok);
  const qs = sp.toString();
  redirect(path + (qs ? (path.includes('?') ? '&' : '?') + qs : ''));
};

const cnicRe = /^\d{5}-?\d{7}-?\d$/;
const Booking = z.object({
  customer: z.object({
    name: z.string().trim().min(2, 'Customer name is required'),
    fatherName: z.string().trim().optional(),
    cnic: z.string().trim().regex(cnicRe, 'CNIC must be 13 digits (e.g. 17301-7518725-5)'),
    gender: z.string().optional(),
    age: z.string().optional(),
    phone1: z.string().trim().min(7, 'Contact number is required'),
    phone2: z.string().trim().optional(),
    address: z.string().trim().min(3, 'Address is required'),
    address2: z.string().trim().optional(),
    kinName: z.string().trim().optional(),
    kinFather: z.string().trim().optional(),
    kinCnic: z.string().trim().optional(),
    kinRelation: z.string().trim().optional(),
    kinPhone: z.string().trim().optional(),
  }),
  plotId: z.coerce.number().int().positive('Choose a plot'),
  featureId: z.coerce.number().int().optional().nullable(),
  discount: z.coerce.number().min(0),
  registrationFee: z.coerce.number().min(0),
  startDate: z.string(),
  months: z.coerce.number().int().min(0).max(240),
  downPayment: z.coerce.number().min(0),
  halfYearly: z.coerce.number().min(0),
  possessionFee: z.coerce.number().min(0),
  installmentOverride: z.coerce.number().min(0).optional().nullable(),
  notes: z.string().trim().optional(),
  companyId: z.coerce.number().int().optional().nullable(),
  companyPct: z.coerce.number().min(0).max(50).default(0),
  executiveId: z.coerce.number().int().optional().nullable(),
  executivePct: z.coerce.number().min(0).max(50).default(0),
  plotPrice: z.coerce.number().min(0).optional().nullable(), // changed price (needs "Change plot price" permission)
  devCharges: z.coerce.number().min(0).optional().nullable(),
  reservationId: z.coerce.number().int().optional().nullable(),
  planMode: z.enum(['auto', 'custom']).default('auto'),
  customRows: z.array(z.object({
    kind: z.enum(['DOWN_PAYMENT', 'INSTALLMENT', 'HALF_YEARLY', 'POSSESSION']),
    description: z.string().trim().max(100).default(''),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Each payment needs a due date'),
    amount: z.coerce.number().min(0),
  })).max(360).optional(),
});

const fmtCnic = (s: string) => {
  const d = s.replace(/\D/g, '');
  return `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}`;
};

async function createBooking__run(_: unknown, fd: FormData): Promise<{ error: string }> {
  const user = await requireUser('bookings.create');
  const project = await currentProject();
  if (!project) return { error: 'Set up a project first' };
  let d: z.infer<typeof Booking>;
  try {
    d = Booking.parse(JSON.parse(String(fd.get('payload') || '{}')));
  } catch (e) {
    return { error: e instanceof z.ZodError ? e.issues[0]?.message || 'Check the form' : 'Check the form' };
  }
  const start = toIso(d.startDate);
  if (!start) return { error: 'Start date is not valid' };
  if (d.discount > 0 && !can(user, 'discounts.give')) return { error: 'Your role cannot give discounts' };
  let photo: Awaited<ReturnType<typeof readPhoto>> = null;
  let cnicPic: Awaited<ReturnType<typeof readPhoto>> = null;
  try { photo = await readPhoto(fd.get('photo')); } catch (e) { return { error: (e as Error).message }; }
  try { cnicPic = await readPhoto(fd.get('cnic_photo')); } catch (e) { return { error: 'CNIC picture: ' + (e as Error).message }; }

  let result: { id: number; regNo: string };
  try {
    result = await tx(async (c) => {
      const plot = await one<{ id: number; status: string; project_id: number; feature_id: number | null; base_price: number; development_charges: number; block_id: number }>(
        `SELECT p.id, p.status, p.project_id, p.feature_id, p.block_id, pc.base_price, pc.development_charges
           FROM plots p JOIN plot_categories pc ON pc.id = p.category_id WHERE p.id = ? FOR UPDATE`,
        [d.plotId],
        c,
      );
      if (!plot || plot.project_id !== project.id) throw new Error('Plot not found');
      if (plot.status !== 'AVAILABLE') throw new Error('This plot is no longer available. Pick another plot.');
      // a reserved plot can only be booked for the person it is reserved for (or after the reservation ends)
      const res = await one<{ id: number; name: string; cnic: string | null; until: string }>(
        "SELECT id, name, cnic, DATE_FORMAT(reserved_until, '%d %b %Y') AS until FROM plot_reservations WHERE plot_id = ? AND status = 'ACTIVE' AND reserved_until >= CURDATE() ORDER BY id DESC LIMIT 1 FOR UPDATE",
        [plot.id], c);
      if (res) {
        const sameCnic = res.cnic && res.cnic.replace(/\D/g, '') === d.customer.cnic.replace(/\D/g, '');
        if (!(d.reservationId === res.id || sameCnic)) throw new Error(`This plot is reserved for ${res.name} until ${res.until}. Book it for them, or cancel the reservation first.`);
      }
      // price: the category's list price unless someone allowed to change it entered another
      const listPrice = Number(plot.base_price);
      const listDev = Number(plot.development_charges);
      const price = d.plotPrice != null && d.plotPrice > 0 ? d.plotPrice : listPrice;
      const dev = d.devCharges != null ? d.devCharges : listDev;
      if ((Math.abs(price - listPrice) > 0.009 || Math.abs(dev - listDev) > 0.009) && !can(user, 'bookings.price')) throw new Error('Your role cannot change the plot price. Ask a manager.');
      const featureId = d.featureId || plot.feature_id || null;
      let featurePct = 0;
      if (featureId) {
        const f = await one<{ charge_pct: number; project_id: number }>('SELECT charge_pct, project_id FROM plot_features WHERE id = ?', [featureId], c);
        if (!f || f.project_id !== project.id) throw new Error('Feature not found');
        featurePct = Number(f.charge_pct);
      }
      const auto = buildPlan({
        plotPrice: price, featurePct, discount: d.discount, developmentCharges: dev,
        startDate: start, months: d.months, downPayment: d.downPayment, halfYearly: d.halfYearly, possessionFee: d.possessionFee, installmentOverride: d.installmentOverride || null,
      });
      // custom plan: the payments as typed, checked against the same total price
      const isCustom = d.planMode === 'custom';
      const cp = isCustom ? customPlan(d.customRows || [], auto.total) : null;
      if (cp?.error) throw new Error(cp.error);
      if (!isCustom && auto.error) throw new Error(auto.error);
      const plan = cp ? { ...auto, rows: cp.rows, error: null } : auto;
      const sum = planSummary(plan.rows);
      const startDate = isCustom ? sum.start || start : start;

      const cnic = fmtCnic(d.customer.cnic);
      const cu = d.customer;
      const existing = await one<{ id: number }>('SELECT id FROM customers WHERE cnic = ?', [cnic], c);
      const vals = [cu.name, cu.fatherName || null, cu.gender || null, Number(cu.age) || null, cu.phone1, cu.phone2 || null, cu.address, cu.address2 || null,
        cu.kinName || null, cu.kinFather || null, cu.kinCnic || null, cu.kinRelation || null, cu.kinPhone || null];
      let customerId: number;
      if (existing) {
        customerId = existing.id;
        await exec(`UPDATE customers SET name=?, father_name=?, gender=?, age=?, phone1=?, phone2=?, address=?, address2=?, kin_name=?, kin_father=?, kin_cnic=?, kin_relation=?, kin_phone=? WHERE id=?`, [...vals, customerId], c);
      } else {
        customerId = (await exec(`INSERT INTO customers (name, father_name, gender, age, phone1, phone2, address, address2, kin_name, kin_father, kin_cnic, kin_relation, kin_phone, cnic) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [...vals, cnic], c)).insertId;
      }
      if (photo) await savePhoto(customerId, photo, c);
      if (cnicPic) await savePhoto(customerId, cnicPic, c, 'CNIC');
      const regNo = await nextRegNo(c, project, plot.block_id);
      const installment = sum.installment;
      const { insertId } = await exec(
        `INSERT INTO bookings (reg_no, project_id, plot_id, customer_id, plot_price, feature_charge, discount, development_charges, total_price, registration_fee,
           duration_months, start_date, down_payment, installment_amount, half_yearly_amount, possession_fee, notes, created_by_name, company_id, company_pct, executive_id, executive_pct)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [regNo, project.id, plot.id, customerId, price, plan.featureCharge, d.discount, dev, plan.total, d.registrationFee,
          sum.months, startDate, sum.downPayment, installment, sum.halfYearly, sum.possessionFee, d.notes || null, user.name,
          d.companyId || null, d.companyId ? d.companyPct : 0, d.executiveId || null, d.executiveId ? d.executivePct : 0],
        c,
      );
      await insertPlan(c, insertId, plan.rows);
      await exec("UPDATE plots SET status = 'BOOKED', feature_id = ? WHERE id = ?", [featureId, plot.id], c);
      if (res) await exec("UPDATE plot_reservations SET status = 'BOOKED', booking_id = ?, closed_at = NOW(), closed_by_name = ? WHERE id = ?", [insertId, user.name, res.id], c);
      const changed = Math.abs(price - listPrice) > 0.009 || Math.abs(dev - listDev) > 0.009;
      if (changed) await exec('INSERT INTO activity_log (user_name, action, message) VALUES (?,?,?)', [user.name, 'Price changed', `${regNo} · plot price Rs ${listPrice.toLocaleString('en-US')} → ${price.toLocaleString('en-US')}${Math.abs(dev - listDev) > 0.009 ? `, development Rs ${listDev.toLocaleString('en-US')} → ${dev.toLocaleString('en-US')}` : ''}`], c);
      await exec('INSERT INTO activity_log (user_name, action, message) VALUES (?,?,?)', [user.name, 'Booking created', `${regNo} · ${cu.name}${isCustom ? ` · custom plan (${plan.rows.length} payments)` : ''}`], c);
      return { id: insertId, regNo };
    });
  } catch (e) {
    return { error: (e as Error).message };
  }
  redirect(`/bookings/${result.id}?ok=` + encodeURIComponent(`Booking ${result.regNo} saved and sent for approval`));
}

async function decideBooking__run(fd: FormData) {
  const user = await requireUser('bookings.approve');
  const id = Number(fd.get('id'));
  const decision = String(fd.get('decision'));
  const note = String(fd.get('note') || '').trim() || null;
  const back = String(fd.get('back') || `/bookings/${id}`);
  let ok = '';
  try {
    if (decision === 'approve') {
      const entry = readEntry(fd, user, await suggestSale(id));
      const r = await approveBooking(id, user.name, note, entry);
      ok = `Booking ${r.regNo} approved and plot allotted.${r.voucher ? ` Sale entry ${r.voucher} sent to Authenticate Vouchers.` : ''}`;
    } else if (decision === 'reject') {
      await rejectBooking(id, user.name, note, 'REJECTED');
      ok = 'Booking rejected and plot released';
    } else if (decision === 'cancel') {
      await rejectBooking(id, user.name, note, 'CANCELLED');
      ok = 'Booking cancelled and plot released';
    }
  } catch (e) {
    go(back, { err: (e as Error).message });
  }
  go(back, { ok });
}

async function receivePaymentAction__run(fd: FormData) {
  const user = await requireUser('payments.receive');
  const bookingId = Number(fd.get('booking_id'));
  const back = String(fd.get('back') || `/bookings/${bookingId}`);
  const date = toIso(String(fd.get('date') || ''));
  if (!date) go(back, { err: 'Enter a valid date' });
  const mode = String(fd.get('mode') || 'CASH') as 'CASH';
  const amount = n(fd.get('amount'));
  const bank = Number(fd.get('bank_gsl') || 0) || null;
  const adj = Number(fd.get('adj_gsl') || 0) || null;
  const adjDescription = String(fd.get('adj_description') || '').trim() || null;
  const kind = fd.get('kind') === 'registration' ? 'registration' : 'installment';
  const f = await fileInfo(bookingId);
  const entry = readEntry(fd, user, await suggestReceipt(bookingId, { amount, mode, bank, adj, label: receiptLabel(f?.reg_no || '', kind, mode, adjDescription) }));
  let r: { paymentId: number; receiptNo: number; voucher: string | null };
  try {
    r = await receivePayment({
      entry, adjGslCode: adj, adjDescription,
      bookingId,
      date: date!,
      amount,
      mode,
      bankGslCode: bank,
      drawnBank: String(fd.get('drawn_bank') || '').trim() || null,
      instrumentNo: String(fd.get('instrument_no') || '').trim() || null,
      onAccount: String(fd.get('on_account') || '').trim() || null,
      isRegistrationFee: fd.get('kind') === 'registration',
      installmentId: Number(fd.get('installment_id') || 0) || null,
      userName: user.name,
    });
  } catch (e) {
    go(back, { err: (e as Error).message });
  }
  redirect(`/print/receipt/${r!.paymentId}?new=1`);
}

// Buttons in one form → one action each (the clicked button's name/value is not always sent)
async function approveBookingAction__run(fd: FormData) {
  fd.set('decision', 'approve');
  return decideBooking__run(fd);
}
async function rejectBookingAction__run(fd: FormData) {
  fd.set('decision', 'reject');
  return decideBooking__run(fd);
}

// Every action is written to the audit log (who, what was entered, result)
export async function createBooking(...args: Parameters<typeof createBooking__run>) {
  return audited('createBooking', createBooking__run, args);
}
export async function decideBooking(...args: Parameters<typeof decideBooking__run>) {
  return audited('decideBooking', decideBooking__run, args);
}
export async function receivePaymentAction(...args: Parameters<typeof receivePaymentAction__run>) {
  return audited('receivePaymentAction', receivePaymentAction__run, args);
}
export async function approveBookingAction(...args: Parameters<typeof approveBookingAction__run>) {
  return audited('approveBookingAction', approveBookingAction__run, args);
}
export async function rejectBookingAction(...args: Parameters<typeof rejectBookingAction__run>) {
  return audited('rejectBookingAction', rejectBookingAction__run, args);
}
