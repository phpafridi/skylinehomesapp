'use client';

/** Print, and download every table marked data-export as a CSV that opens in Excel. */
export default function ExportButtons({ filename }: { filename: string }) {
  const toCsv = () => {
    const tables = Array.from(document.querySelectorAll('table[data-export]'));
    const lines: string[] = [];
    for (const t of tables) {
      for (const tr of Array.from(t.querySelectorAll('tr'))) {
        const cells = Array.from(tr.querySelectorAll('th,td')).map((c) => {
          let t = (c as HTMLElement).innerText.replace(/\n/g, ' ');
          if (/^[=+\-@\t\r]/.test(t) && !/^-?[\d,.]+$/.test(t)) t = "'" + t; // stops Excel running a formula hidden in data
          return '"' + t.replace(/"/g, '""') + '"';
        });
        lines.push(cells.join(','));
      }
      lines.push('');
    }
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename + '.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className="flex gap-2 no-print">
      <button type="button" className="btn btn-sm" onClick={() => window.print()}>Print / PDF</button>
      <button type="button" className="btn btn-sm" onClick={toCsv}>Excel</button>
    </div>
  );
}
