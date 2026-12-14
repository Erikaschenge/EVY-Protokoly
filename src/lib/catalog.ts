import type { VehicleCatalog } from '../types';

/** Predvolený číselník (ak ho PM/admin ešte neuložil): jednotky 660 a 661 (661 bez VV6). */
export const DEFAULT_CATALOG: VehicleCatalog = {
  vehicleTypes: [
    { code: 'HV5', name: 'Hnací vozeň', codePrefix: '660.8' },
    { code: 'VV5', name: 'Vložený vozeň', codePrefix: '660.1' },
    { code: 'VV6', name: 'Vložený vozeň', codePrefix: '660.2' },
    { code: 'HV6', name: 'Hnací vozeň', codePrefix: '660.0' },
  ],
  unitTypes: [
    { series: '660', name: 'Elektrická jednotka 660', vehicles: ['HV5', 'VV5', 'VV6', 'HV6'] },
    { series: '661', name: 'Elektrická jednotka 661', vehicles: ['HV5', 'VV5', 'HV6'] },
  ],
};

/**
 * Aktuálny číselník pre celú aplikáciu (rozpoznanie vozidla z kódu protokolu, záložky, výbery).
 * Načíta sa po prihlásení; kým sa nenačíta, platí predvolený.
 */
let current: VehicleCatalog = DEFAULT_CATALOG;
const listeners = new Set<() => void>();

export const getCatalog = () => current;
export function setCatalog(c: VehicleCatalog) {
  current = c;
  listeners.forEach((l) => l());
}
export function onCatalogChange(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export const vehicleCodes = (c: VehicleCatalog = current) => c.vehicleTypes.map((v) => v.code);
export const vehicleTypeOf = (code: string, c: VehicleCatalog = current) => c.vehicleTypes.find((v) => v.code === code);
export const unitTypeOf = (series: string, c: VehicleCatalog = current) => c.unitTypes.find((u) => u.series === series);

/** Kontrola číselníka pred uložením; vráti zoznam problémov. */
export function validateCatalog(c: VehicleCatalog): string[] {
  const problems: string[] = [];
  const codes = c.vehicleTypes.map((v) => v.code.trim());
  if (codes.some((x) => !x)) problems.push('Každý typ vozidla musí mať označenie.');
  const dupCodes = codes.filter((x, i) => x && codes.indexOf(x) !== i);
  if (dupCodes.length) problems.push(`Označenie vozidla sa opakuje: ${[...new Set(dupCodes)].join(', ')}.`);
  const prefixes = c.vehicleTypes.map((v) => (v.codePrefix || '').trim()).filter(Boolean);
  const dupPrefixes = prefixes.filter((x, i) => prefixes.indexOf(x) !== i);
  if (dupPrefixes.length) problems.push(`Predpona kódu sa opakuje: ${[...new Set(dupPrefixes)].join(', ')}.`);
  const series = c.unitTypes.map((u) => u.series.trim());
  if (series.some((x) => !x)) problems.push('Každá jednotka musí mať rad (napr. 660).');
  const dupSeries = series.filter((x, i) => x && series.indexOf(x) !== i);
  if (dupSeries.length) problems.push(`Rad jednotky sa opakuje: ${[...new Set(dupSeries)].join(', ')}.`);
  for (const u of c.unitTypes) {
    if (!u.vehicles.length) problems.push(`Jednotka ${u.series || '?'} nemá žiadne vozidlo.`);
    const unknown = u.vehicles.filter((v) => !codes.includes(v));
    if (unknown.length) problems.push(`Jednotka ${u.series}: neznáme vozidlo ${unknown.join(', ')}.`);
    const dup = u.vehicles.filter((v, i) => u.vehicles.indexOf(v) !== i);
    if (dup.length) problems.push(`Jednotka ${u.series}: vozidlo ${[...new Set(dup)].join(', ')} je v zložení dvakrát.`);
  }
  return problems;
}

