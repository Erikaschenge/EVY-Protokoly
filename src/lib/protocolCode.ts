import type { Template } from '../types';

/** Číslica za radom jednotky v kóde protokolu → vozidlo (660.0 = HV6, 660.8 = HV5, 660.1 = VV5, 660.2 = VV6). */
export const VEHICLE_BY_DIGIT: Record<string, string> = { '0': 'HV6', '1': 'VV5', '2': 'VV6', '8': 'HV5' };
/** Rady jednotiek, ktoré aplikácia rozpozná v kóde protokolu. */
export const UNIT_SERIES = ['660', '661'];

export type CodeInfo = { unit: string; vehicle?: string };

/** Rozpozná jednotku a vozidlo z kódu protokolu, napr. „660.0-300.E.01“ → { unit: '660', vehicle: 'HV6' }. */
export function parseProtocolCode(code: string | undefined): CodeInfo | undefined {
  const m = /^\s*(66[01])\.(\d)/.exec(code || '');
  if (!m) return undefined;
  return { unit: m[1], vehicle: VEHICLE_BY_DIGIT[m[2]] };
}

/** Jednotka šablóny (660/661) – z kódu protokolu; undefined = neurčená (platí pre všetky). */
export const templateUnit = (t: Pick<Template, 'code'>) => parseProtocolCode(t.code)?.unit;

/**
 * Rady s konštrukčne totožnými vozidlami: 661 má HV5, VV5 a HV6 rovnaké ako 660 (len bez VV6),
 * preto protokoly 660.x platia aj pre súpravy 661.
 */
const UNIT_FAMILY: Record<string, string> = { '660': '660', '661': '660' };

/** Hodí sa šablóna pre súpravu daného radu? Porovnáva sa rodina radov (660/661 sú jedna rodina). */
export function fitsUnit(t: Pick<Template, 'code'>, setSeries: string | undefined): boolean {
  const unit = templateUnit(t);
  const series = /^(66[01])/.exec((setSeries || '').trim())?.[1];
  return !unit || !series || UNIT_FAMILY[unit] === UNIT_FAMILY[series];
}
