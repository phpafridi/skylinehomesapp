/** @type {import('next').NextConfig} */
const dev = process.env.NODE_ENV !== 'production';

// Browser-side protection: only this site's own scripts, no framing (clickjacking), no plugins,
// forms may only post back to this site, and HTTPS is remembered on a real server.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'self'",
  "object-src 'none'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'same-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  ...(dev || process.env.INSECURE_COOKIE === '1' ? [] : [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]),
];

// The ledger popup is shown inside this site's own pages only (same-origin frame), nowhere else.
const popupHeaders = [
  { key: 'Content-Security-Policy', value: csp.replace("frame-ancestors 'none'", "frame-ancestors 'self'") },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
];

// Documents opened from a WhatsApp link: never cached, never indexed, the link is not passed on to other sites.
const sharedHeaders = [
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
  { key: 'Cache-Control', value: 'no-store' },
];

const nextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ['mysql2'],
  experimental: { serverActions: { bodySizeLimit: '2mb' } },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }, { source: '/popup/:path*', headers: popupHeaders }, { source: '/s/:path*', headers: sharedHeaders }];
  },
};
export default nextConfig;
