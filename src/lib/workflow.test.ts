import { describe, expect, it } from 'vitest';
import { seedTemplates } from '../templates';
import type { AppUser, Finding, ProtocolSummary, Template, Trainset } from '../types';
import { can, inMyGroups } from './permissions';
import { nokBlocks, performersOf, unconfirmedInspections, validateTemplate } from './protocolLogic';
import { readiness } from './readiness';
import { tasksFor } from './tasks';

const user = (role: AppUser['role'], groupIds?: string[], id: string = role): AppUser => ({ id, name: id, role, active: true, groupIds, createdAt: '', updatedAt: '' });
const summary = (over: Partial<ProtocolSummary>): ProtocolSummary => ({
  id: 'p1',
  templateId: 't',
  templateCode: 'T',
  templateName: 'Protokol',
  order: 1,
  status: 'in_progress',
  nok: 0,
  protocolNumber: '',
  updatedAt: '',
  ...over,
});
const set = (index: ProtocolSummary[]): Trainset => ({
  id: 's1',
  name: '660-008',
  customer: 'ZSSK',
  orderNumber: 'Z-1',
  orderTypes: [],
  orderScopes: [],
  ecmF2: '',
  series: '660',
  status: 'active',
  vehicles: [],
  protocolIndex: Object.fromEntries(index.map((p) => [p.id, p])),
  createdAt: '',
  updatedAt: '',
});
const finding = (over: Partial<Finding>): Finding => ({
  id: 'f1',
  number: 'TK-26-0001',
  labelNumber: '',
  trainsetId: 's1',
  location: 'Dvere',
  category: 'Dvere',
  description: '',
  priority: 'medium',
  status: 'new',
  beforePhotos: [],
  repairDescription: '',
  afterPhotos: [],
  createdAt: '',
  updatedAt: '',
  history: [],
  ...over,
});

describe('oprávnenia kontrolóra a majstra', () => {
  it('potvrdenie odstránenia chyby patrí kontrolórovi, nie majstrovi', () => {
    expect(can(user('inspector'), 'finding.verify')).toBe(true);
    expect(can(user('foreman'), 'finding.verify')).toBe(false);
    expect(can(user('foreman'), 'finding.assign')).toBe(true);
    expect(can(user('inspector'), 'protocol.fill')).toBe(false);
    expect(can(user('inspector'), 'protocol.approve')).toBe(true);
    expect(can(user('project_manager'), 'set.manage')).toBe(true);
    expect(can(user('project_manager'), 'set.delete')).toBe(true);
    expect(can(user('tpv'), 'set.manage')).toBe(false);
    expect(can(user('tpv'), 'set.delete')).toBe(false);
    expect(can(user('admin'), 'set.delete')).toBe(true);
  });
  it('majster vidí len svoju skupinu, hlavný majster všetky', () => {
    expect(inMyGroups(user('foreman', ['elektro']), 'elektro')).toBe(true);
    expect(inMyGroups(user('foreman', ['elektro']), 'mechanika')).toBe(false);
    expect(inMyGroups(user('foreman', ['elektro']), undefined)).toBe(true);
    expect(inMyGroups(user('head_foreman', ['elektro']), 'mechanika')).toBe(true);
    expect(inMyGroups(user('worker'), 'mechanika')).toBe(true);
  });
});

describe('kontrolné body TK', () => {
  const t: Template = {
    ...seedTemplates[0],
    header: { ...seedTemplates[0].header, approval: 'points' },
    fields: [
      { id: 'a', section: 'S', label: 'Moment', type: 'ok_nok', inspectionPoint: true },
      { id: 'b', section: 'S', label: 'Vizuál', type: 'ok_nok' },
    ],
  };
  it('nepotvrdené body a potvrdenie', () => {
    expect(unconfirmedInspections({ templateSnapshot: t, inspections: {} }).map((f) => f.id)).toEqual(['a']);
    expect(unconfirmedInspections({ templateSnapshot: t, inspections: { a: { by: 'TK', at: '' } } })).toHaveLength(0);
  });
  it('šablóna s režimom bodov musí mať aspoň jeden kontrolný bod', () => {
    expect(validateTemplate({ ...t, fields: [t.fields[1]] }).some((e) => e.includes('kontrolný bod TK'))).toBe(true);
    expect(validateTemplate(t)).toEqual([]);
  });
});

