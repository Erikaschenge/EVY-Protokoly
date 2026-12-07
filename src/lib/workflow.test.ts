import { describe, expect, it } from 'vitest';
import { seedTemplates } from '../templates';
import type { AppUser, Finding, ProtocolSummary, Template, Trainset } from '../types';
import { can, inMyGroups } from './permissions';
import { unconfirmedInspections, validateTemplate } from './protocolLogic';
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
