import { describe, expect, it } from 'vitest';
import type { AppUser, ProtocolSummary, TravelerRow, WorkGroup } from '../types';
import { DEFAULT_CATALOG } from './catalog';
import { canDeleteProtocol } from './protocolLogic';
import {
  canCheckSlot,
  canDecide,
  canEditValue,
  canSignSlot,
  canSignToken,
  matchProtocols,
  parseSlots,
  phaseFromName,
  rowInfo,
  rowStatus,
  rowValue,
  unitTravelers,
  vehicleTravelers,
} from './traveler';
import { finalizeIds, move, newChapter, newRow, nextRowNumber, validateTraveler } from './travelerEdit';
import { parseTravelerSheets } from './travelerImport';

const user = (role: AppUser['role'], groupIds?: string[], id: string = role): AppUser => ({ id, name: id, role, active: true, groupIds, createdAt: '', updatedAt: '' });
const groups: WorkGroup[] = ['2312', '2323 Elektro'].map((n, i) => ({ id: `g${i}`, name: n, active: true, createdAt: '', updatedAt: '' }));
const row = (p: Partial<TravelerRow>): TravelerRow => ({ id: 'r1', number: '51.1', activity: 'Činnosť', record: '-', executor: '100%, 2312', control: '5%, 2300 / 5%, 2600', ...p });
const proto = (p: Partial<ProtocolSummary>): ProtocolSummary => ({
  id: 'p1',
  templateId: 't',
  templateCode: '660.8-808.P.01',
  templateName: 'Stierače',
  order: 1,
  status: 'not_started',
  nok: 0,
  protocolNumber: '',
  updatedAt: '',
  ...p,
});

describe('sprievodka – stĺpce Vykonal / Kontroloval', () => {
  it('rozloží časti, PP a podmienky „pri D3“', () => {
    expect(parseSlots('PP-100%, 2312, 2314')).toEqual([{ key: '0', text: 'PP-100%, 2312, 2314', pct: 100, asNeeded: true, qualifier: undefined, who: ['2312', '2314'] }]);
    const two = parseSlots('100%, 2312\n100%, 2318');
    expect(two.map((s) => s.who[0])).toEqual(['2312', '2318']);
    expect(parseSlots('5%, 2300 / 5%, 2600').map((s) => s.pct)).toEqual([5, 5]);
    expect(parseSlots('100% pri D3, 2323 / 100% pri D4, KOO').map((s) => [s.qualifier, s.who[0]])).toEqual([
      ['pri D3', '2323'],
      ['pri D4', 'KOO'],
    ]);
    expect(parseSlots('100% 2312')[0].who).toEqual(['2312']);
    expect(parseSlots('_')).toEqual([]);
  });
  it('kto podpisuje: majster skupiny, 2300 = majster, PMR, 2600, KOO = hl. majster; pracovník nie', () => {
    expect(canSignToken(user('worker', ['g0']), '2312', groups)).toBe(false);
    expect(canSignToken(user('foreman', ['g0']), '2312', groups)).toBe(true);
    expect(canSignToken(user('foreman', ['g1']), '2312', groups)).toBe(false);
    expect(canSignToken(user('foreman', ['g1']), '2323', groups)).toBe(true);
    expect(canSignToken(user('tpv'), '2300', groups)).toBe(false);
    expect(canSignToken(user('foreman', ['g1']), '2300', groups)).toBe(true);
    expect(canSignToken(user('project_manager'), 'PMR', groups)).toBe(true);
    expect(canSignToken(user('foreman'), 'PMR', groups)).toBe(false);
    expect(canSignToken(user('inspector'), '2600', groups)).toBe(true);
    expect(canSignToken(user('foreman'), 'KOO', groups)).toBe(false);
    expect(canSignToken(user('head_foreman'), 'KOO', groups)).toBe(true);
    // skupina, ktorá v aplikácii nie je → ktorýkoľvek majster
    expect(canSignToken(user('foreman', ['g0']), '2318', groups)).toBe(true);
    expect(canSignToken(user('worker', ['g0']), '2318', groups)).toBe(false);
  });
  it('oprávnenia nastavené adminom pri používateľovi', () => {
    const hm = { ...user('head_foreman'), travelerRights: ['2300', 'GROUPS'] };
    expect(canSignToken(hm, 'KOO', groups)).toBe(false);
    expect(canSignToken(hm, '1600', groups)).toBe(false);
    expect(canSignToken({ ...hm, travelerRights: ['OTHER'] }, '1600', groups)).toBe(true);
    expect(canSignToken({ ...hm, travelerRights: ['1600'] }, '1600', groups)).toBe(true);
    expect(canSignToken({ ...hm, travelerRights: ['1600'] }, 'EAE', groups)).toBe(false);
    const pm = { ...user('project_manager'), travelerRights: ['PMR', 'KOO'] };
    expect(canSignToken(pm, 'KOO', groups)).toBe(true);
    expect(canSignToken(pm, 'ZSSK', groups)).toBe(false);
    // TPV len náhľad, kým mu admin niečo nepovolí; pracovníkovi nepomôže ani nastavenie
    expect(canSignToken({ ...user('tpv'), travelerRights: ['2600'] }, '2600', groups)).toBe(true);
    expect(canSignToken({ ...user('worker', ['g0']), travelerRights: ['2300'] }, '2300', groups)).toBe(false);
    // záznam mimo aplikácie: hl. majster predvolene áno, bez EXT nie
    const ext = rowInfo(row({ record: 'p4_2_19_OIK-v1', executor: '100%, PMR' }), new Set());
    expect(canSignSlot(user('head_foreman'), ext, ext.slots[0], groups)).toBe(true);
    expect(canSignSlot(hm, ext, ext.slots[0], groups)).toBe(false);
  });
});

