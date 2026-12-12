// Shared helpers usable on server and client.

export const n = (v: unknown): number => {
  const x = typeof v === 'number' ? v : parseFloat(String(v ?? '0').replace(/,/g, ''));
  return Number.isFinite(x) ? x : 0;
};

/** 1234567.5 → "1,234,567.50" (or no decimals when whole) */
export function money(v: unknown, opts: { rs?: boolean; dec?: boolean } = {}): string {
  const x = n(v);
  const whole = Math.round(x * 100) % 100 === 0;
  const s = x.toLocaleString('en-US', {
    minimumFractionDigits: opts.dec || !whole ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return opts.rs === false ? s : 'Rs ' + s;
}

export const round2 = (x: number) => Math.round(x * 100) / 100;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-11-26" → "26 Nov 2026" */
export function fdate(s: string | null | undefined): string {
  if (!s) return '';
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return s;
  return `${String(d).padStart(2, '0')} ${MONTHS[m - 1]} ${y}`;
}

/** "2026-11-26" → "26/11/2026" (same as the PHP app) */
export function dmy(s: string | null | undefined): string {
  if (!s) return '';
  const [y, m, d] = s.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

/** "26/11/2026" or "2026-11-26" → "2026-11-26"; returns null when invalid */
export function toIso(s: string | null | undefined): string | null {
  if (!s) return null;
  const t = s.trim();
  let y: number, m: number, d: number;
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) [y, m, d] = t.slice(0, 10).split('-').map(Number);
  else if (/^\d{1,2}[/-]\d{1,2}[/-]\d{4}$/.test(t)) [d, m, y] = t.split(/[/-]/).map(Number);
  else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function todayIso(): string {
  // Pakistan time (UTC+5) so "today" matches the office clock
  const d = new Date(Date.now() + 5 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

/** add days to an ISO date */
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** add months to an ISO date, clamping the day (31 Jan + 1 month → 28/29 Feb) */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = total % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

export function monthYear(iso: string): string {
  const [y, m] = iso.split('-').map(Number);
  return `${FULL_MONTHS[m - 1]} ${y}`;
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function two(x: number): string {
  if (x < 20) return ONES[x];
  return TENS[Math.floor(x / 10)] + (x % 10 ? '-' + ONES[x % 10] : '');
}
function three(x: number): string {
  const h = Math.floor(x / 100);
  const r = x % 100;
  return [h ? ONES[h] + ' Hundred' : '', r ? two(r) : ''].filter(Boolean).join(' ');
}

/** Pakistani style: 2,400,000 → "Twenty-Four Lakh Rupees only" */
export function inWords(v: unknown): string {
  let x = Math.floor(Math.abs(n(v)));
  if (x === 0) return 'Zero Rupees only';
  const parts: string[] = [];
  const crore = Math.floor(x / 10000000);
  x %= 10000000;
  const lakh = Math.floor(x / 100000);
  x %= 100000;
  const thousand = Math.floor(x / 1000);
  x %= 1000;
  if (crore) parts.push(three(crore) + ' Crore');
  if (lakh) parts.push(two(lakh) + ' Lakh');
  if (thousand) parts.push(two(thousand) + ' Thousand');
  if (x) parts.push(three(x));
  return parts.join(' ') + ' Rupees only';
}

export const PAYMENT_MODES: Record<string, string> = {
  CASH: 'Cash',
  CHEQUE: 'Cheque',
  PAY_ORDER: 'Pay order',
  BANK_DRAFT: 'Bank draft',
  BANK_TRANSFER: 'Bank transfer',
  ADJUSTMENT: 'Adjustment (JV)',
};

export const VOUCHER_TYPES: Record<string, string> = {
  CPV: 'Cash Payment Voucher',
  CRV: 'Cash Receipt Voucher',
  BPV: 'Bank Payment Voucher',
  BRV: 'Bank Receipt Voucher',
  JV: 'Journal Voucher',
};

/** A_T value → label, same meaning as the PHP app */
export function atLabel(at: string | null): string {
  if (at === null || at === '') return 'Pending';
  if (at === 'Yes') return 'Authenticated';
  if (at === 'Forward') return 'Forwarded';
  return at;
}
