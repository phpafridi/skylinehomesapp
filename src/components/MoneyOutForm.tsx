'use client';
import { useState } from 'react';
import { todayIso } from '@/lib/format';
import { paymentEntry } from '@/lib/suggest';
import EntryBox from './EntryBox';
import type { GslOpt } from './GslSearch';

/** Paying money out (refund, commission): amount, cash/bank, and the accounting entry. */
export default function MoneyOutForm({ action, hidden, defaultAmount, toCode, cashCode, banks, accounts, canEdit, label, submit, disabled }: {
  action: (fd: FormData) => void | Promise<void>;
  hidden: Record<string, string | number>; defaultAmount: number; toCode: number | null; cashCode: number | null;
  banks: { code: number; name: string }[]; accounts: GslOpt[]; canEdit: boolean; label: string; submit: string; disabled?: boolean;
}) {
  const [amount, setAmount] = useState(defaultAmount > 0 ? String(defaultAmount) : '');
  const [mode, setMode] = useState('CASH');
  const [bank, setBank] = useState<number | null>(banks[0]?.code ?? null);
  const amt = parseFloat(amount.replace(/,/g, '')) || 0;
  const pill = (on: boolean) => `h-9 px-3 rounded-full text-[13px] font-semibold border ${on ? 'bg-brand border-brand text-white' : 'bg-white border-[#D0D5DD] text-[#344054]'}`;
  return (
    <form action={action} className="flex flex-col gap-3">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <input type="hidden" name="mode" value={mode} />
      <label className="label">Amount<input name="amount" className="input" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" required /></label>
      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold text-[#344054]">Paid by</span>
        <div className="flex gap-1.5 flex-wrap">
          {[['CASH', 'Cash'], ['CHEQUE', 'Cheque'], ['PAY_ORDER', 'Pay order'], ['BANK_DRAFT', 'Bank draft'], ['BANK_TRANSFER', 'Transfer']].map(([k, l]) => (
            <button type="button" key={k} className={pill(mode === k)} onClick={() => setMode(k)}>{l}</button>
          ))}
        </div>
      </div>
      {mode !== 'CASH' && (
        <div className="grid grid-cols-2 gap-3">
          <label className="label">From our bank
            <select name="bank_gsl" className="input" value={bank ?? ''} onChange={(e) => setBank(Number(e.target.value) || null)}>{banks.map((b) => <option key={b.code} value={b.code}>{b.code} · {b.name}</option>)}</select>
          </label>
          <label className="label">Cheque / ref #<input name="instrument_no" className="input" /></label>
        </div>
      )}
      <label className="label">Notes<input name="notes" className="input" /></label>
      <label className="label">Date<input type="date" name="date" className="input" defaultValue={todayIso()} required /></label>
      <EntryBox suggestion={paymentEntry({ amount: amt, mode, cash: cashCode, bank, to: toCode, label })} accounts={accounts} canEdit={canEdit} defaultPost={!!toCode} />
      <button className="btn btn-primary" disabled={disabled}>{submit}</button>
    </form>
  );
}
