import type { TravelerChapter, TravelerRow, TravelerTemplate } from '../types';
import { now, uid } from './ids';
import { parseProtocolCode } from './protocolCode';

/*
 * Úpravy šablóny sprievodky v editore (bez Firebase – testovateľné).
 * ID riadku je kľúč stavu vo vyplnených sprievodkách: existujúce riadky si ID nechávajú (aj pri zmene čísla),
 * nové riadky dostanú ID z čísla pri uložení – rovnako ako pri importe z Excelu.
 */

const TEMP = 'new_';

export function blankTraveler(): TravelerTemplate {
  return { id: uid(), code: '', name: '', kind: 'vehicle', status: 'draft', chapters: [], updatedAt: now() };
}

export const newChapter = (number = ''): TravelerChapter => ({ id: uid(), number, name: '', rows: [] });
export const newRow = (note = false): TravelerRow =>
  note
    ? { id: TEMP + uid(), number: '', activity: '', record: '', executor: '', control: '', note: true }
    : { id: TEMP + uid(), number: '', activity: '', record: '-', executor: '100%, ', control: '5%, 2300\n5%, 2600' };

/** Ďalšie číslo činnosti v kapitole: 51 → 51.1, po 51.15 → 51.16. */
export function nextRowNumber(c: TravelerChapter): string {
  const nums = c.rows
    .filter((r) => !r.note && r.number.startsWith(`${c.number}.`))
    .map((r) => Number(r.number.slice(c.number.length + 1)))
    .filter((x) => Number.isFinite(x));
  return c.number ? `${c.number}.${nums.length ? Math.max(...nums) + 1 : 1}` : '';
}

export function move<T>(list: T[], index: number, dir: -1 | 1): T[] {
  const j = index + dir;
  if (j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[index], out[j]] = [out[j], out[index]];
  return out;
}

/** Nové riadky dostanú trvalé ID z čísla (r51_16), podriadky a poznámky podľa predchádzajúceho riadku. */
export function finalizeIds(t: TravelerTemplate): TravelerTemplate {
  const used = new Set(t.chapters.flatMap((c) => c.rows.filter((r) => !r.id.startsWith(TEMP)).map((r) => r.id)));
  const unique = (base: string) => {
    let id = base;
    for (let i = 2; used.has(id); i++) id = `${base}_${i}`;
    used.add(id);
    return id;
  };
  let last = 'r0';
  return {
    ...t,
    chapters: t.chapters.map((c) => ({
      ...c,
      rows: c.rows.map((r) => {
        let id = r.id;
        if (id.startsWith(TEMP)) {
          if (r.note) id = unique(`${last}_n`);
          else if (r.number.trim()) id = unique(`r${r.number.trim().replace(/[^0-9A-Za-z]+/g, '_')}`);
          else id = unique(`${last}_s`);
        }
        if (!r.note && r.number.trim()) last = id;
        return { ...r, id, number: r.note ? '' : r.number.trim() };
      }),
    })),
  };
}

export type TravelerCheck = { errors: string[]; warnings: string[] };

export function validateTraveler(t: TravelerTemplate, others: Pick<TravelerTemplate, 'id' | 'code'>[]): TravelerCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const code = t.code.trim();
  if (!code) errors.push('Chýba kód sprievodky.');
  else if (others.some((o) => o.id !== t.id && o.code.trim() === code)) errors.push(`Sprievodka s kódom ${code} už existuje.`);
  if (!t.name.trim()) errors.push('Chýba názov sprievodky.');
  if (!t.chapters.length) errors.push('Sprievodka nemá žiadnu kapitolu.');
  t.chapters.forEach((c, i) => {
    const label = `Kapitola ${c.number || i + 1}`;
    if (!c.name.trim()) errors.push(`${label}: chýba názov.`);
    c.rows.forEach((r, j) => {
      if (!r.activity.trim()) errors.push(`${label}, ${r.note ? 'poznámka' : `riadok ${r.number || j + 1}`}: chýba text.`);
    });
  });
  const numbers = t.chapters.flatMap((c) => c.rows.filter((r) => !r.note && r.number.trim()).map((r) => r.number.trim()));
  const dup = [...new Set(numbers.filter((n, i) => numbers.indexOf(n) !== i))];
  if (dup.length) warnings.push(`Rovnaké číslo činnosti viackrát: ${dup.join(', ')}.`);
  if (code && t.kind === 'vehicle' && !parseProtocolCode(code)?.vehicle)
    warnings.push(`Z kódu ${code} sa nedá určiť typ vozidla (predpona v časti Vozidlá a jednotky) – sprievodka sa nezobrazí pri žiadnom vozidle.`);
  if (code && t.kind === 'unit' && !/^\d+\./.test(code)) warnings.push(`Kód ${code} nezačína radom jednotky (napr. 660.J-…) – sprievodka sa nezobrazí pri žiadnej súprave.`);
  return { errors, warnings };
}

/** Kópia sprievodky ako návrh (napr. pre iné vozidlo) – riadky si nechajú ID, nová šablóna je samostatná. */
export function duplicateTraveler(t: TravelerTemplate): TravelerTemplate {
  return {
    ...t,
    id: uid(),
    code: `${t.code}-KOPIA`,
    name: `${t.name} – kópia`,
    status: 'draft',
    chapters: t.chapters.map((c) => ({ ...c, id: uid(), rows: c.rows.map((r) => ({ ...r })) })),
    updatedAt: now(),
    updatedBy: undefined,
  };
}
