import 'server-only';
import { cache } from 'react';
import { one, q } from './db';

export const DEFAULT_THEME = { color: '#0E6B5C', accent: '#F2C14E' };
export const PRESETS: { name: string; color: string; accent: string }[] = [
  { name: 'Emerald', color: '#0E6B5C', accent: '#F2C14E' },
  { name: 'Royal blue', color: '#1D4ED8', accent: '#FBBF24' },
  { name: 'Navy', color: '#1E3A5F', accent: '#F59E0B' },
  { name: 'Maroon', color: '#8B1E3F', accent: '#F4C430' },
  { name: 'Purple', color: '#5B21B6', accent: '#F9A8D4' },
  { name: 'Teal', color: '#0F766E', accent: '#FDE68A' },
  { name: 'Charcoal', color: '#374151', accent: '#F97316' },
  { name: 'Forest', color: '#166534', accent: '#FACC15' },
];

const HEX = /^#[0-9a-fA-F]{6}$/;
export const validHex = (v: string) => HEX.test(v);

type RGB = [number, number, number];
const toRgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const mix = (a: RGB, b: RGB, t: number): RGB => a.map((v, i) => Math.round(v + (b[i] - v) * t)) as RGB;
const css = (c: RGB) => c.join(' ');
const BLACK: RGB = [0, 0, 0];
const WHITE: RGB = [255, 255, 255];

/** All the shades the screens use, worked out from the two chosen colours. */
export function palette(color: string, accent: string) {
  const c = toRgb(validHex(color) ? color : DEFAULT_THEME.color);
  const g = toRgb(validHex(accent) ? accent : DEFAULT_THEME.accent);
  return {
    '--brand': css(c),
    '--brand-dark': css(mix(c, BLACK, 0.32)),
    '--brand-soft': css(mix(c, WHITE, 0.9)),
    '--brand-night': css(mix(c, BLACK, 0.57)),
    '--brand-mid': css(mix(c, BLACK, 0.43)),
    '--brand-line': css(mix(mix(c, BLACK, 0.3), WHITE, 0.12)),
    '--brand-sel': css(mix(c, BLACK, 0.16)),
    '--brand-pale': css(mix(c, WHITE, 0.62)),
    '--gold': css(g),
  };
}

export type Theme = { color: string; accent: string; logo: boolean; icon: boolean; version: string };

/** Current theme (once per request). Falls back to the defaults if the table is not there yet. */
export const getTheme = cache(async (): Promise<Theme> => {
  try {
    const rows = await q<{ k: string; v: string | null; t: string }>(
      "SELECT k, IF(k IN ('logo','icon'), IF(v IS NULL OR v = '', NULL, '1'), v) AS v, DATE_FORMAT(updated_at, '%Y%m%d%H%i%s') AS t FROM app_settings WHERE k IN ('theme_color','accent_color','logo','icon')");
    const get = (k: string) => rows.find((r) => r.k === k);
    const color = get('theme_color')?.v || DEFAULT_THEME.color;
    const accent = get('accent_color')?.v || DEFAULT_THEME.accent;
    const version = rows.map((r) => r.t).sort().pop() || '0';
    return { color: validHex(color) ? color : DEFAULT_THEME.color, accent: validHex(accent) ? accent : DEFAULT_THEME.accent, logo: !!get('logo')?.v, icon: !!get('icon')?.v, version };
  } catch {
    return { ...DEFAULT_THEME, logo: false, icon: false, version: '0' };
  }
});

export function themeCss(t: { color: string; accent: string }) {
  return ':root{' + Object.entries(palette(t.color, t.accent)).map(([k, v]) => `${k}:${v}`).join(';') + '}';
}

/** Image kinds we accept, recognised by their first bytes (not by the file name). SVG is refused: it can carry scripts. */
export function sniffImage(buf: Buffer): string | null {
  if (buf.length > 8 && buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.length > 4 && buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0) return 'image/x-icon';
  return null;
}

export async function getImage(kind: 'logo' | 'icon' | 'print_logo_files' | 'print_logo_vouchers' | 'paper_files' | 'paper_vouchers'): Promise<{ type: string; data: Buffer } | null> {
  const r = await one<{ v: string | null }>('SELECT v FROM app_settings WHERE k = ?', [kind]).catch(() => null);
  const m = r?.v ? /^data:(image\/[a-z.+-]+);base64,(.+)$/.exec(r.v) : null;
  return m ? { type: m[1], data: Buffer.from(m[2], 'base64') } : null;
}

/** Two letters from the project name, for when there is no logo or icon. */
export const initials = (name: string) => (name.match(/\b[A-Za-z]/g) || ['S', 'H']).slice(0, 2).join('').toUpperCase().padEnd(2, name[1]?.toUpperCase() || 'H');
