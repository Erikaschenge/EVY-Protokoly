import { describe, expect, it } from 'vitest';
import type { Template } from '../types';
import { autoProtocols } from './autoPackage';

const tpl = (id: string, code: string, vehicleSeries: string, categories?: string[], status: Template['status'] = 'active'): Template =>
  ({ id, code, name: id, vehicleSeries, version: '1', status, description: '', categories, fields: [], updatedAt: '',
     header: { subjectType: 'single_vehicle', measuringMode: 'hidden', vehicleSlots: [], templateEffectiveDate: '' } }) as Template;
const V = (id: string, roleCode: string) => ({ id, roleCode, label: roleCode, vehicleType: '', series: '660', serialNumber: '', uic: '' });
const IN = { name: 'Vstupné vizuálne kontroly' };
const OUT = { name: 'Výstupné vizuálne kontroly jednotky', nokNotAllowed: true };

describe('automatický balík podľa kódu a kategórie', () => {
  const ts = [
    tpl('a', '660.8-300.E.01', 'HV5', [IN.name, OUT.name]),
    tpl('b', '660.1-300.E.01', 'VV5', [IN.name, OUT.name]),
    tpl('c', '660.2-100.E.01', 'VV6', [OUT.name]),
    tpl('d', '661.8-300.E.01', 'HV5', [IN.name]),
    tpl('e', '660.8-808.P.01', 'HV5'),
    tpl('f', '660.8-111.E.01', 'HV5', [IN.name], 'draft'),
  ];
  const set = { series: '660', vehicles: [V('v1', 'HV5'), V('v2', 'VV5'), V('v3', 'VV6')], protocolIndex: {} };
  it('vyberie aktívne protokoly kategórie pre jednotku a vozidlá súpravy', () => {
    // 661 a 660 majú rovnaké vozidlá – protokol 661.8 platí aj pre súpravu 660
    expect(autoProtocols(ts, set, [IN]).map((x) => `${x.template.id}@${x.vehicleId}`)).toEqual(['a@v1', 'd@v1', 'b@v2']);
    expect(autoProtocols(ts, set, [OUT]).map((x) => `${x.template.id}@${x.vehicleId}`).sort()).toEqual(['a@v1', 'b@v2', 'c@v3']);
  });
  it('už pridelené preskočí', () => {
    const withA = { ...set, protocolIndex: { p: { id: 'p', templateId: 'a', vehicleId: 'v1', protocolType: IN.name } as never } };
    expect(autoProtocols(ts, withA, [IN]).map((x) => x.template.id)).toEqual(['d', 'b']);
  });
});
