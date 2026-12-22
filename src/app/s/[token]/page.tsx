import type { Metadata } from 'next';
import { dmy } from '@/lib/format';
import { docInfo, openLink, type ShareKind } from '@/lib/share';
import { clientIp, ipBlockedMessage, ipFailure } from '@/lib/security';
import { SharedDocProvider } from '../../print/ShareContext';
import Receipt from '../../print/receipt/[id]/page';
import Voucher from '../../print/voucher/[id]/page';
import Statement from '../../print/statement/[id]/page';
import Plan from '../../print/plan/[id]/page';
import Application from '../../print/application/[id]/page';
import Membership from '../../print/membership/[id]/page';
import Oath from '../../print/oath/[id]/page';
import Possession from '../../print/possession/[id]/page';
import Transfer from '../../print/transfer/[id]/page';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Document', robots: { index: false, follow: false } };

type DocPage = (p: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) => Promise<React.ReactElement>;
const PAGES: Record<ShareKind, DocPage> = {
  receipt: Receipt as DocPage, voucher: Voucher as DocPage, statement: Statement as DocPage, plan: Plan as DocPage, application: Application as DocPage,
  membership: Membership as DocPage, oath: Oath as DocPage, possession: Possession as DocPage, transfer: Transfer as DocPage,
};

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <div className="min-h-screen bg-[#F6F7F9] grid place-items-center p-6">
      <div className="card-pad max-w-md text-center flex flex-col gap-2"><h1 className="text-xl font-bold">{title}</h1><p className="muted text-sm">{text}</p></div>
    </div>
  );
}

// A document sent to a customer on WhatsApp. Opens without signing in, only with the private link, until it expires or is switched off.
export default async function SharedDocument({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ip = await clientIp();
  const blocked = await ipBlockedMessage(ip, 'LOGIN');
  if (blocked) return <Notice title="Access blocked" text={blocked} />;
  const r = await openLink(token);
  if ('error' in r) {
    if (r.error === 'missing') await ipFailure(ip, '(wrong shared link)'); // guessing links gets the IP blocked like wrong passwords
    if (r.error === 'expired') return <Notice title="This link has expired" text="Please ask the society office to send the document again." />;
    if (r.error === 'off') return <Notice title="This link was switched off" text="Please ask the society office to send the document again." />;
    return <Notice title="Link not found" text="Please check that the whole link was opened, or ask the society office to send it again." />;
  }
  const info = await docInfo(r.link.kind, r.link.ref_id);
  if (!info) return <Notice title="Document not found" text="This document is no longer available. Please contact the society office." />;
  const Page = PAGES[info.kind];
  const title = info.title.charAt(0).toUpperCase() + info.title.slice(1);
  return (
    <SharedDocProvider value={{ project: info.project, title: `${title} · ${info.ref}`, filename: info.filename, expires: r.link.expires_at }}>
      <div data-share className="bg-[#F6F7F9] min-h-screen print:bg-white">
        <Page params={Promise.resolve({ id: String(info.id) })} searchParams={Promise.resolve({})} />
        <p className="no-print text-center text-xs muted pb-8">This link works until {dmy(r.link.expires_at)}.</p>
      </div>
    </SharedDocProvider>
  );
}
