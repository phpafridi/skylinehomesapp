import type { Metadata, Viewport } from 'next';
import './globals.css';
import { getTheme, themeCss } from '@/lib/theme';
import { Suspense } from 'react';
import SubmitGuard from '@/components/SubmitGuard';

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
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Noto+Nastaliq+Urdu&display=swap" rel="stylesheet" />
        {/* theme colours chosen in Project settings → Theme (values are checked hex colours) */}
        <style>{themeCss(t)}</style>
        {/* hidden sidebar (full screen) is remembered in this browser; set before the page draws so it does not flash */}
        <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('skyline-nav')==='hidden')document.documentElement.dataset.nav='hidden'}catch(e){}" }} />
      </head>
      <body>{children}<Suspense fallback={null}><SubmitGuard /></Suspense></body>
    </html>
  );
}
