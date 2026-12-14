import { describe, expect, it } from 'vitest';
import { DEFAULT_CATALOG, validateCatalog } from './catalog';
import { fitsUnit, parseProtocolCode } from './protocolCode';

const V = (...codes: string[]) => ({ vehicles: codes.map((roleCode) => ({ roleCode })) });

describe('jednotka a vozidlo z kódu protokolu (podľa číselníka)', () => {
  it('rozpozná vozidlo podľa predpony kódu', () => {
    expect(parseProtocolCode('660.0-300.E.01')).toEqual({ unit: '660', vehicle: 'HV6' });
    expect(parseProtocolCode('660.8-808.P.01')).toEqual({ unit: '660', vehicle: 'HV5' });
    expect(parseProtocolCode('660.1-100.E.01')).toEqual({ unit: '660', vehicle: 'VV5' });
    expect(parseProtocolCode('660.2-100.E.01')).toEqual({ unit: '660', vehicle: 'VV6' });
    expect(parseProtocolCode('660.5-100')).toBeUndefined();
    expect(parseProtocolCode('UK-001')).toBeUndefined();
  });
  it('nový typ vozidla v číselníku sa rozpozná tiež (najdlhšia predpona vyhráva)', () => {
    const c = {
      ...DEFAULT_CATALOG,
      vehicleTypes: [...DEFAULT_CATALOG.vehicleTypes, { code: 'EPV671', name: 'Elektrický pohonný vozeň', codePrefix: '671.1' }, { code: 'X', name: 'X', codePrefix: '671.10' }],
    };
    expect(parseProtocolCode('671.1-200.E.01', c)).toEqual({ unit: '671', vehicle: 'EPV671' });
    expect(parseProtocolCode('671.10-200.E.01', c)).toEqual({ unit: '671', vehicle: 'X' });
  });
  it('protokol sa ponúka súprave, ktorá má jeho vozidlo (660.8 = HV5 aj v 661)', () => {
    expect(fitsUnit({ code: '660.8-300.E.01' }, V('HV5', 'VV5', 'HV6'))).toBe(true);
    expect(fitsUnit({ code: '660.2-300.E.01' }, V('HV5', 'VV5', 'HV6'))).toBe(false);
    expect(fitsUnit({ code: 'UK-001' }, V('HV5'))).toBe(true);
  });
  it('kontrola číselníka', () => {
    expect(validateCatalog(DEFAULT_CATALOG)).toEqual([]);
    const bad = { vehicleTypes: [{ code: 'HV5', name: '' }, { code: 'HV5', name: '' }], unitTypes: [{ series: '660', vehicles: ['HV5', 'XX'] }] };
    expect(validateCatalog(bad).join(' ')).toContain('opakuje: HV5');
    expect(validateCatalog(bad).join(' ')).toContain('neznáme vozidlo XX');
  });
});
