'use client';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Stops double saves on every form: after a form is sent, its submit buttons are locked
 * until the result arrives (form reset, or the page/URL changes), with a 20 s safety unlock.
 * Locking happens just after the browser and React have read the form, so a clicked button's
 * own value (e.g. Approve / Reject) is still sent.
 */
const BUSY = 'data-busy';
const timers = new WeakMap<HTMLFormElement, number>();

function buttons(form: HTMLFormElement) {
  const own = Array.from(form.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button:not([type="button"]):not([type="reset"]), input[type="submit"]'));
  const outside = form.id ? Array.from(document.querySelectorAll<HTMLButtonElement>(`button[form="${CSS.escape(form.id)}"]`)) : [];
  return [...own, ...outside];
}
function unlock(form: HTMLFormElement) {
  for (const b of buttons(form)) if (b.hasAttribute(BUSY)) { b.removeAttribute(BUSY); b.disabled = false; b.removeAttribute('aria-busy'); }
  form.removeAttribute(BUSY);
  const t = timers.get(form); if (t) window.clearTimeout(t);
}
function unlockAll() { document.querySelectorAll<HTMLFormElement>(`form[${BUSY}]`).forEach(unlock); }

export default function SubmitGuard() {
  const path = usePathname();
  const search = useSearchParams();

  useEffect(() => {
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement;
      if (!(form instanceof HTMLFormElement) || form.hasAttribute('data-no-lock')) return;
      if (form.hasAttribute(BUSY)) { e.preventDefault(); e.stopImmediatePropagation(); return; } // second click while saving
      form.setAttribute(BUSY, ''); // at once: any further submit of this form is ignored
      window.setTimeout(() => {
        if (form.dataset.blocked) { delete form.dataset.blocked; form.removeAttribute(BUSY); return; } // a check on the page stopped this save (e.g. wrong accounting entry)
        for (const b of buttons(form)) if (!b.disabled) { b.setAttribute(BUSY, ''); b.setAttribute('aria-busy', 'true'); b.disabled = true; }
        timers.set(form, window.setTimeout(() => unlock(form), 20000));
      }, 0);
    };
    const onReset = (e: Event) => { const f = e.target as HTMLFormElement; if (f instanceof HTMLFormElement) window.setTimeout(() => unlock(f), 0); };
    const onShow = () => unlockAll(); // back/forward cache
    document.addEventListener('submit', onSubmit, true);
    document.addEventListener('reset', onReset, true);
    window.addEventListener('pageshow', onShow);
    return () => { document.removeEventListener('submit', onSubmit, true); document.removeEventListener('reset', onReset, true); window.removeEventListener('pageshow', onShow); };
  }, []);

  // A new page or a ?ok= / ?err= result means the save finished
  useEffect(() => { unlockAll(); }, [path, search]);
  return null;
}