describe('sprievodka – riadky', () => {
  const known = new Set(['660.8-808.P.01', '660.J-803.P.01']);
  it('protokol v aplikácii vs. záznam mimo aplikácie', () => {
    const p = rowInfo(row({ record: '660.8-808.P.01' }), known);
    expect(p.protocolCodes).toEqual(['660.8-808.P.01']);
    expect(p.manual).toBe(false);
    const ext = rowInfo(row({ record: 'p4_2_19_OIK-v1', executor: '100%, PMR', control: '_' }), known);
    expect(ext.manual).toBe(true);
    expect(ext.externalRecord).toBe('p4_2_19_OIK-v1');
    const mixed = rowInfo(row({ record: '660.J-803.P.01\n660.J-803.Z.01' }), known);
    expect(mixed.protocolCodes).toEqual(['660.J-803.P.01']);
    expect(mixed.externalRecord).toBe('660.J-803.Z.01');
    expect(rowInfo(row({ record: 'Predný č.' }), known).valueLabel).toBe('Predný č.');
    // vpisovací riadok nastavený v šablóne / vypnutý
    const inp = rowInfo(row({ record: 'Číslo podvozku', input: true }), known);
    expect([inp.valueLabel, inp.externalRecord, inp.manual]).toEqual(['Číslo podvozku', undefined, true]);
    expect(rowInfo(row({ record: 'Predný č.', input: false }), known).valueLabel).toBeUndefined();
    expect(rowInfo(row({ record: '-', input: true }), known).valueLabel).toBe('Údaj');
    expect(rowValue({ value: { text: 'LO564933', by: { name: 'x', at: '' } } })).toBe('LO564933');
    expect(rowValue({ done: { '0': { name: 'x', at: '', note: 'LO1' } } })).toBe('LO1');
    const pred = rowInfo(row({ record: 'Predný č.', executor: '100%, 2312' }), known);
    expect(canEditValue(user('foreman', ['g0']), pred, undefined, groups)).toBe(true);
    expect(canEditValue(user('foreman', ['g1']), pred, undefined, groups)).toBe(false);
    expect(canEditValue(user('worker', ['g0']), pred, undefined, groups)).toBe(false);
    expect(canEditValue(user('foreman', ['g0']), pred, { checked: { '0': { name: 'k', at: '' } } }, groups)).toBe(false);
    expect(canEditValue(user('head_foreman'), pred, { decision: 'skip' }, groups)).toBe(false);
  });
  it('PP, podmienka, zádržný bod a povinná 100 % kontrola', () => {
    expect(rowInfo(row({ executor: 'PP-100%, 2312' }), known).decision).toBe(true);
    expect(rowInfo(row({ activity: 'Skúšky spojených vozidiel\n[#]' }), known).condition).toBe('[#]');
    const hold = rowInfo(row({ number: '75.99', activity: 'Zádržný bod - Kontrola', executor: '100%, 2600', control: '100%, PMR / 5%, 2600' }), known);
    expect(hold.holdPoint).toBe(true);
    expect(hold.checks.map((c) => c.who)).toEqual([['PMR']]);
    expect(rowInfo(row({ number: '72.99', activity: 'Poškodené diely do mimoriadnej opravy' }), known).holdPoint).toBe(false);
  });
  it('stav riadku: podpis, kontrola, nevykonáva sa, protokol', () => {
    const i = rowInfo(row({ executor: '100%, 2312 / 100%, 2318', control: '100%, PMR' }), known);
    const sig = { name: 'x', at: '2026-12-17' };
    expect(rowStatus(i, undefined, () => [])).toBe('open');
    expect(rowStatus(i, { done: { '0': sig } }, () => [])).toBe('open');
    expect(rowStatus(i, { done: { '0': sig, '1': sig } }, () => [])).toBe('check');
    expect(rowStatus(i, { done: { '0': sig, '1': sig }, checked: { '0': sig } }, () => [])).toBe('done');
    const pp = rowInfo(row({ executor: 'PP-100%, 2312' }), known);
    expect(rowStatus(pp, undefined, () => [])).toBe('undecided');
    expect(rowStatus(pp, { decision: 'skip' }, () => [])).toBe('skipped');
    const alt = rowInfo(row({ executor: '100% pri D3, 2323 / 100% pri D4, KOO' }), known);
    expect(rowStatus(alt, { done: { '1': sig } }, () => [])).toBe('done');
    const p = rowInfo(row({ record: '660.8-808.P.01' }), known);
    expect(rowStatus(p, undefined, () => [])).toBe('missing');
    expect(rowStatus(p, undefined, () => [proto({ status: 'in_progress' })])).toBe('open');
    expect(rowStatus(p, undefined, () => [proto({ status: 'closed' })])).toBe('done');
  });
  it('štyri oči a rozhodnutie majstra', () => {
    const i = rowInfo(row({ executor: '100%, 2300', control: '100%, 2300' }), known);
    const f1 = user('foreman', ['g0'], 'f1');
    const f2 = user('foreman', ['g1'], 'f2');
    expect(canSignSlot(f1, i, i.slots[0], groups)).toBe(true);
    const state = { done: { '0': { name: 'f1', at: '', userId: 'f1' } } };
    expect(canCheckSlot(f1, i.checks[0], state, groups)).toBe(false);
    expect(canCheckSlot(f2, i.checks[0], state, groups)).toBe(true);
    const pp = rowInfo(row({ executor: 'PP-100%, 2312' }), known);
    expect(canDecide(user('foreman', ['g0']), pp, groups)).toBe(true);
    expect(canDecide(user('foreman', ['g1']), pp, groups)).toBe(false);
    expect(canDecide(user('worker', ['g0']), pp, groups)).toBe(false);
    expect(canDecide(user('head_foreman'), pp, groups)).toBe(true);
    // externý záznam potvrdí aj hlavný majster
    const ext = rowInfo(row({ record: 'FTgZ19', executor: '100%, 2318' }), known);
    expect(canSignSlot(user('head_foreman'), ext, ext.slots[0], groups)).toBe(true);
  });
  it('párovanie protokolu: kód, vozidlo, fáza kapitoly', () => {
    const list = [
      proto({ id: 'a', vehicleId: 'v1', protocolType: 'Vstupné skúšky' }),
      proto({ id: 'b', vehicleId: 'v1', protocolType: 'Výstupné skúšky' }),
      proto({ id: 'c', vehicleId: 'v2', protocolType: 'Vstupné skúšky' }),
      proto({ id: 'd', vehicleId: 'v1', protocolType: 'Vstupné skúšky', repeatedBy: 'a' }),
      proto({ id: 'e', templateCode: '660.8-660.P.01', vehicleId: 'v1' }),
    ];
    expect(matchProtocols('660.8-808.P.01', list, 'v1', 'in').map((p) => p.id)).toEqual(['a']);
    expect(matchProtocols('660.8-808.P.01', list, 'v1', 'out').map((p) => p.id)).toEqual(['b']);
    expect(matchProtocols('660.8-808.P.01', list, 'v1', undefined).map((p) => p.id)).toEqual(['a', 'b']);
    expect(matchProtocols('660.8-808.P.01', list, undefined, 'in').map((p) => p.id)).toEqual(['a', 'c']);
    expect(phaseFromName('VÝSTUPNÉ VIZUÁLNE KONTROLY')).toBe('out');
    expect(phaseFromName('KOMISIA')).toBeUndefined();
  });
});

