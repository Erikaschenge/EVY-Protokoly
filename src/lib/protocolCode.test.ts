import { describe, expect, it } from 'vitest';
import { fitsUnit, parseProtocolCode } from './protocolCode';

describe('jednotka a vozidlo z kódu protokolu', () => {
  it('rozpozná 660/661 a vozidlo podľa číslice', () => {
    expect(parseProtocolCode('660.0-300.E.01')).toEqual({ unit: '660', vehicle: 'HV6' });
    expect(parseProtocolCode('660.8-808.P.01')).toEqual({ unit: '660', vehicle: 'HV5' });
    expect(parseProtocolCode('661.1-100.E.01')).toEqual({ unit: '661', vehicle: 'VV5' });
    expect(parseProtocolCode('661.2-100.E.01')).toEqual({ unit: '661', vehicle: 'VV6' });
    expect(parseProtocolCode('660.5-100')).toEqual({ unit: '660', vehicle: undefined });
    expect(parseProtocolCode('UK-001')).toBeUndefined();
  });
  it('660 a 661 majú rovnaké vozidlá – protokoly 660.x platia aj pre 661', () => {
    expect(fitsUnit({ code: '660.0-300.E.01' }, '661')).toBe(true);
    expect(fitsUnit({ code: '661.0-300.E.01' }, '660')).toBe(true);
    expect(fitsUnit({ code: '671.0-300.E.01' }, '660')).toBe(true);
    expect(fitsUnit({ code: '660.0-300.E.01' }, '660')).toBe(true);
    expect(fitsUnit({ code: 'UK-001' }, '660')).toBe(true);
    expect(fitsUnit({ code: '661.0-300.E.01' }, '')).toBe(true);
  });
});
