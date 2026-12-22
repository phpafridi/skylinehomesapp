'use client';
// Turns the document on screen into an A4 PDF in the browser. Nothing is sent to a server.

const A4 = { w: 210, h: 297, margin: 10 };

/** Places to cut between pages without slicing through a line or table row (in px from the top of the document). */
function cutPoints(root: HTMLElement): number[] {
  const top = root.getBoundingClientRect().top;
  const pts = new Set<number>();
  root.querySelectorAll('tr, p, li, [data-doc] > *, [data-doc] > * > *, .break-inside-avoid').forEach((el) => {
    if ((el as HTMLElement).closest('[data-pdf-skip]')) return;
    const r = el.getBoundingClientRect();
    if (r.height > 0) { pts.add(Math.round(r.top - top)); pts.add(Math.round(r.bottom - top)); }
  });
  return [...pts].sort((a, b) => a - b);
}

const loadImg = (src: string) => new Promise<HTMLImageElement | null>((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });

/** Pre-printed paper layout: A4 edge to edge, the paper picture behind (if chosen for PDFs), no extra margins. */
async function makePaperPdf(root: HTMLElement): Promise<Blob> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas-pro'), import('jspdf')]);
  await document.fonts?.ready;
  const bg = root.dataset.pdfBg || '';
  const mode = root.dataset.paper;
  const skipped = [...root.querySelectorAll<HTMLElement>('[data-pdf-skip]')];
  const prev = skipped.map((e) => e.style.display);
  const keepBg = { img: root.style.backgroundImage, size: root.style.backgroundSize, rep: root.style.backgroundRepeat };
  skipped.forEach((e) => (e.style.display = 'none'));
  Object.assign(root.style, bg ? { backgroundImage: `url(${bg})`, backgroundSize: '210mm 297mm', backgroundRepeat: 'no-repeat' } : { backgroundImage: 'none' });
  try {
    if (bg) await loadImg(bg);
    const cs = getComputedStyle(root);
    const mmPx = root.offsetWidth / 210; // css px per mm
    const pad = { top: parseFloat(cs.paddingTop) / mmPx, bottom: parseFloat(cs.paddingBottom) / mmPx };
    const cuts = cutPoints(root);
    const scale = 2;
    const canvas = await html2canvas(root, { scale, backgroundColor: '#ffffff', useCORS: true, logging: false, windowWidth: 1000, width: root.offsetWidth });
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
    const px = canvas.width / 210; // canvas px per mm
    const slice = (y0: number, y1: number) => {
      const c = document.createElement('canvas');
      c.width = canvas.width; c.height = Math.max(1, Math.round(y1 - y0));
      const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
      x.drawImage(canvas, 0, y0, canvas.width, c.height, 0, 0, canvas.width, c.height);
      return c.toDataURL('image/jpeg', 0.92);
    };
    if (mode === 'slips' || canvas.height <= 297 * px + 2) {
      const h = Math.min(canvas.height, 297 * px);
      pdf.addImage(slice(0, h), 'JPEG', 0, 0, 210, h / px);
      return pdf.output('blob');
    }
    // letterhead, longer than one page: page 1 as it is; next pages repeat the paper with the text in its blank area
    const paper = bg ? await loadImg(bg) : null;
    const best = (from: number, to: number) => { const ok = cuts.map((c) => c * scale).filter((c) => c > from + (to - from) * 0.5 && c <= to); return ok.length ? ok[ok.length - 1] : to; };
    let y = best(0, (297 - pad.bottom) * px);
    if (paper) pdf.addImage(paper, 'JPEG', 0, 0, 210, 297); // keeps the paper's footer, if it has one
    pdf.addImage(slice(0, y), 'JPEG', 0, 0, 210, y / px);
    const room = (297 - pad.top - pad.bottom) * px;
    while (y < canvas.height - 2) {
      const end = canvas.height - y <= room ? canvas.height : best(y, y + room);
      pdf.addPage();
      if (paper) pdf.addImage(paper, 'JPEG', 0, 0, 210, 297);
      pdf.addImage(slice(y, end), 'JPEG', 0, pad.top, 210, (end - y) / px);
      y = end;
    }
    return pdf.output('blob');
  } finally {
    skipped.forEach((e, i) => (e.style.display = prev[i]));
    Object.assign(root.style, { backgroundImage: keepBg.img, backgroundSize: keepBg.size, backgroundRepeat: keepBg.rep });
  }
}

export async function makePdf(root: HTMLElement): Promise<Blob> {
  if (root.dataset.paper) return makePaperPdf(root);
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas-pro'), import('jspdf')]);
  await document.fonts?.ready;
  // hide the other copies (receipts: only the customer's copy is sent)
  const skipped = [...root.querySelectorAll<HTMLElement>('[data-pdf-skip]')];
  const prev = skipped.map((e) => e.style.display);
  skipped.forEach((e) => (e.style.display = 'none'));
  // lay the page out at full desktop width, also on a phone, so the PDF looks the same everywhere
  const keep = { width: root.style.width, maxWidth: root.style.maxWidth, minWidth: root.style.minWidth };
  root.style.width = '800px'; root.style.maxWidth = 'none'; root.style.minWidth = '800px';
  try {
    const cuts = cutPoints(root);
    const scale = 2;
    const canvas = await html2canvas(root, { scale, backgroundColor: '#ffffff', useCORS: true, logging: false, windowWidth: 1000, width: root.offsetWidth });
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
    const usableW = A4.w - A4.margin * 2;
    const usableH = A4.h - A4.margin * 2;
    const pxPerMm = canvas.width / usableW; // canvas px for one mm of page
    const pageH = Math.floor(usableH * pxPerMm); // canvas px that fit on one page
    if (canvas.height > pageH && canvas.height <= pageH * 1.15) {
      // only a little too long for one page: shrink it slightly instead of leaving a line on page 2
      const h = usableH;
      const w = (canvas.width / canvas.height) * h;
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', A4.margin + (usableW - w) / 2, A4.margin, w, h);
      return pdf.output('blob');
    }
    let y = 0;
    let first = true;
    while (y < canvas.height - 2) {
      let end = Math.min(canvas.height, y + pageH);
      if (end < canvas.height) {
        // cut at the last row/line boundary that fits, if there is one in the lower half of the page
        const ok = cuts.map((c) => c * scale).filter((c) => c > y + pageH * 0.5 && c <= end);
        if (ok.length) end = ok[ok.length - 1];
      }
      const slice = document.createElement('canvas');
      slice.width = canvas.width;
      slice.height = end - y;
      const ctx = slice.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, slice.width, slice.height);
      ctx.drawImage(canvas, 0, y, canvas.width, end - y, 0, 0, canvas.width, end - y);
      if (!first) pdf.addPage();
      pdf.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG', A4.margin, A4.margin, usableW, (end - y) / pxPerMm);
      first = false;
      y = end;
    }
    return pdf.output('blob');
  } finally {
    skipped.forEach((e, i) => (e.style.display = prev[i]));
    Object.assign(root.style, keep);
  }
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Pakistani numbers as WhatsApp wants them: 0344-1234567 → 923441234567. Other countries: keep the code. */
export function waNumber(raw: string): string {
  let d = (raw || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('03')) d = '92' + d.slice(1);
  else if (d.length === 10 && d.startsWith('3')) d = '92' + d;
  return d;
}
