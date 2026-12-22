import { getImage, getTheme } from '@/lib/theme';

// Serves the uploaded logo or icon. With no icon uploaded, a simple badge in the theme colours is drawn.
export async function GET(_: Request, { params }: { params: Promise<{ kind: string }> }) {
  const kind = (await params).kind;
  if (kind === 'print-files' || kind === 'print-vouchers') {
    // the picture chosen for that group of printed documents, else the main logo
    const img = (await getImage(kind === 'print-files' ? 'print_logo_files' : 'print_logo_vouchers')) || (await getImage('logo'));
    if (!img) return new Response('No logo', { status: 404 });
    return new Response(new Uint8Array(img.data), { headers: { 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'", 'Content-Type': img.type } });
  }
  if (kind === 'paper-files' || kind === 'paper-vouchers') {
    // picture of the blank pre-printed paper: shown behind the page on screen and in PDFs
    const img = await getImage(kind === 'paper-files' ? 'paper_files' : 'paper_vouchers');
    if (!img) return new Response('No picture', { status: 404 });
    return new Response(new Uint8Array(img.data), { headers: { 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'", 'Content-Type': img.type } });
  }
  if (kind !== 'logo' && kind !== 'icon') return new Response('Not found', { status: 404 });
  const img = await getImage(kind);
  const headers = { 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" };
  if (img) return new Response(new Uint8Array(img.data), { headers: { ...headers, 'Content-Type': img.type } });
  if (kind === 'logo') return new Response('No logo', { status: 404 });
  const t = await getTheme();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${t.accent}"/><text x="32" y="41" font-family="Arial,sans-serif" font-size="26" font-weight="800" text-anchor="middle" fill="${t.color}">SH</text></svg>`;
  return new Response(svg, { headers: { ...headers, 'Content-Type': 'image/svg+xml' } });
}
