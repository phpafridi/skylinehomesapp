'use client';
import { useEffect, useRef, useState } from 'react';

/**
 * Profile picture picker. The photo is shrunk in the browser (max 600 px, JPEG) before it is sent,
 * so phone photos upload quickly and stay small in the database.
 */
export default function PhotoInput({ current, name = 'photo', label = 'Profile picture', removeName = 'remove_photo', maxPx = 600, wide = false, hint = 'Shown on the customer page and printed on the forms.' }: {
  current?: string | null; name?: string; label?: string; removeName?: string; maxPx?: number; wide?: boolean; hint?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(current ?? null);
  const [removed, setRemoved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const keep = useRef<File | null>(null);

  // React resets the form after a failed save; put the chosen photo back so it is not lost silently
  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const onReset = () => window.setTimeout(() => {
      if (keep.current && ref.current && !ref.current.files?.length) {
        const dt = new DataTransfer(); dt.items.add(keep.current); ref.current.files = dt.files;
      }
    }, 0);
    form.addEventListener('reset', onReset);
    return () => form.removeEventListener('reset', onReset);
  }, []);

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    setErr('');
    if (!f) return;
    if (!/^image\//.test(f.type)) { setErr('Choose a photo (JPG, PNG or WebP)'); e.target.value = ''; return; }
    setBusy(true);
    try {
      const img = await createImageBitmap(f);
      const scale = Math.min(1, maxPx / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const blob: Blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('shrink failed'))), 'image/jpeg', 0.85));
      const small = new File([blob], `${name}.jpg`, { type: 'image/jpeg' });
      const dt = new DataTransfer();
      dt.items.add(small);
      if (ref.current) ref.current.files = dt.files;
      keep.current = small;
      setPreview(URL.createObjectURL(small));
      setRemoved(false);
    } catch {
      setErr('This photo could not be read. Try another one.');
      if (ref.current) ref.current.value = '';
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-4">
      <div className={`${wide ? 'w-[150px] h-[96px]' : 'w-[88px] h-[104px]'} rounded-xl border border-[#D0D5DD] bg-[#F9FAFB] overflow-hidden grid place-items-center shrink-0`}>
        {preview && !removed ? <img src={preview} alt={label} className={`w-full h-full ${wide ? 'object-contain' : 'object-cover'}`} /> : <span className="text-[11px] muted text-center px-2">No picture</span>}
      </div>
      <div className="flex flex-col gap-1.5 text-sm">
        <span className="font-semibold text-[13px] text-[#344054]">{label} <span className="font-normal muted">(optional)</span></span>
        <label className="btn btn-sm self-start cursor-pointer">
          {busy ? 'Preparing…' : preview && !removed ? 'Change' : 'Choose picture'}
          <input ref={ref} type="file" name={name} accept="image/jpeg,image/png,image/webp,image/*" className="sr-only" onChange={pick} aria-label={label} />
        </label>
        {current && (
          <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" name={removeName} checked={removed} onChange={(e) => { setRemoved(e.target.checked); if (e.target.checked && ref.current) { ref.current.value = ''; keep.current = null; } }} className="w-4 h-4 accent-brand" />Remove</label>
        )}
        {err ? <span className="text-xs text-[#B42318]">{err}</span> : <span className="text-xs muted">{hint}</span>}
      </div>
    </div>
  );
}