describe('sprievodka – import', () => {
  const sheets = {
    Sprievodka: [{ 'Kód sprievodky': '660.8-000.S.01', Názov: 'Sprievodka opravy vozidla HV5', Druh: 'Vozidlo', 'Verzia šablóny z dňa': '30.10.2026' }],
    Riadky: [
      { Typ: 'Kapitola', Číslo: '21', 'Pracovná činnosť': 'PRÍCHOD, PREVZATIE VOZIDLA' },
      { Typ: 'Činnosť', Číslo: '21.1', 'Pracovná činnosť': 'Prevzatie vozidla', 'Záznam číslo': 'p4_2_19_OIK-v1', 'Vykonal, samokontrola': '100%, PMR', Kontroloval: '_' },
      { Typ: 'Činnosť', Číslo: '', 'Pracovná činnosť': 'Prevádzková kniha', 'Záznam číslo': 'p5_2_19_OIK-v1', 'Vykonal, samokontrola': '100%, PMR' },
      { Typ: 'Poznámka', 'Pracovná činnosť': 'Ostatné v sprievodke jednotky' },
      { Typ: 'Kapitola', Číslo: '51', 'Pracovná činnosť': 'VSTUPNÉ SKÚŠKY VOZIDIEL' },
      { Číslo: '51.1', 'Pracovná činnosť': 'Meranie', 'Záznam číslo': '660.8-116.M.01', 'Vykonal, samokontrola': 'PP-100%, 2312' },
      { Typ: 'Kapitola', Číslo: '78', 'Pracovná činnosť': 'KOMISIA', 'Fáza kapitoly': 'Výstupné' },
      { Číslo: '78.1', 'Pracovná činnosť': 'Číslo podvozku', 'Záznam číslo': 'Č. podvozku', 'Vykonal, samokontrola': '100%, 2312', 'Vpisuje sa': 'áno' },
    ],
  };
  it('kapitoly, fázy, ID riadkov a priradenie k vozidlu / jednotke', () => {
    const { template, warnings } = parseTravelerSheets(sheets);
    expect(warnings).toEqual([]);
    expect(template.kind).toBe('vehicle');
    expect(template.chapters.map((c) => [c.number, c.phase])).toEqual([
      ['21', undefined],
      ['51', 'in'],
      ['78', 'out'],
    ]);
    expect(template.chapters[0].rows.map((r) => r.id)).toEqual(['r21_1', 'r21_1_s1', 'r21_1_n2']);
    expect(template.chapters[0].rows[2].note).toBe(true);
    expect(template.chapters[2].rows[0].input).toBe(true);
    expect(vehicleTravelers([template], 'HV5', DEFAULT_CATALOG)).toHaveLength(1);
    expect(vehicleTravelers([template], 'VV5', DEFAULT_CATALOG)).toHaveLength(0);
    const unit = parseTravelerSheets({ ...sheets, Sprievodka: [{ 'Kód sprievodky': '660.J-000.S.97', Názov: 'Výstupné skúšky jednotky' }] }).template;
    expect(unit.kind).toBe('unit');
    expect(unitTravelers([unit, template], { series: '660' }).map((t) => t.code)).toEqual(['660.J-000.S.97']);
  });
  it('chyby importu', () => {
    expect(() => parseTravelerSheets({ Polia: [] })).toThrow(/Sprievodka/);
    expect(() => parseTravelerSheets({ ...sheets, Riadky: [{ Číslo: '1.1', 'Pracovná činnosť': 'x', 'Vykonal, samokontrola': '100%, 2312' }] })).toThrow(/pred prvou kapitolou/);
  });
});

