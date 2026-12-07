import type { FieldDef, Template } from '../types';

/** Položka kapitoly v editore: samostatný bod alebo tabuľka (po sebe idúce riadky jednej tabuľky). */
export type ChapterItem = { kind: 'field'; field: FieldDef } | { kind: 'table'; tableId: string; rows: FieldDef[] };

/** Kapitoly v poradí: najprv uložené poradie, potom kapitoly, ktoré sa vyskytujú len v bodoch. */
export function chapterList(t: Template): string[] {
  const out: string[] = [];
  for (const s of [...(t.sections || []), ...t.fields.map((f) => f.section)]) if (s && !out.includes(s)) out.push(s);
  return out;
}

/** Body zoradené podľa kapitol (v rámci kapitoly zachová poradie). */
function ordered(t: Template, chapters: string[], fields = t.fields): Template {
  return { ...t, sections: chapters, fields: chapters.flatMap((ch) => fields.filter((f) => f.section === ch)) };
}

export function chapterItems(fields: FieldDef[]): ChapterItem[] {
  const items: ChapterItem[] = [];
  for (const f of fields) {
    const last = items[items.length - 1];
    if (f.type === 'table_row' && f.tableId) {
      if (last?.kind === 'table' && last.tableId === f.tableId) last.rows.push(f);
      else items.push({ kind: 'table', tableId: f.tableId, rows: [f] });
    } else items.push({ kind: 'field', field: f });
  }
  return items;
}

const itemFields = (i: ChapterItem) => (i.kind === 'field' ? [i.field] : i.rows);

/** Nahradí body kapitoly novým poradím položiek. */
function setChapter(t: Template, chapter: string, items: ChapterItem[]): Template {
  const chapters = chapterList(t);
  const rest = t.fields.filter((f) => f.section !== chapter);
  return ordered(t, chapters, [...rest, ...items.flatMap(itemFields)]);
}

export function chapterFields(t: Template, chapter: string): FieldDef[] {
  return t.fields.filter((f) => f.section === chapter);
}

/** Posun položky (bodu alebo celej tabuľky) v kapitole. */
export function moveItem(t: Template, chapter: string, index: number, dir: -1 | 1): Template {
  const items = chapterItems(chapterFields(t, chapter));
  const target = index + dir;
  if (target < 0 || target >= items.length) return t;
  [items[index], items[target]] = [items[target], items[index]];
  return setChapter(t, chapter, items);
}

/** Posun riadku v rámci tabuľky. */
export function moveRow(t: Template, rowId: string, dir: -1 | 1): Template {
  const i = t.fields.findIndex((f) => f.id === rowId);
  const j = i + dir;
  const a = t.fields[i];
  const b = t.fields[j];
  if (!a || !b || b.tableId !== a.tableId || b.section !== a.section) return t;
  const fields = [...t.fields];
  [fields[i], fields[j]] = [fields[j], fields[i]];
  return { ...t, fields };
}

/** Presun bodov (bod alebo celá tabuľka) na koniec inej kapitoly. */
export function moveToChapter(t: Template, ids: string[], chapter: string): Template {
  const chapters = chapterList(t);
  if (!chapters.includes(chapter)) chapters.push(chapter);
  const moved = t.fields.filter((f) => ids.includes(f.id)).map((f) => ({ ...f, section: chapter }));
  return ordered(t, chapters, [...t.fields.filter((f) => !ids.includes(f.id)), ...moved]);
}

/** Vloží body na koniec kapitoly (alebo hneď za bod `afterId`). */
export function insertFields(t: Template, chapter: string, fields: FieldDef[], afterId?: string): Template {
  const chapters = chapterList(t);
  if (!chapters.includes(chapter)) chapters.push(chapter);
  const list = [...t.fields];
  const at = afterId ? list.findIndex((f) => f.id === afterId) : -1;
  if (at >= 0) list.splice(at + 1, 0, ...fields);
  else list.push(...fields);
  return ordered(t, chapters, list);
}

export function addChapter(t: Template, name: string): Template {
  const chapters = chapterList(t);
  return chapters.includes(name) ? t : { ...t, sections: [...chapters, name] };
}

export function renameChapter(t: Template, from: string, to: string): Template {
  if (from === to) return t;
  const chapters = chapterList(t).map((c) => (c === from ? to : c));
  const images = { ...(t.sectionImages || {}) };
  if (images[from]) {
    images[to] = [...(images[to] || []), ...images[from]];
    delete images[from];
  }
  return { ...t, sections: [...new Set(chapters)], sectionImages: images, fields: t.fields.map((f) => (f.section === from ? { ...f, section: to } : f)) };
}

export function moveChapter(t: Template, chapter: string, dir: -1 | 1): Template {
  const chapters = chapterList(t);
  const i = chapters.indexOf(chapter);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= chapters.length) return t;
  [chapters[i], chapters[j]] = [chapters[j], chapters[i]];
  return ordered(t, chapters);
}

/** Odstráni kapitolu s jej bodmi, obrázkami a nepoužitými tabuľkami. */
export function deleteChapter(t: Template, chapter: string): Template {
  const images = { ...(t.sectionImages || {}) };
  delete images[chapter];
  const fields = t.fields.filter((f) => f.section !== chapter);
  return pruneTables({ ...t, sections: chapterList(t).filter((c) => c !== chapter), sectionImages: images, fields });
}

/** Odstráni body podľa ID (napr. bod alebo celú tabuľku). */
export function removeFields(t: Template, ids: string[]): Template {
  return pruneTables({ ...t, fields: t.fields.filter((f) => !ids.includes(f.id)) });
}

/** Odstráni definície tabuliek, ktoré nemajú žiadny riadok. */
export function pruneTables(t: Template): Template {
  return { ...t, tables: (t.tables || []).filter((x) => t.fields.some((f) => f.tableId === x.id)) };
}

/** Šablóna pripravená na uloženie: body v poradí kapitol, zoznam kapitol. */
export function normalizeChapters(t: Template): Template {
  return ordered(t, chapterList(t));
}
