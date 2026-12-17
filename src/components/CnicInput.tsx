'use client';
import { useState } from 'react';

/** "13 / 13 digits ✓" under a CNIC box (dashes are not counted). */
export function CnicCount({ value, optional }: { value: string; optional?: boolean }) {
  const n = (value || '').replace(/\D/g, '').length;
  if (!n && optional) return null;
  const good = n === 13;
  return (
    <span className={`text-xs font-normal tabular-nums ${good ? 'text-[#067647]' : n > 13 ? 'text-[#B42318]' : 'muted'}`} aria-live="polite">
      {n} / 13 digits{good ? ' ✓' : n > 13 ? ` · ${n - 13} too many` : n ? ` · ${13 - n} more` : ''}
    </span>
  );
}

/** A CNIC box for plain forms, with the digit count below it. */
export default function CnicInput({ name, defaultValue = '', required, placeholder = '17301-1234567-1', optional }: { name: string; defaultValue?: string; required?: boolean; placeholder?: string; optional?: boolean }) {
  const [v, setV] = useState(defaultValue);
  return (
    <>
      <input name={name} className="input" defaultValue={defaultValue} required={required} inputMode="numeric" placeholder={placeholder} onInput={(e) => setV(e.currentTarget.value)} />
      <CnicCount value={v} optional={optional} />
    </>
  );
}
