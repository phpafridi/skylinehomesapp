'use client';

/** Hide or show the sidebar (full screen). Remembered in this browser. */
function setNav(hidden: boolean) {
  if (hidden) document.documentElement.dataset.nav = 'hidden';
  else delete document.documentElement.dataset.nav;
  try { localStorage.setItem('skyline-nav', hidden ? 'hidden' : 'shown'); } catch { /* private mode: just not remembered */ }
}

/** In the sidebar header: hides the sidebar. */
export function NavHide() {
  return (
    <button type="button" onClick={() => setNav(true)} title="Full screen: hide the menu" aria-label="Hide menu (full screen)"
      className="w-8 h-8 rounded-lg grid place-items-center text-white/70 hover:text-white hover:bg-white/10">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16M15 10l-2 2 2 2" /></svg>
    </button>
  );
}

/** Shown only while the sidebar is hidden: brings it back. */
export function NavShow() {
  return (
    <button id="nav-show" type="button" onClick={() => setNav(false)} title="Show the menu" aria-label="Show menu"
      className="no-print absolute top-3 left-3 z-40 h-9 px-3 rounded-lg items-center gap-2 bg-brand-night text-white text-[13px] font-semibold shadow-lg hover:opacity-90">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M4 6h16M4 12h16M4 18h16" /></svg>Menu
    </button>
  );
}