describe('mazanie nezačatých protokolov majstrom', () => {
  it('majster len nezačaté svojej skupiny, hl. majster všetko', () => {
    const f = user('foreman', ['g0']);
    expect(canDeleteProtocol(f, { status: 'not_started', groupId: 'g0' })).toBe(true);
    expect(canDeleteProtocol(f, { status: 'in_progress', groupId: 'g0' })).toBe(false);
    expect(canDeleteProtocol(f, { status: 'not_started', groupId: 'g1' })).toBe(false);
    expect(canDeleteProtocol(user('worker', ['g0']), { status: 'not_started', groupId: 'g0' })).toBe(false);
    expect(canDeleteProtocol(user('head_foreman'), { status: 'closed', groupId: 'g1' })).toBe(true);
  });
});

describe('editor sprievodky', () => {
  it('nové riadky dostanú ID z čísla, existujúce si ID nechajú', () => {
    const c = { ...newChapter('51'), name: 'VSTUPNÉ', rows: [{ ...row({ id: 'r51_1', number: '51.1' }) }] };
    expect(nextRowNumber(c)).toBe('51.2');
    const added = { ...newRow(), number: '51.2', activity: 'Nová' };
    const sub = { ...newRow(), number: '', activity: 'Podriadok' };
    const note = { ...newRow(true), activity: 'Pozn.' };
    const renamed = { ...c.rows[0], number: '51.5' };
    const t = finalizeIds({ id: 't', code: '660.8-000.S.01', name: 'S', kind: 'vehicle', status: 'draft', updatedAt: '', chapters: [{ ...c, rows: [renamed, added, sub, note] }] });
    expect(t.chapters[0].rows.map((r) => r.id)).toEqual(['r51_1', 'r51_2', 'r51_2_s', 'r51_2_n']);
    expect(validateTraveler(t, [{ id: 'x', code: '660.8-000.S.01' }]).errors).toEqual(['Sprievodka s kódom 660.8-000.S.01 už existuje.']);
    expect(validateTraveler({ ...t, chapters: [{ ...t.chapters[0], rows: [{ ...added, activity: ' ' }] }] }, []).errors[0]).toMatch(/chýba text/);
    expect(move([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(move([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
  });
});
