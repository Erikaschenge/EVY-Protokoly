import type { Template, VehicleCatalog, VehicleIdentity } from '../types';
import { getCatalog } from './catalog';

export type CodeInfo = { unit: string; vehicle?: string };

/**
 * Rozpozná jednotku a vozidlo z kódu protokolu podľa číselníka (predpona kódu pri type vozidla),
 * napr. „660.0-300.E.01“ → { unit: '660', vehicle: 'HV6' }. Vozidlo bez predpony sa z kódu nerozpozná.
 */
export function parseProtocolCode(code: string | undefined, catalog: VehicleCatalog = getCatalog()): CodeInfo | undefined {
  const c = (code || '').trim();
  if (!c) return undefined;
  // Najdlhšia zhodná predpona (napr. 671.10 pred 671.1).
  const hit = catalog.vehicleTypes
    .filter((v) => v.codePrefix?.trim())
    .sort((a, b) => b.codePrefix!.trim().length - a.codePrefix!.trim().length)
    .find((v) => {
      const p = v.codePrefix!.trim();
      return c === p || c.startsWith(`${p}-`) || c.startsWith(`${p} `);
    });
  if (!hit) return undefined;
  return { unit: hit.codePrefix!.trim().split('.')[0], vehicle: hit.code };
}

/** Jednotka šablóny – z kódu protokolu; undefined = neurčená. */
export const templateUnit = (t: Pick<Template, 'code'>) => parseProtocolCode(t.code)?.unit;

/**
 * Hodí sa šablóna pre súpravu? Protokol, ktorého vozidlo sa dá určiť z kódu, sa ponúka súprave s takým vozidlom
 * (napr. HV5 je v 660 aj 661, preto protokoly 660.8 platia pre obe). Neurčený kód platí pre všetky.
 */
export function fitsUnit(t: Pick<Template, 'code'>, set: { vehicles: Pick<VehicleIdentity, 'roleCode'>[] }): boolean {
  const vehicle = parseProtocolCode(t.code)?.vehicle;
  return !vehicle || set.vehicles.some((v) => v.roleCode === vehicle);
}
