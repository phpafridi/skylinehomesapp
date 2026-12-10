// Suggested accounting entries for society screens. Shared by the browser (to show them) and the server.
// The user (with "Make vouchers" permission) can change any line before saving.

export type ELine = { code: number | null; dr: number; cr: number; desc: string };
export type Entry = { post: boolean; lines: ELine[] };

export const CASH_RANGE = [2001000, 2001999] as const;
export const BANK_RANGE = [2000000, 2000999] as const;
export const ACC = {
  salesResidential: 5001001,
  salesCommercial: 5001002,
  registrationFees: 5002001,
  transferFees: 5002002,
  cancellationIncome: 5002004,
  commissionCompany: 6003002,
  commissionExecutive: 6003003,
};

const r2 = (x: number) => Math.round(x * 100) / 100;

/** Money in: cash → Cash in Hand, bank → chosen bank, adjustment (JV) → the asset taken (e.g. a car). Credit the file. */
export function receiptEntry(p: { amount: number; mode: string; cash: number | null; bank: number | null; adj: number | null; file: number | null; label: string }): ELine[] {
  const into = p.mode === 'CASH' ? p.cash : p.mode === 'ADJUSTMENT' ? p.adj : p.bank;
  return [
    { code: into, dr: r2(p.amount), cr: 0, desc: p.label },
    { code: p.file, dr: 0, cr: r2(p.amount), desc: p.label },
  ];
}

/** Money out (refund, commission): Debit the person's account, credit cash / bank. */
export function paymentEntry(p: { amount: number; mode: string; cash: number | null; bank: number | null; to: number | null; label: string }): ELine[] {
  const from = p.mode === 'CASH' ? p.cash : p.bank;
  return [
    { code: p.to, dr: r2(p.amount), cr: 0, desc: p.label },
    { code: from, dr: 0, cr: r2(p.amount), desc: p.label },
  ];
}

/** Optional sale entry: Debit the file, credit Plot Sales. */
export function saleEntry(p: { file: number | null; commercial: boolean; amount: number; label: string }): ELine[] {
  return [
    { code: p.file, dr: r2(p.amount), cr: 0, desc: p.label },
    { code: p.commercial ? ACC.salesCommercial : ACC.salesResidential, dr: 0, cr: r2(p.amount), desc: p.label },
  ];
}

/** Commission earned: Debit commission expense, credit the agent. */
export function commissionEntry(items: { company: boolean; agent: number | null; amount: number; label: string }[]): ELine[] {
  return items.flatMap((i) => [
    { code: i.company ? ACC.commissionCompany : ACC.commissionExecutive, dr: r2(i.amount), cr: 0, desc: i.label },
    { code: i.agent, dr: 0, cr: r2(i.amount), desc: i.label },
  ]);
}

/**
 * Cancellation. The file holds everything received. Move what is NOT refunded to income:
 *   Dr File (deduction + registration fees + transfer fees)   Cr Cancellation income / Registration fees / Transfer fees
 * If a sale entry was passed for this file, reverse it first: Dr Plot Sales · Cr File.
 * If commission entries were passed, reverse them: Dr Agent · Cr Commission expense.
 */
export function cancelEntry(p: {
  file: number | null; deduction: number; regFees: number; transferFees: number; label: string;
  saleReverse?: { commercial: boolean; amount: number } | null;
  commission?: { company: boolean; agent: number | null; amount: number }[];
}): ELine[] {
  const lines: ELine[] = [];
  if (p.saleReverse && p.saleReverse.amount > 0) {
    lines.push({ code: p.saleReverse.commercial ? ACC.salesCommercial : ACC.salesResidential, dr: r2(p.saleReverse.amount), cr: 0, desc: 'Sale reversed · ' + p.label });
    lines.push({ code: p.file, dr: 0, cr: r2(p.saleReverse.amount), desc: 'Sale reversed · ' + p.label });
  }
  const kept = r2(p.deduction + p.regFees + p.transferFees);
  if (kept > 0) lines.push({ code: p.file, dr: kept, cr: 0, desc: 'Not refundable · ' + p.label });
  if (p.deduction > 0) lines.push({ code: ACC.cancellationIncome, dr: 0, cr: r2(p.deduction), desc: 'Deduction · ' + p.label });
  if (p.regFees > 0) lines.push({ code: ACC.registrationFees, dr: 0, cr: r2(p.regFees), desc: 'Registration fee kept · ' + p.label });
  if (p.transferFees > 0) lines.push({ code: ACC.transferFees, dr: 0, cr: r2(p.transferFees), desc: 'Transfer fee kept · ' + p.label });
  for (const c of p.commission || []) {
    if (!(c.amount > 0)) continue;
    lines.push({ code: c.agent, dr: r2(c.amount), cr: 0, desc: 'Commission reversed · ' + p.label });
    lines.push({ code: c.company ? ACC.commissionCompany : ACC.commissionExecutive, dr: 0, cr: r2(c.amount), desc: 'Commission reversed · ' + p.label });
  }
  return lines;
}

export function totals(lines: ELine[]) {
  const dr = r2(lines.reduce((t, l) => t + (Number(l.dr) || 0), 0));
  const cr = r2(lines.reduce((t, l) => t + (Number(l.cr) || 0), 0));
  return { dr, cr, balanced: Math.abs(dr - cr) < 0.01 && dr > 0 };
}

const inR = (c: number | null, r: readonly [number, number]) => c !== null && c >= r[0] && c <= r[1];

/** Voucher type from the lines, the same way the PHP app names them. */
export function voucherTypeFor(lines: ELine[]): 'CPV' | 'CRV' | 'BPV' | 'BRV' | 'JV' {
  const cash = lines.filter((l) => inR(l.code, CASH_RANGE));
  const bank = lines.filter((l) => inR(l.code, BANK_RANGE));
  if (cash.length && !bank.length) return cash.some((l) => l.dr > 0) ? 'CRV' : 'CPV';
  if (bank.length && !cash.length) return bank.some((l) => l.dr > 0) ? 'BRV' : 'BPV';
  return 'JV';
}

/** Line description for a receipt (same text in the browser and on the server). */
export function receiptLabel(regNo: string, kind: string, mode: string, adjDescription?: string | null) {
  const what = kind === 'registration' ? 'Registration fee' : kind === 'transfer' ? 'Transfer fee' : 'Installment received';
  return `${regNo} · ${what}${mode === 'ADJUSTMENT' && adjDescription ? ' · ' + adjDescription : ''}`;
}
