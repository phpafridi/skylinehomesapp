// Payment plan maths – shared by the booking form (browser) and the server.
import { addMonths, round2 } from './format';

export type PlanInput = {
  plotPrice: number; // base price of the category
  featurePct: number; // e.g. 10 for corner
  discount: number;
  developmentCharges: number;
  startDate: string; // ISO
  months: number; // number of monthly installments
  downPayment: number;
  halfYearly: number; // amount due every 6 months (0 = none)
  possessionFee: number;
  installmentOverride?: number | null; // fixed monthly amount; last one takes the remainder
};

export type PlanRow = {
  seq: number;
  kind: 'DOWN_PAYMENT' | 'INSTALLMENT' | 'HALF_YEARLY' | 'POSSESSION';
  description: string;
  dueDate: string;
  amount: number;
};

/**
 * Rounding that fits the price: big prices use round thousands / hundreds,
 * small prices are kept exact, so 25% always really is 25%.
 */
export const amountUnit = (total: number) => (total >= 1_000_000 ? 1000 : total >= 100_000 ? 100 : 1);
export const installmentUnit = (total: number) => (total >= 1_000_000 ? 100 : total >= 100_000 ? 10 : 1);
export const roundTo = (x: number, unit: number) => Math.round(x / unit) * unit;

export function priceOf(i: Pick<PlanInput, 'plotPrice' | 'featurePct' | 'discount' | 'developmentCharges'>) {
  const featureCharge = round2((i.plotPrice * i.featurePct) / 100);
  const total = round2(i.plotPrice + featureCharge - i.discount + i.developmentCharges);
  return { featureCharge, total };
}

export function buildPlan(i: PlanInput): { rows: PlanRow[]; total: number; featureCharge: number; installment: number; error: string | null } {
  const { featureCharge, total } = priceOf(i);
  const months = Math.max(0, Math.floor(i.months));
  const halfCount = i.halfYearly > 0 ? Math.floor(months / 6) : 0;
  const remaining = round2(total - i.downPayment - i.possessionFee - halfCount * i.halfYearly);
  if (remaining < 0) return { rows: [], total, featureCharge, installment: 0, error: 'Down payment, half-yearly and possession are more than the total price.' };
  if (months === 0 && remaining > 0.01) return { rows: [], total, featureCharge, installment: 0, error: 'Add at least one installment month, or increase the down payment.' };

  const unit = installmentUnit(total);
  let inst = months > 0 ? Math.floor(remaining / months / unit) * unit : 0;
  if (i.installmentOverride && i.installmentOverride > 0) inst = i.installmentOverride;
  if (months > 0 && inst * (months - 1) > remaining + 0.01) {
    return { rows: [], total, featureCharge, installment: inst, error: 'Monthly installment is too high for this price.' };
  }

  const rows: PlanRow[] = [];
  let seq = 0;
  if (i.downPayment > 0) rows.push({ seq: seq++, kind: 'DOWN_PAYMENT', description: 'Down Payment', dueDate: i.startDate, amount: round2(i.downPayment) });
  for (let m = 1; m <= months; m++) {
    const amt = m === months ? round2(remaining - inst * (months - 1)) : inst;
    rows.push({ seq: seq++, kind: 'INSTALLMENT', description: `Installment # ${m}`, dueDate: addMonths(i.startDate, m), amount: amt });
    if (halfCount && m % 6 === 0) {
      rows.push({ seq: seq++, kind: 'HALF_YEARLY', description: `Half-yearly # ${m / 6}`, dueDate: addMonths(i.startDate, m), amount: round2(i.halfYearly) });
    }
  }
  if (i.possessionFee > 0) rows.push({ seq: seq++, kind: 'POSSESSION', description: 'Possession Fee', dueDate: addMonths(i.startDate, months + 1), amount: round2(i.possessionFee) });
  return { rows, total, featureCharge, installment: inst, error: null };
}

// ───────── Custom plan: the payments are typed in one by one ─────────
export type CustomRow = { kind: PlanRow['kind']; description: string; dueDate: string; amount: number };
export const KIND_LABEL: Record<PlanRow['kind'], string> = { DOWN_PAYMENT: 'Down payment', INSTALLMENT: 'Installment', HALF_YEARLY: 'Half-yearly', POSSESSION: 'Possession' };
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Checks a typed-in plan against the total price and puts it in date order. */
export function customPlan(input: CustomRow[], total: number): { rows: PlanRow[]; sum: number; diff: number; error: string | null } {
  const sum = round2(input.reduce((t, r) => t + (Number(r.amount) || 0), 0));
  const diff = round2(total - sum);
  const fail = (error: string) => ({ rows: [] as PlanRow[], sum, diff, error });
  if (input.length === 0) return fail('Add at least one payment to the custom plan.');
  if (input.length > 360) return fail('A plan can have at most 360 payments.');
  for (const [i, r] of input.entries()) {
    if (!ISO.test(r.dueDate || '') || Number.isNaN(Date.parse(r.dueDate))) return fail(`Payment ${i + 1}: choose a due date.`);
    if (!(Number(r.amount) > 0)) return fail(`Payment ${i + 1}: enter an amount above 0.`);
    if (!(r.kind in KIND_LABEL)) return fail(`Payment ${i + 1}: choose its type.`);
  }
  if (Math.abs(diff) > 0.5) return fail(`The payments add up to ${sum.toLocaleString('en-US')} but the total price is ${total.toLocaleString('en-US')} (${diff > 0 ? 'short by' : 'over by'} ${Math.abs(diff).toLocaleString('en-US')}).`);
  // date order (same date: keep the order typed); numbering per type where no description was typed
  const sorted = input.map((r, i) => ({ r, i })).sort((a, b) => a.r.dueDate.localeCompare(b.r.dueDate) || a.i - b.i).map((x) => x.r);
  const count: Record<string, number> = {};
  const rows = sorted.map((r, seq) => {
    count[r.kind] = (count[r.kind] || 0) + 1;
    const auto = r.kind === 'DOWN_PAYMENT' ? 'Down Payment' : r.kind === 'POSSESSION' ? 'Possession Fee' : r.kind === 'HALF_YEARLY' ? `Half-yearly # ${count[r.kind]}` : `Installment # ${count[r.kind]}`;
    return { seq, kind: r.kind, description: (r.description || '').trim().slice(0, 100) || auto, dueDate: r.dueDate, amount: round2(Number(r.amount)) };
  });
  return { rows, sum, diff, error: null };
}

/** The booking's summary fields (shown on forms and reports) taken from any plan. */
export function planSummary(rows: PlanRow[]) {
  const of = (k: PlanRow['kind']) => rows.filter((r) => r.kind === k);
  return {
    months: of('INSTALLMENT').length,
    downPayment: round2(of('DOWN_PAYMENT').reduce((t, r) => t + r.amount, 0)),
    installment: of('INSTALLMENT')[0]?.amount ?? 0,
    halfYearly: of('HALF_YEARLY')[0]?.amount ?? 0,
    possessionFee: round2(of('POSSESSION').reduce((t, r) => t + r.amount, 0)),
    start: rows[0]?.dueDate ?? null,
  };
}
