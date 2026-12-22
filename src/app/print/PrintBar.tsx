'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useSharedDoc } from './ShareContext';
import { createShareLink, getShareInfo, type ShareInfo } from './share-actions';
import { download, makePdf, waNumber } from '@/lib/pdf-client';

type Share = { kind: string; id: number };

const docEl = () => document.querySelector<HTMLElement>('[data-doc]');

function WaIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z" />
    </svg>
  );
}

function message(i: Extract<ShareInfo, { info: unknown }>, name: string, link: string | null) {
  const lines = [
    `Assalam o Alaikum${name ? ' ' + name : ''},`,
    `Please find your ${i.info.title} (${i.info.ref}) from ${i.info.project}.`,
    link ? `Open or download the PDF: ${link}` : 'The PDF is attached.',
    link ? `(This link works for ${i.days} days.)` : '',
    i.footer,
  ];
  return lines.filter(Boolean).join('\n');
}

function WhatsAppPanel({ share, onClose }: { share: Share; onClose: () => void }) {
  const [info, setInfo] = useState<ShareInfo | null>(null);
  const [phone, setPhone] = useState('');
  const [text, setText] = useState('');
  const [edited, setEdited] = useState(false);
  const [busy, setBusy] = useState<'' | 'link' | 'pdf'>('');
  const [err, setErr] = useState('');
  const [sent, setSent] = useState<{ wa: string; url?: string } | null>(null);
  const [pdf, setPdf] = useState<File | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    getShareInfo(share.kind, share.id).then((r) => {
      setInfo(r);
      if ('info' in r) {
        setPhone(r.info.phones[0] || '');
        setText(message(r, r.info.name || '', '{link}'));
      }
    }).catch(() => setInfo({ error: 'Could not load the details. Check your connection.' }));
  }, [share.kind, share.id]);

  if (!info) return <div className="p-4 text-sm muted">Loading…</div>;
  if ('error' in info) return <div className="p-4 text-sm text-[#B42318]">{info.error}</div>;

  const num = waNumber(phone);
  const waUrl = (body: string) => `https://wa.me/${num}?text=${encodeURIComponent(body)}`;
  const withLink = (link: string) => (text.includes('{link}') ? text.replace('{link}', link) : `${text}\n${link}`);
  const noLinkText = () => (edited ? text.replace(/.*\{link\}.*\n?/g, '').replace(/\(This link works.*\)\n?/g, '') : message(info, info.info.name || '', null));

  async function sendLink() {
    setErr(''); setBusy('link'); setSent(null);
    const tab = window.open('about:blank', '_blank'); // opened now, while the click still counts, so it is not blocked
    try {
      const r = await createShareLink(share.kind, share.id, phone);
      if ('error' in r) { tab?.close(); setErr(r.error); return; }
      const wa = waUrl(withLink(r.url));
      if (tab) tab.location.href = wa;
      setSent({ wa, url: r.url });
    } catch {
      tab?.close();
      setErr('Could not make the link. Check your connection and try again.');
    } finally { setBusy(''); }
  }

  async function preparePdf() {
    setErr(''); setBusy('pdf');
    try {
      const el = docEl();
      if (!el) throw new Error('no doc');
      const blob = await makePdf(el);
      setPdf(new File([blob], info && 'info' in info ? info.info.filename : 'document.pdf', { type: 'application/pdf' }));
    } catch {
      setErr('Could not make the PDF. Try again, or use “Send link”.');
    } finally { setBusy(''); }
  }

  const canShareFiles = !!pdf && typeof navigator !== 'undefined' && !!navigator.canShare && navigator.canShare({ files: [pdf] });

  async function sharePdf() {
    if (!pdf) return;
    try {
      await navigator.share({ files: [pdf], text: noLinkText() });
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') setErr('Sharing did not work on this device. Use “Download & open chat”.');
    }
  }
  function downloadAndChat() {
    if (!pdf) return;
    download(pdf, pdf.name);
    window.open(waUrl(noLinkText()), '_blank');
  }

  return (
    <div className="p-4 flex flex-col gap-3 text-sm">
      <div className="flex justify-between items-start gap-3">
        <div>
          <div className="font-bold text-base flex items-center gap-2"><WaIcon className="w-5 h-5 text-[#25D366]" />Send on WhatsApp</div>
          <div className="muted text-xs mt-0.5">{info.info.title} · {info.info.ref}{info.info.name ? ` · ${info.info.name}` : ''}</div>
        </div>
        <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close">✕</button>
      </div>
      <div className="grid sm:grid-cols-[minmax(0,1fr)_auto] gap-2 items-end">
        <label className="label">WhatsApp number
          <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0300-1234567" inputMode="tel" list="wa-phones" />
          <datalist id="wa-phones">{info.info.phones.map((p) => <option key={p} value={p} />)}</datalist>
        </label>
        {info.info.phones.length > 1 && (
          <div className="flex gap-1.5">{info.info.phones.map((p) => <button key={p} type="button" className={`btn btn-sm ${p === phone ? 'btn-primary' : ''}`} onClick={() => setPhone(p)}>{p}</button>)}</div>
        )}
      </div>
      <div className="text-xs muted -mt-1">{num ? <>Sends to <b>+{num}</b></> : 'No number: WhatsApp will ask you to choose the contact.'}</div>
      <label className="label">Message
        <textarea className="input py-2 min-h-[120px]" value={text} onChange={(e) => { setText(e.target.value); setEdited(true); }} />
        <span className="text-xs font-normal muted">{'{link}'} is replaced by the document link.</span>
      </label>
      {err && <div className="rounded-lg bg-[#FEF3F2] text-[#B42318] px-3 py-2">{err}</div>}
      <div className="grid md:grid-cols-2 gap-3">
        <div className="rounded-xl border border-[#E4E7EC] p-3 flex flex-col gap-2">
          <b>1 · Send a link</b>
          <span className="text-xs muted">Fastest. The customer taps the link to see the document and download the PDF. Works from any computer or phone.</span>
          {info.canLink
            ? <button type="button" className="btn bg-[#25D366] text-white border-[#25D366] hover:brightness-95" onClick={sendLink} disabled={!!busy}><WaIcon />{busy === 'link' ? 'Making link…' : 'Send link on WhatsApp'}</button>
            : <span className="text-xs text-[#B54708]">You need the permission “Send documents to customers on WhatsApp”.</span>}
          {sent && (
            <div className="text-xs flex flex-col gap-1.5">
              <span className="text-[#05603A] font-semibold">Link ready. If WhatsApp did not open, use the button:</span>
              <div className="flex flex-wrap gap-1.5">
                <a href={sent.wa} target="_blank" rel="noopener noreferrer" className="btn btn-sm">Open WhatsApp chat</a>
                {sent.url && <button type="button" className="btn btn-sm" onClick={() => { navigator.clipboard?.writeText(sent.url!); setCopied(true); }}>{copied ? 'Copied' : 'Copy link'}</button>}
              </div>
            </div>
          )}
        </div>
        <div className="rounded-xl border border-[#E4E7EC] p-3 flex flex-col gap-2">
          <b>2 · Send the PDF file</b>
          <span className="text-xs muted">The PDF itself goes in the chat. On a phone it opens the share menu (choose WhatsApp). On a computer it downloads the PDF and opens the chat: attach the file there.</span>
          {!pdf
            ? <button type="button" className="btn" onClick={preparePdf} disabled={!!busy}>{busy === 'pdf' ? 'Making PDF…' : 'Make PDF'}</button>
            : (
              <div className="flex flex-wrap gap-1.5">
                {canShareFiles && <button type="button" className="btn bg-[#25D366] text-white border-[#25D366]" onClick={sharePdf}><WaIcon />Share PDF</button>}
                <button type="button" className={`btn ${canShareFiles ? '' : 'bg-[#25D366] text-white border-[#25D366]'}`} onClick={downloadAndChat}><WaIcon />Download &amp; open chat</button>
              </div>
            )}
        </div>
      </div>
    </div>
  );
}

