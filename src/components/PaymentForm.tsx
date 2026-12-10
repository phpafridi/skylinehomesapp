'use client';
import { useState } from 'react';
import { money, todayIso } from '@/lib/format';
import { receiptEntry, receiptLabel } from '@/lib/suggest';
import EntryBox from './EntryBox';
import GslSearch, { type GslOpt } from './GslSearch';

type Inst = { id: number; description: string; due: string; left: number; overdue?: boolean };
type Item = { key: string; kind: 'installment' | 'registration'; instId: number; title: string; sub: string; left: number; overdue?: boolean };

const BANK_TYPES: [string, string][] = [['CHEQUE', 'Cheque'], ['BANK_TRANSFER', 'Online transfer'], ['PAY_ORDER', 'Pay order'], ['BANK_DRAFT', 'Bank draft']];

export default function PaymentForm({ action, bookingId, back, insts, banks, regFeeLeft, approved, regNo, fileCode, cashCode, accounts, canEdit }: {
  action: (fd: FormData) => void | Promise<void>;
  bookingId: number; back: string; insts: Inst[]; banks: { code: number; name: string }[]; regFeeLeft: number; approved: boolean;
  regNo: string; fileCode: number | null; cashCode: number | null; accounts: GslOpt[]; canEdit: boolean;
}) {
  const items: Item[] = [
    ...(regFeeLeft > 0 ? [{ key: 'reg', kind: 'registration' as const, instId: 0, title: 'Registration fee', sub: 'One-time fee', left: regFeeLeft }] : []),
    ...(approved ? insts.map((i) => ({ key: 'i' + i.id, kind: 'installment' as const, instId: i.id, title: i.description, sub: `Due ${i.due}`, left: i.left, overdue: i.overdue })) : []),
  ];
  const [sel, setSel] = useState(items.find((i) => i.kind === 'installment')?.key ?? items[0]?.key ?? '');
  const [showAll, setShowAll] = useState(false);
  const item = items.find((i) => i.key === sel);
  const [amount, setAmount] = useState(String(item?.left ?? ''));
  const [how, setHow] = useState<'CASH' | 'BANK' | 'ADJUSTMENT'>('CASH');
  const [bankType, setBankType] = useState('CHEQUE');
  const [bank, setBank] = useState<number | null>(banks[0]?.code ?? null);
  const [adj, setAdj] = useState<number | null>(null);
  const [adjDesc, setAdjDesc] = useState('');
  const mode = how === 'BANK' ? bankType : how;
  const kind = item?.kind ?? 'registration';
  const amt = parseFloat(amount.replace(/,/g, '')) || 0;
  const suggestion = receiptEntry({ amount: amt, mode, cash: cashCode, bank, adj, file: fileCode, label: receiptLabel(regNo, kind, mode, adjDesc) });
  const visible = showAll ? items : items.slice(0, 4);
  const choose = (i: Item) => { setSel(i.key); setAmount(String(i.left)); };
  const big = (on: boolean) => `flex-1 rounded-xl border-2 px-3 py-2.5 text-left ${on ? 'border-brand bg-brand-soft' : 'border-[#E4E7EC] bg-white hover:border-brand-pale'}`;
  const step = (n: number, t: string) => <div className="flex items-center gap-2 text-[13px] font-bold text-[#344054]"><span className="w-6 h-6 rounded-full bg-brand text-white grid place-items-center text-xs">{n}</span>{t}</div>;

  if (!items.length) return <p className="text-sm muted">Nothing is due on this file.</p>;

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="booking_id" value={bookingId} />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="mode" value={mode} />
      {kind === 'installment' && <input type="hidden" name="installment_id" value={item?.instId} />}

      <div className="flex flex-col gap-2">
        {step(1, 'What is being paid?')}
        <div className="flex flex-col gap-1.5">
          {visible.map((i) => (
            <button type="button" key={i.key} onClick={() => choose(i)} className={`${big(sel === i.key)} flex items-center gap-3`}>
              <span className={`w-4 h-4 rounded-full border-2 shrink-0 ${sel === i.key ? 'border-brand bg-brand shadow-[inset_0_0_0_3px_white]' : 'border-[#98A2B3]'}`} />
              <span className="grow"><b className="text-sm">{i.title}</b><span className={`block text-xs ${i.overdue ? 'text-[#B42318] font-semibold' : 'muted'}`}>{i.sub}{i.overdue ? ' · overdue' : ''}</span></span>
              <b className="tabular-nums text-sm">{money(i.left)}</b>
            </button>
          ))}
          {items.length > 4 && <button type="button" className="link text-xs self-start" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show less' : `Show all ${items.length}`}</button>}
        </div>
        {!approved && <p className="text-xs muted">Installments can be received after the booking is approved.</p>}
        <label className="label">Amount received (Rs)
          <input name="amount" className="input text-lg font-bold" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" required />
        </label>
        {kind === 'installment' && amt > (item?.left ?? 0) && <p className="text-xs text-brand font-semibold -mt-1">Extra amount will pay the next installments too.</p>}
      </div>

      <div className="flex flex-col gap-2">
        {step(2, 'How was it paid?')}
        <div className="flex gap-1.5">
          <button type="button" className={big(how === 'CASH')} onClick={() => setHow('CASH')}><b className="text-sm">Cash</b><span className="block text-xs muted">Into Cash in Hand</span></button>
          <button type="button" className={big(how === 'BANK')} onClick={() => setHow('BANK')} disabled={!banks.length}><b className="text-sm">Bank</b><span className="block text-xs muted">Cheque, transfer…</span></button>
          <button type="button" className={big(how === 'ADJUSTMENT')} onClick={() => setHow('ADJUSTMENT')}><b className="text-sm">Other</b><span className="block text-xs muted">Car, plot, goods</span></button>
        </div>
        {how === 'BANK' && (
          <div className="rounded-xl bg-[#F6F7F9] p-3 flex flex-col gap-3">
            <div className="flex gap-1.5 flex-wrap">
              {BANK_TYPES.map(([k, l]) => <button type="button" key={k} onClick={() => setBankType(k)} className={`h-8 px-3 rounded-full text-[13px] font-semibold border ${bankType === k ? 'bg-brand border-brand text-white' : 'bg-white border-[#D0D5DD] text-[#344054]'}`}>{l}</button>)}
            </div>
            <label className="label">Into our bank account
              <select name="bank_gsl" className="input" value={bank ?? ''} onChange={(e) => setBank(Number(e.target.value) || null)}>{banks.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}</select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="label">{bankType === 'BANK_TRANSFER' ? 'Transaction ID' : 'Cheque / slip #'}<input name="instrument_no" className="input" /></label>
              <label className="label">Customer’s bank<input name="drawn_bank" className="input" placeholder="e.g. HBL" /></label>
            </div>
          </div>
        )}
        {how === 'ADJUSTMENT' && (
          <div className="rounded-xl bg-[#F6F7F9] p-3 flex flex-col gap-3">
            <label className="label">What was received *<input name="adj_description" className="input" value={adjDesc} onChange={(e) => setAdjDesc(e.target.value)} placeholder="e.g. Toyota Corolla 2019, LEA-1234" required /></label>
            <div className="label">Record it in account <span className="font-normal muted">(e.g. Vehicles received in payment)</span><GslSearch options={accounts} name="adj_gsl" onChange={setAdj} /></div>
          </div>
        )}
      </div>

      <details className="text-sm">
        <summary className="cursor-pointer font-semibold text-[#475467]">More options: date, receipt text</summary>
        <div className="flex flex-col gap-3 mt-3">
          <label className="label">Date<input type="date" name="date" className="input" defaultValue={todayIso()} required /></label>
          <label className="label">On account of <span className="font-normal muted">(filled in automatically if empty)</span><input name="on_account" className="input" placeholder="Installment for the month of …" /></label>
        </div>
      </details>

      <EntryBox suggestion={suggestion} accounts={accounts} canEdit={canEdit} defaultPost={!!fileCode} />
      <button className="btn btn-primary h-12 text-[15px]">Receive {amt ? `Rs ${amt.toLocaleString('en-US')}` : 'payment'} &amp; print receipt</button>
    </form>
  );
}
