import { describe, expect, it } from 'vitest';
import { seedTemplates } from '../templates';
import type { Template } from '../types';
import { parseProtocolSheets } from './protocolImportParser';
import { cellText, displayValue, fieldsFor, isAnswered, isRecordTable, missingItems, rollSpotCheck, tableRowResult, validateTemplate } from './protocolLogic';

const base = {
  'Kód protokolu': '660.8-808.P.01',
  'Názov protokolu': 'Stierače',
  'Rad vozidla': 'HV5',
  'Predmet protokolu': 'Jedno vozidlo',
  'Pracovná skupina': '2323',
  'Schválenie TK': 'Celý protokol',
  'Výberová kontrola %': 5,
};
const sheets = {
  Polia: [
    { ...base, Sekcia: 'Vyhrievanie', 'Typ poľa': 'Informačný blok', 'Pomocný text': '- V prípade **prasknutého skla** nepoužívať' },
    { ...base, Sekcia: 'Vyhrievanie', 'Typ poľa': 'Riadok tabuľky', Tabuľka: 'Vyhrievanie HV5', 'Pevné hodnoty': 'S240|1/2', Povinné: 'ÁNO' },
    { ...base, Sekcia: 'Vyhrievanie', 'Typ poľa': 'Riadok tabuľky', Tabuľka: 'Vyhrievanie HV5', 'Pevné hodnoty': 'S240|MAX', Povinné: 'ÁNO' },
  ],
  Tabuľky: [
    { Tabuľka: 'Vyhrievanie HV5', Stĺpec: 'Spínač', 'Druh stĺpca': 'Pevný text' },
    { Tabuľka: 'Vyhrievanie HV5', Stĺpec: 'Poloha', 'Druh stĺpca': 'Pevný text' },
    { Tabuľka: 'Vyhrievanie HV5', Stĺpec: 'Teplota skla', 'Druh stĺpca': 'Číslo', Jednotka: '°C' },
    { Tabuľka: 'Vyhrievanie HV5', Stĺpec: 'Signálka H50', 'Druh stĺpca': 'Stav 0/1', 'Význam stavu 1': 'svieti', 'Význam stavu 0': 'nesvieti' },
    { Tabuľka: 'Vyhrievanie HV5', Stĺpec: 'Vyhovuje', 'Druh stĺpca': 'OK/NOK' },
  ],
};
const groups = [{ id: 'g', name: '2323', active: true, createdAt: '', updatedAt: '' }];

describe('import tabuliek a informačných blokov', () => {
  const { template } = parseProtocolSheets(sheets, groups);
  const fields = fieldsFor(template);
  const [info, row1] = fields;
  const [, , temp, sig, ok] = template.tables![0].columns;

  it('načíta hlavičku: skupina, schválenie, výberová kontrola', () => {
    expect(template.groupId).toBe('g');
    expect(template.header.approval).toBe('protocol');
    expect(template.header.spotCheckPercent).toBe(5);
  });
  it('informačný blok nie je povinný a nechýba', () => {
    expect(info.type).toBe('info');
    expect(missingItems(template, {}).some((m) => m.field.id === info.id)).toBe(false);
  });
  it('riadok tabuľky má pevné hodnoty a názov z nich', () => {
    expect(Object.values(row1.cells!)).toEqual(['S240', '1/2']);
    expect(row1.label).toBe('Vyhrievanie HV5: S240 – 1/2');
  });
  it('vyplnenie, výsledok a zobrazenie riadku', () => {
    const cells = { [temp.id]: 38.5, [sig.id]: 1, [ok.id]: 'OK' };
    expect(tableRowResult(row1.table, cells)).toBe('OK');
    expect(tableRowResult(row1.table, { ...cells, [ok.id]: 'NOK' })).toBe('NOK');
    expect(isAnswered(row1, { fieldId: row1.id, cells: { [temp.id]: 38.5 }, updatedAt: '' })).toBe(false);
    expect(isAnswered(row1, { fieldId: row1.id, cells, updatedAt: '' })).toBe(true);
    expect(displayValue(row1, { fieldId: row1.id, cells, result: 'OK', updatedAt: '' })).toBe('Teplota skla: 38,5; Signálka H50: svieti; Vyhovuje: OK');
  });
  it('neznáma tabuľka je chyba importu', () => {
    expect(() => parseProtocolSheets({ ...sheets, Tabuľky: [] }, groups)).toThrow(/nie je definovaná/);
  });
  it('neznáma skupina je len upozornenie', () => {
    expect(parseProtocolSheets(sheets, []).warnings.join()).toContain('2323');
  });
});

