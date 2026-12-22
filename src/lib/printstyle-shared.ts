// Shared by the server (printing) and the browser (live preview in Settings).

export type DocGroup = 'files' | 'vouchers';
export type LogoAlign = 'beside' | 'left' | 'center' | 'right';
export type PrintStyle = {
  show: boolean;
  size: number; // logo height in px (on screen; prints at the same size)
  align: LogoAlign; // beside = next to the society name; otherwise its own line above it
  x: number; // move left (-) / right (+), px
  y: number; // move up (-) / down (+), px
  wm: boolean; // faint picture behind the page
  wmSize: number; // % of page width
  wmOpacity: number; // % (3 = very faint)
};
export type PrintStyles = Record<DocGroup, PrintStyle>;

export const GROUP_LABEL: Record<DocGroup, string> = { files: 'File documents', vouchers: 'Receipts & vouchers' };
export const GROUP_HINT: Record<DocGroup, string> = {
  files: 'Application, membership, oath, payment plan, statement, transfer and possession letters',
  vouchers: 'Payment receipts and CPV / CRV / BPV / BRV / JV vouchers',
};

export const DEFAULT_PRINT_STYLE: PrintStyles = {
  files: { show: true, size: 56, align: 'center', x: 0, y: 0, wm: false, wmSize: 60, wmOpacity: 7 },
  vouchers: { show: true, size: 40, align: 'beside', x: 0, y: 0, wm: false, wmSize: 50, wmOpacity: 6 },
};

export const LIMITS = { size: [20, 200], x: [-250, 250], y: [-40, 80], wmSize: [15, 100], wmOpacity: [2, 30] } as const;

const clamp = (v: unknown, [lo, hi]: readonly [number, number], d: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};

export function cleanStyle(v: unknown, g: DocGroup): PrintStyle {
  const d = DEFAULT_PRINT_STYLE[g];
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const align = (['beside', 'left', 'center', 'right'] as const).find((a) => a === o.align) || d.align;
  return {
    show: typeof o.show === 'boolean' ? o.show : d.show,
    size: clamp(o.size, LIMITS.size, d.size),
    align,
    x: clamp(o.x, LIMITS.x, d.x),
    y: clamp(o.y, LIMITS.y, d.y),
    wm: typeof o.wm === 'boolean' ? o.wm : d.wm,
    wmSize: clamp(o.wmSize, LIMITS.wmSize, d.wmSize),
    wmOpacity: clamp(o.wmOpacity, LIMITS.wmOpacity, d.wmOpacity),
  };
}

// ───────── Pre-printed paper (letterhead / voucher slips): print only the text and tables into the empty space ─────────
export type PaperStyle = {
  on: boolean;
  top: number; // mm: files = empty space left for the printed header; slips = shift of the whole sheet (printer offset)
  bottom: number; // mm
  left: number; // mm
  right: number; // mm
  title: boolean; // still print the document title (e.g. "Membership Form" / "Cash Payment Voucher")
  slips: number; // receipts & vouchers: slips on one A4 sheet (1, 2 or 3)
  slipTop: number; // mm left empty at the top of each slip for its printed header
  copies: number; // CPV/CRV/BPV/BRV/JV: copies on one sheet in slip mode (1..slips)
  bg: boolean; // show the paper picture behind the page on screen
  pdfBg: boolean; // put the paper picture in PDFs sent on WhatsApp
};
export type PaperStyles = Record<DocGroup, PaperStyle>;

export const DEFAULT_PAPER: PaperStyles = {
  files: { on: false, top: 45, bottom: 15, left: 15, right: 15, title: true, slips: 1, slipTop: 0, copies: 1, bg: true, pdfBg: true },
  vouchers: { on: false, top: 0, bottom: 4, left: 12, right: 12, title: false, slips: 3, slipTop: 30, copies: 3, bg: true, pdfBg: true },
};
export const PAPER_LIMITS = { top: [0, 150], bottom: [0, 80], left: [0, 60], right: [0, 60], slipTop: [0, 80], slips: [1, 3], copies: [1, 3] } as const;

export function cleanPaper(v: unknown, g: DocGroup): PaperStyle {
  const d = DEFAULT_PAPER[g];
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const num = (k: keyof typeof PAPER_LIMITS) => clamp(o[k], PAPER_LIMITS[k], d[k] as number);
  const bool = (k: 'on' | 'title' | 'bg' | 'pdfBg') => (typeof o[k] === 'boolean' ? (o[k] as boolean) : d[k]);
  const slips = num('slips');
  return {
    on: bool('on'), top: num('top'), bottom: num('bottom'), left: num('left'), right: num('right'), title: bool('title'),
    slips, slipTop: num('slipTop'), copies: Math.min(slips, num('copies')), bg: bool('bg'), pdfBg: bool('pdfBg'),
  };
}

/** Height of one slip in mm (A4 is 297 mm tall). */
export const slipHeight = (p: PaperStyle) => (297 - p.top) / Math.max(1, p.slips);
