import type { TravelerChapter, TravelerPhase, TravelerRow, TravelerTemplate } from '../types';
import { now, uid } from './ids';
import { parseProtocolCode } from './protocolCode';
import { norm, type SheetRow } from './protocolImportParser';
import { phaseFromName } from './traveler';

/*
 * Import sprievodky z Excelu:
 *  hárok „Sprievodka“ – jeden riadok: Kód sprievodky, Názov, Druh (Vozidlo / Jednotka), Verzia šablóny z dňa, Poznámky
 *  hárok „Riadky“ – Typ (Kapitola / Činnosť / Poznámka), Číslo, Pracovná činnosť, Záznam číslo, Vykonal, Kontroloval, Fáza kapitoly,
 *  Vpisuje sa (áno = do Záznamu sa v sprievodke vpíše údaj, napr. „Predný č.“; prázdne = automaticky pri „… č.“)
 */

export type TravelerImportResult = { template: TravelerTemplate; warnings: string[] };

const text = (v: unknown) => (v instanceof Date ? v.toLocaleDateString('sk-SK') : String(v ?? '').trim());

function pick(row: SheetRow, ...names: string[]): string {
  const keys = Object.keys(row);
  for (const n of names) {
    const k = keys.find((x) => norm(x) === norm(n));
    if (k !== undefined) return text(row[k]);
  }
  return '';
}

function findSheet(sheets: Record<string, SheetRow[]>, name: string): SheetRow[] | undefined {
  const k = Object.keys(sheets).find((x) => norm(x) === norm(name));
  return k ? sheets[k] : undefined;
}

/** ID riadku z čísla (bez bodiek – kľúč v dokumente), podriadky a duplicity dostanú príponu. */
function rowIdFactory() {
  const used = new Set<string>();
  let last = 'r0';
  let sub = 0;
  return (number: string, note: boolean) => {
    let base: string;
    if (note) base = `${last}_n${++sub}`;
    else if (number) {
      base = `r${number.replace(/[^0-9A-Za-z]+/g, '_')}`;
      last = base;
      sub = 0;
    } else base = `${last}_s${++sub}`;
    let id = base;
    for (let i = 2; used.has(id); i++) id = `${base}_${i}`;
    used.add(id);
    return id;
  };
}

const PHASES: Record<string, TravelerPhase | ''> = { vstupne: 'in', vstup: 'in', vystupne: 'out', vystup: 'out', '': '', '-': '', ziadna: '', bez: '' };

export function parseTravelerSheets(sheets: Record<string, SheetRow[]>): TravelerImportResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const head = findSheet(sheets, 'Sprievodka')?.[0];
  const body = findSheet(sheets, 'Riadky');
  if (!head || !body) throw new Error('Súbor nie je import sprievodky – chýba hárok „Sprievodka“ alebo „Riadky“.');

  const code = pick(head, 'Kód sprievodky', 'Kód');
  const name = pick(head, 'Názov', 'Názov sprievodky');
  if (!code) errors.push('Chýba „Kód sprievodky“.');
  const kindRaw = norm(pick(head, 'Druh', 'Sprievodka pre'));
  const kind: TravelerTemplate['kind'] = kindRaw.startsWith('jedn') || (!kindRaw && /\.J-/i.test(code)) ? 'unit' : 'vehicle';
  if (kind === 'vehicle' && code && !parseProtocolCode(code)?.vehicle)
    warnings.push(`Z kódu ${code} sa nedá určiť typ vozidla (predpona v časti Vozidlá a jednotky) – sprievodka sa nezobrazí pri žiadnom vozidle.`);
  const notes = pick(head, 'Poznámky', 'Legenda')
    .split(/\n/)
    .map((x) => x.trim())
    .filter(Boolean);

  const chapters: TravelerChapter[] = [];
  const nextId = rowIdFactory();
  body.forEach((r, i) => {
    const line = i + 2;
    const number = pick(r, 'Číslo');
    const activity = pick(r, 'Pracovná činnosť', 'Činnosť');
    if (!number && !activity) return;
    const typRaw = norm(pick(r, 'Typ', 'Typ riadka'));
    const executor = pick(r, 'Vykonal, samokontrola', 'Vykonal');
    const control = pick(r, 'Kontroloval');
    const record = pick(r, 'Záznam číslo', 'Záznam číslo (príloha sprievodky)', 'Záznam');
    const typ = typRaw
      ? typRaw.startsWith('kap')
        ? 'chapter'
        : typRaw.startsWith('pozn')
          ? 'note'
          : 'row'
      : number === '-'
        ? 'note'
        : /^\d+$/.test(number) && !executor && !record
          ? 'chapter'
          : 'row';
    if (typ === 'chapter') {
      const phaseRaw = norm(pick(r, 'Fáza kapitoly', 'Fáza'));
      let phase: TravelerPhase | undefined;
      if (phaseRaw in PHASES) phase = PHASES[phaseRaw] || (phaseRaw ? undefined : phaseFromName(activity));
      else {
        warnings.push(`Riadok ${line}: neznáma fáza „${pick(r, 'Fáza kapitoly', 'Fáza')}“ – použité podľa názvu kapitoly.`);
        phase = phaseFromName(activity);
      }
      chapters.push({ id: uid(), number, name: activity, phase, rows: [] });
      return;
    }
    if (!chapters.length) {
      if (typ === 'note') {
        notes.push(activity);
        return;
      }
      errors.push(`Riadok ${line}: činnosť ${number} je pred prvou kapitolou.`);
      return;
    }
    const note = typ === 'note';
    const row: TravelerRow = { id: nextId(note ? '' : number, note), number: note ? '' : number, activity, record, executor, control };
    if (note) row.note = true;
    const input = norm(pick(r, 'Vpisuje sa', 'Vpisovací údaj'));
    if (!note && input) {
      if (['ano', 'a', 'x', '1', 'true'].includes(input)) row.input = true;
      else if (['nie', 'n', '0', 'false'].includes(input)) row.input = false;
      else warnings.push(`Riadok ${line}: „Vpisuje sa“ má byť áno alebo nie.`);
    }
    chapters[chapters.length - 1].rows.push(row);
  });
  if (!chapters.length) errors.push('Hárok „Riadky“ neobsahuje žiadnu kapitolu.');
  if (errors.length) throw new Error(errors.slice(0, 12).join('\n'));
  const rows = chapters.reduce((n, c) => n + c.rows.filter((x) => !x.note).length, 0);
  if (!rows) throw new Error('Sprievodka neobsahuje žiadnu činnosť.');
  return {
    template: {
      id: uid(),
      code,
      name: name || code,
      kind,
      effectiveDate: pick(head, 'Verzia šablóny z dňa', 'Platí od') || undefined,
      status: 'active',
      notes: notes.length ? notes : undefined,
      chapters,
      updatedAt: now(),
    },
    warnings,
  };
}
