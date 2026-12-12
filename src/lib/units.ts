/**
 * Land measures. The society sets how big a Marla is (in sq ft) and how many Marla make a Kanal;
 * an acre is always 43,560 sq ft. Every area is turned into Marla to add things up.
 */
export type AreaUnit = 'KANAL' | 'MARLA' | 'ACRE' | 'SQFT';
export type Measures = { marlaSqft: number; kanalMarla: number };

export const ACRE_SQFT = 43560;
export const DEFAULT_MEASURES: Measures = { marlaSqft: 225, kanalMarla: 20 };
export const UNIT_LABEL: Record<AreaUnit, string> = { KANAL: 'Kanal', MARLA: 'Marla', ACRE: 'Acre', SQFT: 'Sq ft' };
export const MARLA_PRESETS = [
  { sqft: 225, label: '225 sq ft (most housing societies)' },
  { sqft: 250, label: '250 sq ft' },
  { sqft: 272.25, label: '272.25 sq ft (revenue / old marla)' },
];

const ok = (m: Measures): Measures => ({
  marlaSqft: m.marlaSqft > 0 ? m.marlaSqft : DEFAULT_MEASURES.marlaSqft,
  kanalMarla: m.kanalMarla > 0 ? m.kanalMarla : DEFAULT_MEASURES.kanalMarla,
});

/** How many Marla one unit is. */
export function marlaPer(unit: AreaUnit, m: Measures): number {
  const x = ok(m);
  if (unit === 'KANAL') return x.kanalMarla;
  if (unit === 'ACRE') return ACRE_SQFT / x.marlaSqft;
  if (unit === 'SQFT') return 1 / x.marlaSqft;
  return 1;
}
export const toMarla = (value: number, unit: AreaUnit, m: Measures) => (Number(value) || 0) * marlaPer(unit, m);
export const fromMarla = (marla: number, unit: AreaUnit, m: Measures) => marla / marlaPer(unit, m);
export const isUnit = (u: unknown): u is AreaUnit => u === 'KANAL' || u === 'MARLA' || u === 'ACRE' || u === 'SQFT';

const fmt = (x: number, d = 2) => x.toLocaleString('en-US', { maximumFractionDigits: d });

/** "48 Kanal 10 Marla" style (rounded to 0.01 Marla). */
export function kanalMarlaText(marla: number, m: Measures): string {
  const x = ok(m);
  const neg = marla < 0;
  const total = Math.round(Math.abs(marla) * 100) / 100;
  const k = Math.floor(total / x.kanalMarla + 1e-9);
  const rest = Math.round((total - k * x.kanalMarla) * 100) / 100;
  const parts = [k ? `${fmt(k, 0)} Kanal` : '', rest || !k ? `${fmt(rest)} Marla` : ''].filter(Boolean);
  return (neg ? '−' : '') + parts.join(' ');
}

/** One line for an area: "48 Kanal 10 Marla · 6.03 acre · 262,350 sq ft". */
export function areaText(marla: number, m: Measures): string {
  const x = ok(m);
  return `${kanalMarlaText(marla, x)} · ${fmt(fromMarla(marla, 'ACRE', x))} acre · ${fmt(marla * x.marlaSqft, 0)} sq ft`;
}

/** "1 Kanal = 4,500 sq ft · 1 acre = 9 Kanal 13.6 Marla" */
export function measuresText(m: Measures): string {
  const x = ok(m);
  return `1 Kanal = ${fmt(x.kanalMarla * x.marlaSqft)} sq ft · 1 acre = ${kanalMarlaText(ACRE_SQFT / x.marlaSqft, x)}`;
}
