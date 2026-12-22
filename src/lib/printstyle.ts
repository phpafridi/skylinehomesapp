import 'server-only';
import { cache } from 'react';
import { q } from './db';
import { DEFAULT_PAPER, DEFAULT_PRINT_STYLE, cleanPaper, cleanStyle, type DocGroup, type PaperStyles, type PrintStyles } from './printstyle-shared';

export type PrintBrand = { styles: PrintStyles; src: Record<DocGroup, string | null>; own: Record<DocGroup, boolean>; version: string; paper: PaperStyles; paperSrc: Record<DocGroup, string | null> };

/** How the logo looks on printed documents, and which picture each group uses (its own, else the main logo). Once per request. */
export const getPrintBrand = cache(async (): Promise<PrintBrand> => {
  try {
    const rows = await q<{ k: string; v: string | null; t: string }>(
      `SELECT k, IF(k IN ('print_style','paper_style'), v, IF(v IS NULL OR v = '', NULL, '1')) AS v, DATE_FORMAT(updated_at, '%Y%m%d%H%i%s') AS t
         FROM app_settings WHERE k IN ('print_style','paper_style','logo','print_logo_files','print_logo_vouchers','paper_files','paper_vouchers')`);
    const get = (k: string) => rows.find((r) => r.k === k)?.v || null;
    let raw: unknown = null;
    try { raw = JSON.parse(get('print_style') || 'null'); } catch { raw = null; }
    const r = (raw || {}) as Partial<Record<DocGroup, unknown>>;
    const styles: PrintStyles = { files: cleanStyle(r.files, 'files'), vouchers: cleanStyle(r.vouchers, 'vouchers') };
    const version = rows.map((x) => x.t).sort().pop() || '0';
    const own = { files: !!get('print_logo_files'), vouchers: !!get('print_logo_vouchers') };
    const logo = !!get('logo');
    const src = (g: DocGroup) => (own[g] ? `/brand/print-${g}?v=${version}` : logo ? `/brand/logo?v=${version}` : null);
    let rp: unknown = null;
    try { rp = JSON.parse(get('paper_style') || 'null'); } catch { rp = null; }
    const pr = (rp || {}) as Partial<Record<DocGroup, unknown>>;
    const paper: PaperStyles = { files: cleanPaper(pr.files, 'files'), vouchers: cleanPaper(pr.vouchers, 'vouchers') };
    const paperSrc = { files: get('paper_files') ? `/brand/paper-files?v=${version}` : null, vouchers: get('paper_vouchers') ? `/brand/paper-vouchers?v=${version}` : null };
    return { styles, src: { files: src('files'), vouchers: src('vouchers') }, own, version, paper, paperSrc };
  } catch {
    return { styles: DEFAULT_PRINT_STYLE, src: { files: null, vouchers: null }, own: { files: false, vouchers: false }, version: '0', paper: DEFAULT_PAPER, paperSrc: { files: null, vouchers: null } };
  }
});
