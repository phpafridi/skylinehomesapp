'use client';
import { useState } from 'react';
import { cancelEntry } from '@/lib/suggest';
import { money } from '@/lib/format';
import EntryBox from '@/components/EntryBox';
import type { GslOpt } from '@/components/GslSearch';

export default function CancelForm({ action, id, regNo, paid, file, regFees, transferFees, saleAmount, commercial, comms, accounts, canEdit }: {
  action: (fd: FormData) => void | Promise<void>; id: number; regNo: string; paid: number; file: number | null; regFees: number; transferFees: number;
  saleAmount: number; commercial: boolean; comms: { name: string; type: string; amount: number; agent: number | null; posted: boolean }[]; accounts: GslOpt[]; canEdit: boolean;
}) {
  const [ded, setDed] = useState('0');
  const [rev, setRev] = useState(true);
  const deduction = Math.max(0, parseFloat(ded.replace(/,/g, '')) || 0);
  const suggestion = cancelEntry({
    file, deduction, regFees, transferFees, label: `${regNo} cancelled`,
    saleReverse: saleAmount > 0 ? { commercial, amount: saleAmount } : null,
    commission: rev ? comms.filter((c) => c.posted).map((c) => ({ company: c.type === 'COMPANY', agent: c.agent, amount: c.amount })) : [],
  });
  return (
    <form action={action} className="card-pad flex flex-col gap-3 border-2 !border-[#FECDCA]">
      <input type="hidden" name="id" value={id} />
      <h2>Cancel this file</h2>
      <div className="rounded-xl bg-[#F6F7F9] p-3 text-sm flex flex-col gap-1">
        <div className="flex justify-between"><span>Plan money paid</span><b>{money(paid)}</b></div>
        <div className="flex justify-between"><span>Registration / transfer fees (not refunded)</span><b>{money(regFees + transferFees)}</b></div>
        <div className="flex justify-between border-t border-[#E4E7EC] pt-1"><span>Refund due</span><b>{money(Math.max(0, paid - deduction))}</b></div>
      </div>
      <label className="label">Deduction (kept by society)<input name="deduction" className="input" inputMode="decimal" value={ded} onChange={(e) => setDed(e.target.value)} required /></label>
      <label className="label">Reason *<textarea name="reason" className="input" rows={2} required /></label>
      {comms.length > 0 && (
        <label className="flex gap-2 items-start text-sm"><input type="checkbox" name="reverse_commission" checked={rev} onChange={(e) => setRev(e.target.checked)} className="mt-1 w-4 h-4 accent-brand" />
          <span>Reverse commission ({comms.map((c) => `${c.name} ${money(c.amount)}`).join(', ')})</span></label>
      )}
      <EntryBox suggestion={suggestion} accounts={accounts} canEdit={canEdit} defaultPost={!!file} />
      <button className="btn btn-danger h-12">Cancel file</button>
    </form>
  );
}
