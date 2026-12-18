'use client';
import { useEffect, useState } from 'react';

/** An account on a voucher: click to see its ledger in a small window over the page. Prints as plain text. */
export default function AccountLink({ code, children }: { code: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title="Show this account's ledger"
        className="text-left underline decoration-dotted decoration-[#98A2B3] underline-offset-2 hover:text-brand hover:decoration-brand print:no-underline">
        {children}
      </button>
      {open && (
        <div className="no-print fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setOpen(false)} role="dialog" aria-modal="true" aria-label={`Ledger of account ${code}`}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-[860px] h-[min(620px,90vh)] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-2 border-b border-[#EAECF0]">
              <b className="text-sm">Ledger · {code}</b>
              <div className="flex gap-2">
                <a href={`/accounts/reports/view?r=ledger&gsl=${code}&from=2000-01-01`} className="btn btn-sm">Full ledger</a>
                <button type="button" onClick={() => setOpen(false)} className="btn btn-sm" aria-label="Close">✕ Close</button>
              </div>
            </div>
            <iframe src={`/popup/ledger/${code}`} title={`Ledger of account ${code}`} className="grow w-full border-0" />
          </div>
        </div>
      )}
    </>
  );
}
