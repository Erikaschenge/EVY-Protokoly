import { describe, expect, it } from 'vitest';
import { seedTemplates } from '../templates';
import type { Finding, ProtocolInstance, Trainset } from '../types';
import { can, ROLE_PERMISSIONS } from './permissions';
import { daysOpen, findingRows, findingSummaryRows, nokRows } from './reports';

const set: Trainset = {
  id: 's1',
  name: '660-008',
  customer: 'ZSSK',
  orderNumber: 'Z-1',
  orderTypes: [],
  orderScopes: [],
  ecmF2: '',
  series: '660',
  status: 'active',
  vehicles: [{ id: 'v1', roleCode: 'HV5', label: 'HV5', vehicleType: '', series: 'HV5', serialNumber: '123', uic: '' }],
  protocolIndex: {},
  createdAt: '',
  updatedAt: '',
};
const finding = (over: Partial<Finding>): Finding => ({
  id: 'f',
  number: 'TK-26-0001',
  labelNumber: '',
  trainsetId: 's1',
  vehicleId: 'v1',
  location: 'Sedadlo 12',
  category: 'Interiér',
  description: 'Roztrhnutý poťah',
  priority: 'high',
  status: 'new',
  beforePhotos: ['a'],
  repairDescription: '',
  afterPhotos: [],
  createdAt: '2026-11-01T08:00:00Z',
  updatedAt: '2026-11-01T08:00:00Z',
  history: [],
  ...over,
});

describe('reporty chýb', () => {
  it('riadok obsahuje súpravu, vozidlo a dátumy', () => {
    const f = finding({ status: 'closed', history: [{ id: 'h', action: 'closed', createdAt: '2026-11-03T08:00:00Z', user: 'TK Novák' }] });
    const [row] = findingRows([f], [set]);
    expect(row['Súprava']).toBe('660-008');
    expect(row['Vozidlo']).toBe('HV5 123');
    expect(row['Dni otvorené']).toBe(2);
    expect(row['Fotky pred']).toBe(1);
    expect(row['Potvrdil TK']).toBe('TK Novák');
  });
  it('otvorená chyba počíta dni po dnešok', () => {
    expect(daysOpen(finding({}), new Date('2026-11-11T08:00:00Z'))).toBe(10);
  });
  it('súhrn počíta otvorené a uzatvorené', () => {
    const rows = findingSummaryRows([finding({}), finding({ id: 'g', status: 'closed' })], [set]);
    expect(rows[0]).toEqual({ Skupina: 'Spolu', Hodnota: 'Všetky chyby', Spolu: 2, Otvorené: 1 });
  });
});

describe('report nezhôd', () => {
  it('vypíše NOK body s hodnotou a predpisom', () => {
    const glue = seedTemplates.find((t) => t.id === 'glue-v1')!;
    const p: ProtocolInstance = {
      id: 'p',
      trainsetId: 's1',
      templateId: glue.id,
      templateSnapshot: glue,
      subjectType: 'single_vehicle',
      vehicleId: 'v1',
      order: 1,
      status: 'in_progress',
      protocolNumber: 'P-1',
      reportNumber: '',
      protocolType: 'Vstupný',
      measuringDevices: [],
      answers: { g3: { fieldId: 'g3', value: 8, result: 'NOK', note: 'Hrubá vrstva', updatedAt: '', updatedBy: 'Jano' } },
      history: [],
      createdAt: '',
      updatedAt: '',
    };
    const exit: ProtocolInstance = {
      ...p,
      id: 'q',
      protocolType: 'Výstupný',
      answers: { g3: { fieldId: 'g3', value: 6.2, result: 'OK', updatedAt: '' } },
    };
    const [row] = nokRows(set, [p, exit]);
    expect(row['Stav riešenia']).toBe('Vyriešené');
    expect(row['Výstupná hodnota']).toBe('6,2 mm');
    expect(nokRows(set, [p])[0]['Stav riešenia']).toBe('Výstupná kontrola nevykonaná');
    expect(row['Kontrolný bod']).toBe('Hrúbka vrstvy lepidla');
    expect(row['Hodnota / zistenie']).toBe('8 mm');
    expect(row['Predpis']).toBe('6 mm (−1 / +1)');
    expect(row['Zadal']).toBe('Jano');
  });
});

describe('oprávnenia', () => {
  it('pracovník vypĺňa a opravuje, ale nepriraďuje', () => {
    const u = { id: 'u', name: 'U', role: 'worker' as const, active: true, createdAt: '', updatedAt: '' };
    expect(can(u, 'protocol.fill')).toBe(true);
    expect(can(u, 'finding.fix')).toBe(true);
    expect(can(u, 'finding.assign')).toBe(false);
    expect(can({ ...u, active: false }, 'protocol.fill')).toBe(false);
  });
  it('administrátor má všetky oprávnenia a hlavný majster všetko čo majster', () => {
    for (const p of ROLE_PERMISSIONS.foreman) expect(ROLE_PERMISSIONS.head_foreman.includes(p)).toBe(true);
    expect(ROLE_PERMISSIONS.admin.includes('users.manage')).toBe(true);
  });
});