describe('výberová kontrola', () => {
  const t: Template = { ...seedTemplates[0], header: { ...seedTemplates[0].header, spotCheckPercent: 5 } };
  it('vyberie podľa percenta', () => {
    expect(rollSpotCheck(t, () => 0.04)).toBe(true);
    expect(rollSpotCheck(t, () => 0.05)).toBe(false);
    expect(rollSpotCheck(seedTemplates[0], () => 0)).toBe(false);
  });
  it('percento mimo 0 – 100 je chyba šablóny', () => {
    expect(validateTemplate({ ...t, header: { ...t.header, spotCheckPercent: 150 } }).join()).toContain('0 – 100');
  });
});

describe('tabuľky bez OK/NOK', () => {
  type K = 'fixed' | 'number' | 'text' | 'date' | 'ok_nok';
  const cols = (kinds: K[]) => kinds.map((k, i) => ({ id: `c${i}`, label: `S${i}`, kind: k }));
  const tpl = (kinds: K[]): Template => ({
    ...seedTemplates[0],
    tables: [{ id: 'T', title: 'Tab', columns: cols(kinds) }],
    fields: [{ id: 'r', section: 'S', label: '', type: 'table_row', tableId: 'T', required: true, cells: { c0: 'A' } }],
  });
  it('meracia tabuľka (len číslo) sa dá uložiť aj uzatvoriť', () => {
    const t = tpl(['fixed', 'number']);
    expect(validateTemplate(t)).toEqual([]);
    expect(missingItems(t, {})).toHaveLength(1);
    expect(missingItems(t, { r: { fieldId: 'r', cells: { c1: 12 }, updatedAt: '' } })).toHaveLength(0);
  });
  it('informačná tabuľka (len pevné stĺpce) sa uloží a nič nevyžaduje', () => {
    const t = tpl(['fixed', 'fixed']);
    expect(validateTemplate(t)).toEqual([]);
    expect(missingItems(t, {})).toHaveLength(0);
  });
  it('evidenčná tabuľka (text, dátum): bez výsledku, ale všetky údaje povinné', () => {
    const t = tpl(['fixed', 'text', 'date']);
    const table = t.tables![0];
    expect(isRecordTable(table)).toBe(true);
    expect(validateTemplate(t)).toEqual([]);
    const ans = (cells: Record<string, string>) => ({ r: { fieldId: 'r', cells, result: tableRowResult(table, cells), updatedAt: '' } });
    expect(missingItems(t, ans({ c1: 'VČ 123' }))).toHaveLength(1);
    const full = ans({ c1: 'VČ 123', c2: '2026-12-07' });
    expect(missingItems(t, full)).toHaveLength(0);
    expect(full.r.result).toBeUndefined();
    expect(cellText(table.columns[2], '2026-12-07')).toBe('7. 12. 2026');
  });
  it('pri vyhodnocovanej tabuľke ostáva text nepovinnou poznámkou', () => {
    const t = tpl(['fixed', 'ok_nok', 'text']);
    expect(isRecordTable(t.tables![0])).toBe(false);
    expect(missingItems(t, { r: { fieldId: 'r', cells: { c1: 'OK' }, result: 'OK', updatedAt: '' } })).toHaveLength(0);
  });
});
