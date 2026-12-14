'use client';
import { useState } from 'react';
import { receiptEntry, receiptLabel } from '@/lib/suggest';
import EntryBox from '@/components/EntryBox';
import GslSearch, { type GslOpt } from '@/components/GslSearch';

export default function FeeBox({ seller, regNo, plotText, sellerCode, sellerAcc, newCode, cashCode, banks, accounts, canEdit, canLink }: {
  seller: string; regNo: string; plotText: string; sellerCode: number | null; sellerAcc: string | null; newCode: number | null;
  cashCode: number | null; banks: { code: number; name: string }[]; accounts: GslOpt[]; canEdit: boolean; canLink: boolean;
}) {
  const [acct, setAcct] = useState<'new' | 'link'>('new');
  const [linkCode, setLinkCode] = useState<number | null>(null);
  const buyerCode = acct === 'new' ? newCode : linkCode;
  const choice = (k: 'new' | 'link', title: string) => (
    <label className={`flex gap-2 items-center rounded-lg border px-3 h-10 cursor-pointer text-sm font-semibold ${acct === k ? 'border-brand bg-[#F0F7F5] ring-1 ring-brand' : 'border-[#D0D5DD] bg-white'}`}>
      <input type="radio" name="buyer_gsl" value={k} checked={acct === k} onChange={() => setAcct(k)} className="w-4 h-4 accent-brand" />{title}
    </label>
  );
  const [fee, setFee] = useState('0');
  const [mode, setMode] = useState('CASH');
  const [bank, setBank] = useState<number | null>(banks[0]?.code ?? null);
  const amt = parseFloat(fee.replace(/,/g, '')) || 0;
  const pill = (on: boolean) => `h-9 px-3 rounded-full text-[13px] font-semibold border ${on ? 'bg-brand border-brand text-white' : 'bg-white border-[#D0D5DD] text-[#344054]'}`;
  return (
    <>
      <div className="rounded-xl border-2 border-brand/40 p-3 text-sm flex flex-col gap-2.5">
        <b className="flex items-center gap-2"><span className="grid place-items-center w-6 h-6 rounded-full bg-brand text-white text-xs">1</span>Accounts (GSL)</b>
        <div className="flex gap-2"><span className="shrink-0 w-[52px] text-xs muted pt-0.5">Seller</span>
          {sellerCode ? <span><b className="tabular-nums">{sellerCode}</b> · {sellerAcc} <span className="block text-xs muted">Stays as it is, with {seller}’s full history.</span></span>
            : <span className="muted">No account was linked.</span>}
        </div>
        <div className="flex gap-2"><span className="shrink-0 w-[52px] text-xs muted pt-2">Buyer</span>
          <div className="flex flex-col gap-2 grow min-w-0">
            <div className="grid grid-cols-2 gap-2">
              {choice('new', 'Create new GSL')}
              {canLink && choice('link', 'Link existing GSL')}
            </div>
            {acct === 'new' ? (
              newCode ? <span><b className="tabular-nums">{newCode}</b> · {regNo} · {plotText} · <i>buyer’s name</i> <span className="block text-xs text-[#067647] font-semibold">Created automatically on transfer.</span></span>
                : <span className="text-[#B42318] font-semibold">The customer files GL is full; add a GL in Charts of Accounts, or link an existing GSL.</span>
            ) : (
              <div className="flex flex-col gap-1">
                <GslSearch options={accounts.filter((a) => a.code !== sellerCode && a.code !== newCode)} name="buyer_gsl_code" onChange={setLinkCode} />
                <span className="text-xs muted">For example the buyer’s own account if they already have one. It must not be another file’s account.</span>
              </div>
            )}
            <span className="text-xs muted">The transfer fee and all further payments on this file go to the buyer’s account.</span>
          </div>
        </div>
      </div>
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
      {amt > 0 && <EntryBox suggestion={receiptEntry({ amount: amt, mode, cash: cashCode, bank, adj: null, file: buyerCode, label: receiptLabel(regNo, 'transfer', mode) })} accounts={accounts} canEdit={canEdit} defaultPost={!!buyerCode} note="Dr Cash or Bank, Cr the buyer’s account. Goes to Authenticate Vouchers." />}
    </>
  );
}
