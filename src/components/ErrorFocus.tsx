'use client';
import { useEffect } from 'react';
import { useSearchParams } from 'next/navigation';

/**
 * When a save fails, find the field the error is about, open it if it is folded away,
 * scroll to it, focus it, mark it red and show the message next to it.
 * The error comes from ?err=… (server redirect) or from a form's returned error (message prop).
 * A server action can name the field exactly with ?f=<input name>.
 */

// error text → where to look (CSS selectors; "label:Text" = input inside the label starting with Text; "@entry" = accounting entry box)
const RULES: [RegExp, string[]][] = [
  [/accounting entry|for every line|not balanced|debit and credit/i, ['@entry']],
  [/wrong username or password/i, ['[name=password]']],
  [/passwords do not match/i, ['[name=password2]']],
  [/password/i, ['[name=password]']],
  [/username/i, ['[name=username]']],
  [/customer name/i, ['label:Customer name']],
  [/new owner name/i, ['[name=name]']],
  [/cnic/i, ['[name=cnic]', 'label:CNIC']],
  [/contact number|phone/i, ['[name=phone1]', 'label:Contact 1']],
  [/address is required/i, ['label:Address *']],
  [/choose a plot/i, ['[name=plot_id]', 'label:Plot']],
  [/discount/i, ['[aria-label="Discount"]', '[name=discount]']],
  [/installment month|monthly installment|down payment/i, ['[aria-label="Down payment amount"]', '[aria-label="Custom months"]']],
  [/describe what was received/i, ['[name=adj_description]']],
  [/pick an account|account \(gsl\)/i, ['input[aria-label="Search GSL"]']],
  [/bank/i, ['[name=bank_gsl]']],
  [/deduction/i, ['[name=deduction]']],
  [/reason/i, ['[name=reason]', 'textarea']],
  [/plot number|number range/i, ['[name=plot_no]', '[name=from]']],
  [/range|codes must be inside|codes are already used|no room left/i, ['[name=start]']],
  [/\bcode\b/i, ['[name=code]']],
  [/project name/i, ['label:Project name', '[name=name]']],
  [/block/i, ['[aria-label="Block name"]', '[name=block]', '[name=name]']],
  [/categor/i, ['[aria-label="Category name"]', '[aria-label="Number of plots"]']],
  [/date/i, ['input[type=date]']],
  [/amount|refund|payable|balance due|more than zero/i, ['[name=amount]', '[name=fee]']],
  [/description is required/i, ['[name=description]']],
  [/name is required|name and username|account name|gl name|department name|role name/i, ['[name=name]']],
];

let lastForm: HTMLFormElement | null = null;
let snapshot: { name: string; i: number; value: string }[] = [];
let signature = '';
const sig = (f: HTMLFormElement) => Array.from(f.elements).map((e) => (e as HTMLInputElement).name || (e.tagName === 'BUTTON' ? 'B:' + (e.textContent || '').trim() : '')).filter((n) => n && !n.startsWith('$')).sort().join('|');

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
const keepable = (el: Element): el is Field => {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) return false;
  if (!el.name) return false;
  if (el instanceof HTMLInputElement && ['hidden', 'password', 'checkbox', 'radio', 'file', 'submit', 'button'].includes(el.type)) return false;
  return true;
};
const named = (form: HTMLFormElement) => {
  const seen: Record<string, number> = {};
  return (Array.from(form.elements).filter(keepable) as Field[]).map((el) => ({ el, name: el.name, i: (seen[el.name] = (seen[el.name] ?? -1) + 1) }));
};

if (typeof window !== 'undefined') {
  window.addEventListener('submit', (e) => {
    lastForm = e.target as HTMLFormElement;
    snapshot = named(lastForm).map(({ el, name, i }) => ({ name, i, value: el.value }));
    signature = sig(lastForm);
  }, true);
}