export default function PrintBar({ back, note, share }: { back?: { href: string; label: string }; note?: string; share?: Share }) {
  const shared = useSharedDoc();
  const sp = useSearchParams();
  const [open, setOpen] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfErr, setPdfErr] = useState('');
  const auto = useRef(false);
  useEffect(() => {
    if (!auto.current && share && sp.get('wa') === '1') { auto.current = true; setOpen(true); }
  }, [share, sp]);

  async function savePdf(filename: string) {
    setPdfErr(''); setPdfBusy(true);
    try {
      const el = docEl();
      if (!el) throw new Error('no doc');
      if (share && !shared) {
        const r = await getShareInfo(share.kind, share.id).catch(() => null);
        if (r && 'info' in r) filename = r.info.filename;
      }
      download(await makePdf(el), filename);
    } catch {
      setPdfErr('Could not make the PDF. Use Print → “Save as PDF” instead.');
    } finally { setPdfBusy(false); }
  }

  if (shared) {
    return (
      <div className="no-print sticky top-0 z-10 bg-white border-b border-[#E4E7EC] px-4 sm:px-6 py-3 flex flex-wrap gap-3 items-center">
        <div className="text-sm"><b>{shared.project}</b><span className="muted"> · {shared.title}</span></div>
        <div className="ml-auto flex gap-2 items-center">
          {pdfErr && <span className="text-xs text-[#B42318]">{pdfErr}</span>}
          <button className="btn btn-primary btn-sm" onClick={() => savePdf(shared.filename)} disabled={pdfBusy}>{pdfBusy ? 'Making PDF…' : 'Download PDF'}</button>
          <button className="btn btn-sm" onClick={() => window.print()}>Print</button>
        </div>
      </div>
    );
  }

  return (
    <div className="no-print sticky top-0 z-10 bg-white border-b border-[#E4E7EC]">
      <div className="px-6 py-3 flex flex-wrap gap-3 items-center">
        {back && <Link href={back.href} className="link text-sm">← {back.label}</Link>}
        {note && <span className="text-sm font-semibold text-[#05603A]">{note}</span>}
        <div className="ml-auto flex flex-wrap gap-2 items-center">
          {pdfErr && <span className="text-xs text-[#B42318]">{pdfErr}</span>}
          {share && <button className="btn btn-sm" onClick={() => savePdf(`${share.kind}-${share.id}.pdf`)} disabled={pdfBusy}>{pdfBusy ? 'Making PDF…' : 'PDF'}</button>}
          {share && <button className={`btn btn-sm ${open ? 'btn-primary' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}><WaIcon className="w-4 h-4 text-[#25D366]" />WhatsApp</button>}
          <button className="btn btn-primary btn-sm" onClick={() => window.print()}>Print</button>
        </div>
      </div>
      {open && share && <div className="border-t border-[#E4E7EC] max-w-[900px] mx-auto"><WhatsAppPanel share={share} onClose={() => setOpen(false)} /></div>}
    </div>
  );
}
