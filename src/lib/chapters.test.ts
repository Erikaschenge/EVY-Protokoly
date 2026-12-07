import { describe, expect, it } from 'vitest';
import { seedTemplates } from '../templates';
import type { FieldDef, Template } from '../types';
import { addChapter, chapterItems, chapterList, deleteChapter, insertFields, moveChapter, moveItem, moveToChapter, renameChapter } from './chapters';

const f = (id: string, section: string, extra: Partial<FieldDef> = {}): FieldDef => ({ id, section, label: id, type: 'ok_nok', ...extra });
const base: Template = {
  ...seedTemplates[0],
  tables: [{ id: 'T', title: 'Tab', columns: [{ id: 'c', label: 'Vyhovuje', kind: 'ok_nok' }] }],
  sectionImages: { A: [{ id: 'i', name: 'x', dataUrl: 'x' }] },
  fields: [f('a1', 'A'), f('b1', 'B'), f('a2', 'A', { type: 'table_row', tableId: 'T' }), f('a3', 'A', { type: 'table_row', tableId: 'T' }), f('b2', 'B')],
};
const ids = (t: Template) => t.fields.map((x) => x.id);

describe('kapitoly v editore', () => {
  it('poradie kapitol a zoskupenie tabuľky', () => {
    expect(chapterList(base)).toEqual(['A', 'B']);
    const items = chapterItems(base.fields.filter((x) => x.section === 'A'));
    expect(items.map((i) => i.kind)).toEqual(['field', 'table']);
  });
  it('prázdna kapitola zostane v zozname', () => {
    expect(chapterList(addChapter(base, 'C'))).toEqual(['A', 'B', 'C']);
  });
  it('nový bod sa pridá na koniec svojej kapitoly, nie na koniec protokolu', () => {
    const t = insertFields(base, 'A', [f('a4', 'A')]);
    expect(ids(t)).toEqual(['a1', 'a2', 'a3', 'a4', 'b1', 'b2']);
  });
  it('posun tabuľky ako celku', () => {
    expect(ids(moveItem(base, 'A', 1, -1))).toEqual(['a2', 'a3', 'a1', 'b1', 'b2']);
  });
  it('presun bodu do inej kapitoly a posun kapitoly', () => {
    expect(ids(moveToChapter(base, ['a1'], 'B'))).toEqual(['a2', 'a3', 'b1', 'b2', 'a1']);
    expect(ids(moveChapter(base, 'B', -1))).toEqual(['b1', 'b2', 'a1', 'a2', 'a3']);
  });
  it('premenovanie prenesie body aj obrázky', () => {
    const t = renameChapter(base, 'A', 'Kabína');
    expect(chapterList(t)).toEqual(['Kabína', 'B']);
    expect(t.sectionImages?.['Kabína']).toHaveLength(1);
  });
  it('odstránenie kapitoly odstráni aj nepoužitú tabuľku', () => {
    const t = deleteChapter(base, 'A');
    expect(ids(t)).toEqual(['b1', 'b2']);
    expect(t.tables).toHaveLength(0);
  });
});