/** React clears a form after its action runs; after a failed save put back what the user typed. */
function restoreTyped() {
  if (!snapshot.length) return;
  let form = lastForm && lastForm.isConnected ? lastForm : null;
  if (form && sig(form) !== signature) form = null;
  if (!form) form = Array.from(document.forms).find((f) => sig(f) === signature) || null;
  if (!form) return;
  for (const { el, name, i } of named(form)) {
    const old = snapshot.find((s) => s.name === name && s.i === i);
    if (old && old.value && !el.value) {
      const proto = Object.getPrototypeOf(el);
      Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, old.value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
  lastForm = form;
}

const visible = (el: Element) => (el as HTMLElement).offsetParent !== null || (el as HTMLElement).getClientRects().length > 0;

function openFolded(el: Element) {
  for (let p = el.parentElement; p; p = p.parentElement) if (p.tagName === 'DETAILS') (p as HTMLDetailsElement).open = true;
}

function find(selector: string, scope: ParentNode): HTMLElement | null {
  let list: Element[] = [];
  if (selector.startsWith('label:')) {
    const text = selector.slice(6).toLowerCase();
    list = Array.from(scope.querySelectorAll('label'))
      .filter((l) => (l.textContent || '').trim().toLowerCase().startsWith(text))
      .map((l) => l.querySelector('input, select, textarea'))
      .filter(Boolean) as Element[];
  } else {
    list = Array.from(scope.querySelectorAll(selector)).filter((e) => (e as HTMLInputElement).type !== 'hidden');
  }
  for (const el of list) { openFolded(el); if (visible(el)) return el as HTMLElement; }
  return null;
}

function bubble(el: HTMLElement, message: string) {
  document.querySelectorAll('.field-error-bubble').forEach((b) => b.remove());
  const r = el.getBoundingClientRect();
  const b = document.createElement('div');
  b.className = 'field-error-bubble';
  b.textContent = message;
  b.style.left = `${r.left + window.scrollX}px`;
  b.style.top = `${r.bottom + window.scrollY + 6}px`;
  b.style.maxWidth = `${Math.max(240, r.width)}px`;
  document.body.appendChild(b);
  const clear = () => { el.classList.remove('field-error'); b.remove(); el.removeEventListener('input', clear); el.removeEventListener('change', clear); };
  el.addEventListener('input', clear);
  el.addEventListener('change', clear);
  window.setTimeout(() => b.remove(), 12000);
}

export function focusError(message: string, field?: string | null) {
  if (!message) return;
  restoreTyped();
  // React may reset the form a moment after the failed action; put the typed values back again (only empty fields are filled)
  window.setTimeout(restoreTyped, 350);
  window.setTimeout(restoreTyped, 1000);
  const scope: ParentNode = lastForm && lastForm.isConnected ? lastForm : document;
  const targets = field ? [`[name="${field}"]`] : RULES.find(([re]) => re.test(message))?.[1] || [];
  for (const t of targets) {
    if (t === '@entry') { window.dispatchEvent(new CustomEvent('skyline:fix-entry')); return; }
    const el = find(t, scope) || (scope !== document ? find(t, document) : null);
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      window.setTimeout(() => {
        el.focus({ preventScroll: true });
        if (el instanceof HTMLInputElement && el.type !== 'checkbox' && el.type !== 'date') el.select();
        el.classList.add('field-error');
        bubble(el, message);
      }, 250);
      return;
    }
  }
  // nothing matched: bring the message itself into view
  const alert = document.querySelector('.alert-err') as HTMLElement | null;
  if (alert) { alert.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
}

/** Inside a form that shows its own error: <ErrorFocus message={state.error} nonce={state} /> */
export default function ErrorFocus({ message, nonce }: { message?: string; nonce?: unknown }) {
  useEffect(() => {
    if (!message) return;
    const t = window.setTimeout(() => focusError(message), 80);
    return () => window.clearTimeout(t);
  }, [message, nonce]);
  return null;
}

/** Once in the app layout (inside <Suspense>): reacts to ?err= and ?f= after a server redirect. */
export function UrlErrorFocus() {
  const sp = useSearchParams();
  const err = sp.get('err') || '';
  const f = sp.get('f');
  useEffect(() => {
    if (!err) return;
    const t = window.setTimeout(() => focusError(err, f), 80);
    return () => window.clearTimeout(t);
  }, [err, f]);
  return null;
}