describe('pripravenosť súpravy', () => {
  it('bráni neuzatvorený protokol a vysoká chyba; stredná je len upozornenie', () => {
    const r = readiness(set([summary({ status: 'review' })]), [finding({ priority: 'high' }), finding({ id: 'f2', priority: 'low' })]);
    expect(r.ready).toBe(false);
    expect(r.blockers).toHaveLength(2);
    expect(r.warnings).toHaveLength(1);
  });
  it('všetko uzatvorené a bez vážnych chýb = pripravená', () => {
    const r = readiness(set([summary({ status: 'closed' })]), [finding({ priority: 'low' }), finding({ id: 'f3', priority: 'critical', status: 'closed' })]);
    expect(r.ready).toBe(true);
  });
});

describe('moje úlohy', () => {
  const sets = [set([summary({ status: 'review', groupId: 'elektro' }), summary({ id: 'p2', returned: true, groupId: 'elektro' })])];
  const findings = [
    finding({ status: 'assigned', assignedTo: 'jano' }),
    finding({ id: 'f2', status: 'new', groupId: 'mechanika' }),
    finding({ id: 'f3', status: 'fixed' }),
  ];
  it('pracovník: pridelené chyby a vrátené protokoly svojej skupiny', () => {
    const kinds = tasksFor(user('worker', ['elektro'], 'jano'), sets, findings).map((t) => t.kind);
    expect(kinds).toEqual(['fix', 'returned']);
  });
  it('majster elektro neprideľuje chyby mechaniky', () => {
    expect(tasksFor(user('foreman', ['elektro'], 'm'), sets, findings).filter((t) => t.kind === 'assign')).toHaveLength(0);
  });
  it('kontrolór: protokoly na schválenie a chyby na potvrdenie', () => {
    const kinds = tasksFor(user('inspector', undefined, 'tk'), sets, findings).map((t) => t.kind).sort();
    expect(kinds).toEqual(['approve', 'verify']);
  });
});

describe('v0.10: kategórie, prideľovanie, viac profesií', () => {
  it('výstupný protokol s NOK bráni odovzdaniu, kým nie je zopakovaný', () => {
    const bad = summary({ id: 'v1', status: 'closed', nok: 2, protocolType: 'Výstupný', nokNotAllowed: true });
    expect(nokBlocks(bad)).toBe(true);
    expect(readiness(set([bad]), []).ready).toBe(false);
    expect(readiness(set([bad]), []).blockers[0].text).toContain('zopakovať');
    const replaced = { ...bad, repeatedBy: 'v2' };
    const again = summary({ id: 'v2', status: 'closed', nok: 0, protocolType: 'Výstupný', nokNotAllowed: true, repeatOf: 'v1' });
    expect(readiness(set([replaced, again]), []).ready).toBe(true);
    // vstupný protokol s NOK odovzdaniu nebráni
    expect(readiness(set([summary({ status: 'closed', nok: 3, protocolType: 'Vstupný' })]), []).ready).toBe(true);
  });
  it('protokol viacerých skupín vidia majstri každej z nich', () => {
    expect(inMyGroups(user('foreman', ['zamocnici']), ['elektro', 'zamocnici'])).toBe(true);
    expect(inMyGroups(user('foreman', ['lakovna']), ['elektro', 'zamocnici'])).toBe(false);
  });
  it('úlohy: pridelený protokol pracovníkovi, nepridelený majstrovi', () => {
    const p = summary({ groupIds: ['elektro'], assignees: [{ id: 'w1', name: 'Novák' }] });
    const q = summary({ id: 'p2', groupIds: ['elektro'] });
    expect(tasksFor(user('worker', ['elektro'], 'w1'), [set([p, q])], []).map((t) => t.kind)).toEqual(['mine']);
    expect(tasksFor(user('foreman', ['elektro'], 'm1'), [set([p, q])], []).map((t) => t.kind)).toEqual(['unassigned']);
    expect(can(user('worker'), 'protocol.assign')).toBe(false);
    expect(can(user('foreman'), 'protocol.assign')).toBe(true);
  });
  it('podpis „vykonal“ obsahuje všetkých, ktorí vypĺňali, s osobným číslom', () => {
    const answers = {
      a: { fieldId: 'a', updatedAt: '2026-12-08T08:00:00Z', updatedBy: 'Elektrikár', updatedByPn: '111', updatedById: 'e' },
      b: { fieldId: 'b', updatedAt: '2026-12-08T09:00:00Z', updatedBy: 'Zámočník', updatedByPn: '222', updatedById: 'z' },
      c: { fieldId: 'c', updatedAt: '2026-12-08T10:00:00Z', updatedBy: 'Elektrikár', updatedByPn: '111', updatedById: 'e' },
    };
    const list = performersOf({ answers }, { name: 'Zámočník', personalNumber: '222' }, '2026-12-08T11:00:00Z');
    expect(list.map((x) => `${x.name} ${x.personalNumber}`)).toEqual(['Elektrikár 111', 'Zámočník 222']);
  });
});
