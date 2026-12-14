import type { Metadata, Viewport } from 'next';
import './globals.css';
import { getTheme, themeCss } from '@/lib/theme';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTheme();
  return { title: 'Skyline Homes – Society Manager', icons: { icon: `/brand/icon?v=${t.version}` } };
}

export async function generateViewport(): Promise<Viewport> {
  const t = await getTheme();
  return { themeColor: t.color };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const t = await getTheme();
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Noto+Nastaliq+Urdu&display=swap" rel="stylesheet" />
        {/* theme colours chosen in Project settings → Theme (values are checked hex colours) */}
        <style>{themeCss(t)}</style>
      </head>
      <body>{children}</body>
    </html>
  );
}
