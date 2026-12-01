import * as XLSX from 'xlsx';
import type { ReportRow } from '../lib/reports';

export type ReportSheet = { name: string; rows: ReportRow[] };

/** Vytvorí a stiahne Excel s viacerými hárkami. */
export function downloadWorkbook(fileName: string, sheets: ReportSheet[]) {
  const workbook = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const rows = sheet.rows.length ? sheet.rows : [{ Poznámka: 'Žiadne údaje pre zvolený filter' }];
    const ws = XLSX.utils.json_to_sheet(rows);
    const headers = Object.keys(rows[0]);
    ws['!cols'] = headers.map((h) => ({
      wch: Math.min(60, Math.max(h.length, ...rows.map((r) => (String(r[h] ?? '').startsWith('http') ? 14 : String(r[h] ?? '').length))) + 2),
    }));
    linkify(ws);
    XLSX.utils.book_append_sheet(workbook, ws, sheet.name.slice(0, 31));
  }
  XLSX.writeFile(workbook, fileName);
}

/** Adresy fotografií zmení na klikateľné odkazy „Otvoriť fotku“. */
function linkify(ws: XLSX.WorkSheet) {
  const ref = ws['!ref'];
  if (typeof ref !== 'string') return;
  const range = XLSX.utils.decode_range(ref);
  for (let r = range.s.r + 1; r <= range.e.r; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })] as { v?: unknown; l?: { Target: string } } | undefined;
      if (cell && typeof cell.v === 'string' && /^https?:\/\//.test(cell.v)) {
        cell.l = { Target: cell.v };
        cell.v = 'Otvoriť fotku';
      }
    }
  }
}

export const todayStamp = () => new Date().toISOString().slice(0, 10);
