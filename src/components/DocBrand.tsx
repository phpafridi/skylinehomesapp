/* eslint-disable @next/next/no-img-element */
import type { PrintStyle } from '@/lib/printstyle-shared';

// Pure pieces (no data loading), used by printed documents and by the live preview in Settings.

const JUSTIFY = { left: 'flex-start', center: 'center', right: 'flex-end', beside: 'center' } as const;

/** Logo on its own line above the heading (nothing when it sits beside the name, or is turned off). */
export function LogoLine({ s, src }: { s: PrintStyle; src: string | null }) {
  if (!src || !s.show || s.align === 'beside') return null;
  return (
    <div style={{ display: 'flex', justifyContent: JUSTIFY[s.align], marginBottom: 4 }}>
      <img src={src} alt="" style={{ height: s.size, maxWidth: '100%', objectFit: 'contain', transform: `translate(${s.x}px, ${s.y}px)` }} />
    </div>
  );
}

/** Logo next to the society name (only when that position is chosen). */
export function LogoBeside({ s, src }: { s: PrintStyle; src: string | null }) {
  if (!src || !s.show || s.align !== 'beside') return null;
  return <img src={src} alt="" style={{ height: s.size, maxWidth: s.size * 4, objectFit: 'contain', transform: `translate(${s.x}px, ${s.y}px)`, flexShrink: 0 }} />;
}

/** Faint picture behind the page. The page around it needs `position: relative`. */
export function Watermark({ s, src }: { s: PrintStyle; src: string | null }) {
  if (!src || !s.wm) return null;
  return (
    <div className="doc-wm" aria-hidden style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', zIndex: 0 }}>
      <img src={src} alt="" style={{ width: `${s.wmSize}%`, opacity: s.wmOpacity / 100, objectFit: 'contain' }} />
    </div>
  );
}
