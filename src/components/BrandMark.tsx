import { getTheme, initials } from '@/lib/theme';

/** The society's logo or icon if uploaded, otherwise its initials on the highlight colour. */
export default async function BrandMark({ name, size = 36, prefer = 'icon' }: { name: string; size?: number; prefer?: 'icon' | 'logo' }) {
  const t = await getTheme();
  const kind = prefer === 'logo' ? (t.logo ? 'logo' : t.icon ? 'icon' : null) : t.icon ? 'icon' : t.logo ? 'logo' : null;
  if (kind) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={`/brand/${kind}?v=${t.version}`} alt={name} style={{ height: size, maxWidth: kind === 'logo' ? size * 4 : size }} className="rounded-lg object-contain shrink-0" />;
  }
  return <div style={{ width: size, height: size, fontSize: size * 0.36 }} className="rounded-lg bg-gold text-brand-night font-extrabold flex items-center justify-center shrink-0">{initials(name)}</div>;
}

/** Logo for printed documents (nothing if no logo is uploaded). */
export async function PrintLogo({ height = 48 }: { height?: number }) {
  const t = await getTheme();
  if (!t.logo) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/brand/logo?v=${t.version}`} alt="" style={{ height, maxWidth: height * 4 }} className="object-contain" />;
}
