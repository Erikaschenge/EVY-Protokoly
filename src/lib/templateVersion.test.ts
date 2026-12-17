import { describe, expect, it } from 'vitest';
import type { Template } from '../types';
import { contentChanged, needsNewVersion, nextVersion } from './templateVersion';

const base: Template = {
  id: 't1',
  code: '660.8-600.E.01',
  name: 'Dvere',
  description: '',
  version: '1.0',
  status: 'active',
  vehicleSeries: 'HV5',
  header: { subjectType: 'single_vehicle', measuringMode: 'hidden', vehicleSlots: [], templateEffectiveDate: '2026-01-01' },
  tables: [],
  fields: [{ id: 'f1', section: 'A', label: 'Bod', type: 'ok_nok', required: true }],
  sectionImages: {},
  updatedAt: '2026-12-01T10:00:00Z',
};

describe('verzie šablón', () => {
  it('ďalšia verzia je celé číslo', () => {
    expect(nextVersion('1.0')).toBe('2');
    expect(nextVersion('3')).toBe('4');
    expect(nextVersion('')).toBe('2');
    expect(nextVersion(undefined)).toBe('2');
  });
  it('zmenu obsahu rozlíši od zmeny verzie, dátumu, stavu a poradia kľúčov', () => {
    const same = { ...base, version: '7', updatedAt: 'x', status: 'archived' as const, header: { ...base.header, templateEffectiveDate: '2027-01-01' } };
    expect(contentChanged(base, same)).toBe(false);
    const { fields, ...others } = base;
    const reordered = JSON.parse(JSON.stringify({ fields, ...others, description: undefined }));
    expect(contentChanged(base, reordered)).toBe(false);
    expect(contentChanged(base, { ...base, fields: [{ ...base.fields[0], label: 'Bod 2' }] })).toBe(true);
  });
  it('novú verziu potrebuje len zmena aktívnej šablóny', () => {
    const edited = { ...base, name: 'Dvere a schodíky' };
    expect(needsNewVersion(base, edited)).toBe(true);
    expect(needsNewVersion({ ...base, status: 'draft' }, edited)).toBe(false);
    expect(needsNewVersion(undefined, edited)).toBe(false);
    expect(needsNewVersion(base, { ...base })).toBe(false);
  });
});
