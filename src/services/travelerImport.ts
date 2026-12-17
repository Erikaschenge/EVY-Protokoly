import * as XLSX from 'xlsx';
import type { SheetRow } from '../lib/protocolImportParser';
import { parseTravelerSheets, type TravelerImportResult } from '../lib/travelerImport';

export async function importTravelerWorkbook(file: File): Promise<TravelerImportResult> {
  if (file.size > 5 * 1024 * 1024) throw new Error('Súbor je príliš veľký (max. 5 MB).');
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const sheets: Record<string, SheetRow[]> = {};
  for (const name of workbook.SheetNames) sheets[name] = XLSX.utils.sheet_to_json<SheetRow>(workbook.Sheets[name], { defval: '' });
  return parseTravelerSheets(sheets);
}

/** Je súbor importom sprievodky (a nie protokolu)? */
export async function isTravelerWorkbook(file: File): Promise<boolean> {
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', bookSheets: true });
  return workbook.SheetNames.some((n) => n.trim().toLowerCase() === 'riadky');
}
