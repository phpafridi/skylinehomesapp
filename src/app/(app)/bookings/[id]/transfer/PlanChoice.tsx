'use client';
import { useState } from 'react';
import { money } from '@/lib/format';

/** After transfer: keep the current instalment plan for the buyer, or set a new one. */
export default function PlanChoice({ outstanding, canPlan }: { outstanding: number; canPlan: boolean }) {
  const [plan, setPlan] = useState<'same' | 'change'>('same');
  const opt = (k: 'same' | 'change', title: string, sub: string) => (
    <label className={`flex gap-2.5 items-start rounded-xl border p-3 cursor-pointer ${plan === k ? 'border-brand bg-[#F0F7F5] ring-1 ring-brand' : 'border-[#D0D5DD] bg-white'}`}>
      <input type="radio" name="plan" value={k} checked={plan === k} onChange={() => setPlan(k)} className="mt-1 w-4 h-4 accent-brand" />
      <span><b className="text-sm">{title}</b><span className="block text-xs muted">{sub}</span></span>
    </label>
  );
  return (
    <>
      <div className="flex flex-col gap-2">
        <b className="text-sm">Instalment plan for the buyer <span className="font-normal muted">({money(outstanding)} left)</span></b>
        {opt('same', 'Continue the same plan', 'The buyer pays the remaining instalments on their current dates.')}
        {canPlan && opt('change', 'Change the plan', 'After the transfer you set new dates, months and amounts for what is left.')}
      </div>
      <button className="btn btn-primary h-12">{plan === 'change' ? 'Transfer & set new plan' : 'Transfer & print letter'}</button>
    </>
  );
}
