import type { ProtocolCategory, Template, Trainset } from '../types';
import { fitsUnit, parseProtocolCode } from './protocolCode';

export type AutoItem = { template: Template; vehicleId?: string; category: ProtocolCategory };

/** Vozidlo šablóny (HV5, VV5, VV6, HV6…), „UNIT“ pre celú jednotku, „ALL“ pre všetky vozidlá. */
export function templateVehicle(t: Template): string {
  if (t.header.subjectType === 'vehicle_unit' || t.vehicleSeries === 'UNIT') return 'UNIT';
  return t.vehicleSeries || parseProtocolCode(t.code)?.vehicle || 'ALL';
}

/**
 * Automatický balík: všetky aktívne protokoly danej kategórie pre jednotku a vozidlá súpravy (podľa kódu protokolu).
 * Berú sa len šablóny výslovne zaradené do kategórie; už pridelené (vozidlo + šablóna + kategória) sa preskočia.
 */
export function autoProtocols(
  templates: Template[],
  set: Pick<Trainset, 'series' | 'vehicles' | 'protocolIndex'>,
  categories: ProtocolCategory[],
): AutoItem[] {
  const out: AutoItem[] = [];
  const existing = Object.values(set.protocolIndex || {});
  const taken = (t: Template, vehicleId: string | undefined, cat: string) =>
    existing.some((p) => p.templateId === t.id && (p.vehicleId || '') === (vehicleId || '') && (p.protocolType || 'Vstupný') === cat) ||
    out.some((x) => x.template.id === t.id && (x.vehicleId || '') === (vehicleId || '') && x.category.name === cat);
  const active = templates
    .filter((t) => t.status === 'active' && fitsUnit(t, set.series))
    .sort((a, b) => a.code.localeCompare(b.code, 'sk'));
  for (const category of categories) {
    const inCat = active.filter((t) => t.categories?.includes(category.name));
    for (const t of inCat.filter((x) => templateVehicle(x) === 'UNIT')) if (!taken(t, undefined, category.name)) out.push({ template: t, category });
    for (const v of set.vehicles) {
      for (const t of inCat) {
        const tv = templateVehicle(t);
        if (tv === 'UNIT' || (tv !== 'ALL' && tv !== v.roleCode)) continue;
        if (!taken(t, v.id, category.name)) out.push({ template: t, vehicleId: v.id, category });
      }
    }
  }
  return out;
}
