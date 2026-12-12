'use client';
import { useState } from 'react';
import { receiptEntry, receiptLabel } from '@/lib/suggest';
import EntryBox from '@/components/EntryBox';
import type { GslOpt } from '@/components/GslSearch';

export default function FeeBox({ seller, regNo, fileCode, cashCode, banks, accounts, canEdit }: {
  seller: string; regNo: string; fileCode: number | null; cashCode: number | null; banks: { code: number; name: string }[]; accounts: GslOpt[]; canEdit: boolean;
}) {
  const [fee, setFee] = useState('0');
  const [mode, setMode] = useState('CASH');
  const [bank, setBank] = useState<number | null>(banks[0]?.code ?? null);
  const amt = parseFloat(fee.replace(/,/g, '')) || 0;
  const pill = (on: boolean) => `h-9 px-3 rounded-full text-[13px] font-semibold border ${on ? 'bg-brand border-brand text-white' : 'bg-white border-[#D0D5DD] text-[#344054]'}`;
  return (
    <>
      <input type="hidden" name="mode" value={mode} />
      <label className="label">Transfer fee <span className="font-normal muted">(paid by the new owner)</span><input name="fee" className="input" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} /></label>
      <input type="hidden" name="fee_paid_by" value="BUYER" />
      <p className="text-xs muted -mt-1">The receipt is made in the new owner’s name. {seller} (the seller) pays nothing here.</p>
      <div className="flex gap-1.5 flex-wrap">
        {[['CASH', 'Cash'], ['CHEQUE', 'Cheque'], ['PAY_ORDER', 'Pay order'], ['BANK_DRAFT', 'Bank draft'], ['BANK_TRANSFER', 'Transfer']].map(([k, l]) => <button type="button" key={k} className={pill(mode === k)} onClick={() => setMode(k)}>{l}</button>)}
      </div>
      {mode !== 'CASH' && (
        <div className="grid grid-cols-2 gap-3">
          <label className="label">Into our bank<select name="bank_gsl" className="input" value={bank ?? ''} onChange={(e) => setBank(Number(e.target.value) || null)}>{banks.map((b) => <option key={b.code} value={b.code}>{b.code} · {b.name}</option>)}</select></label>
          <label className="label">Cheque / ref #<input name="instrument_no" className="input" /></label>
        </div>
      )}
      {amt > 0 && <EntryBox suggestion={receiptEntry({ amount: amt, mode, cash: cashCode, bank, adj: null, file: fileCode, label: receiptLabel(regNo, 'transfer', mode) })} accounts={accounts} canEdit={canEdit} defaultPost={!!fileCode} />}
      {fileCode && canEdit && (
        <label className="flex gap-2 items-start text-sm"><input type="checkbox" name="rename_account" defaultChecked className="mt-1 w-4 h-4 accent-brand" /><span>Rename the file account to the new owner (its history stays)</span></label>
      )}
    </>
  );
}
