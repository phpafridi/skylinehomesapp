import GslSearch, { type GslOpt } from '@/components/GslSearch';
import { createFileAccount, linkFileAccount } from '@/app/(app)/bookings/file-actions';

/** Highlighted "do this first" box: the file has no account (GSL) yet, so vouchers cannot be made. */
export default function FileAccountPrompt({ bookingId, back, title, why, defaultName, accounts, gls, canLink, canCreate }: {
  bookingId: number; back: string; title: string; why: string; defaultName: string;
  accounts: GslOpt[]; gls: { GL_id: number; GL_name: string; rang_start: number }[]; canLink: boolean; canCreate: boolean;
}) {
  return (
    <div id="file-account" className="rounded-2xl border-2 border-[#F79009] bg-[#FFFAEB] p-4 flex flex-col gap-3 shadow-[0_0_0_4px_rgba(247,144,9,0.15)]">
      <div className="flex gap-3 items-start">
        <span className="shrink-0 grid place-items-center w-8 h-8 rounded-full bg-[#F79009] text-white font-bold">!</span>
        <div>
          <div className="font-bold text-[#93370D]">{title}</div>
          <div className="text-sm text-[#B54708]">{why}</div>
        </div>
      </div>
      {!canLink ? (
        <p className="text-sm font-semibold text-[#93370D]">Ask an accounts user to create or link the account (GSL) for this file.</p>
      ) : (
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(240px,1fr))]">
          <form action={linkFileAccount} className="flex flex-col gap-2 rounded-xl bg-white border border-[#FEDF89] p-3">
            <input type="hidden" name="id" value={bookingId} />
            <input type="hidden" name="back" value={back} />
            <span className="font-semibold text-sm">Link an existing GSL</span>
            <div className="label">Account<GslSearch options={accounts} name="gsl_code" /></div>
            <button className="btn btn-sm self-start">Link GSL</button>
          </form>
          {canCreate ? (
            <form action={createFileAccount} className="flex flex-col gap-2 rounded-xl bg-white border border-[#FEDF89] p-3">
              <input type="hidden" name="id" value={bookingId} />
              <input type="hidden" name="back" value={back} />
              <span className="font-semibold text-sm">Or create a new GSL</span>
              <label className="label">Under GL<select name="gl_id" className="input" defaultValue={(gls.find((g) => g.rang_start === 3100000) ?? gls[0])?.GL_id}>{gls.map((g) => <option key={g.GL_id} value={g.GL_id}>{g.rang_start} · {g.GL_name}</option>)}</select></label>
              <label className="label">Account name<input name="name" className="input" defaultValue={defaultName} /></label>
              <button className="btn btn-primary btn-sm self-start">Create &amp; link GSL</button>
            </form>
          ) : <p className="text-xs muted self-center">Creating a new GSL needs the Chart of Accounts permission.</p>}
        </div>
      )}
    </div>
  );
}
