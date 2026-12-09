import type { Finding, Trainset } from '../types';
import { isFindingDone, PRIORITY_LABEL, PROTOCOL_STATUS_LABEL } from './labels';
import { nokBlocks } from './protocolLogic';

export type ReadinessItem = { kind: 'protocol' | 'finding'; text: string; link: string; /** Vozidlo (názov) – na zoskupenie */ group?: string };
/** Stav protokolov jedného vozidla (alebo celej jednotky). */
export type VehicleProgress = {
  name: string;
  vehicleId?: string;
  total: number;
  notStarted: number;
  inProgress: number;
  review: number;
  closed: number;
  /** uzatvorené s NOK v kategórii, kde NOK nie je prípustný (treba zopakovať) */
  repeat: number;
};

/** Súhrn protokolov podľa vozidla (nahradené opakovanou skúškou sa nepočítajú). */
export function progressByVehicle(set: Trainset): VehicleProgress[] {
  const protocols = Object.values(set.protocolIndex).filter((p) => !p.templateMissing && !p.repeatedBy);
  const make = (name: string, vehicleId: string | undefined, list: typeof protocols): VehicleProgress => ({
    name,
    vehicleId,
    total: list.length,
    notStarted: list.filter((p) => p.status === 'not_started').length,
    inProgress: list.filter((p) => p.status === 'in_progress').length,
    review: list.filter((p) => p.status === 'review').length,
    closed: list.filter((p) => p.status === 'closed').length,
    repeat: list.filter((p) => p.status === 'closed' && nokBlocks(p)).length,
  });
  const rows = set.vehicles.map((v) => make(v.roleCode || v.label, v.id, protocols.filter((p) => p.vehicleId === v.id)));
  const unit = protocols.filter((p) => !p.vehicleId || !set.vehicles.some((v) => v.id === p.vehicleId));
  if (unit.length) rows.push(make('Celá jednotka', undefined, unit));
  return rows;
}
export type Readiness = {
  ready: boolean;
  blockers: ReadinessItem[];
  warnings: ReadinessItem[];
  protocolsTotal: number;
  protocolsClosed: number;
  openFindings: number;
  byVehicle: VehicleProgress[];
};

/**
 * Čo bráni odovzdaniu súpravy: neuzatvorené protokoly a otvorené chyby s kritickou alebo vysokou
 * závažnosťou. Otvorené chyby so strednou a nízkou závažnosťou sa zobrazia ako upozornenie.
 */
export function readiness(set: Trainset, findings: Finding[]): Readiness {
  const vehicleName = (id?: string) => {
    const v = set.vehicles.find((x) => x.id === id);
    return v ? v.roleCode || v.label : 'celá jednotka';
  };
  const protocols = Object.values(set.protocolIndex).sort((a, b) => a.order - b.order);
  const blockers: ReadinessItem[] = [];
  const warnings: ReadinessItem[] = [];
  if (!protocols.length) blockers.push({ kind: 'protocol', text: 'Súprava nemá žiadne protokoly.', link: `/sets/${set.id}` });
  for (const p of protocols) {
    if (p.status === 'closed' && nokBlocks(p))
      blockers.push({
        kind: 'protocol',
        text: `${p.templateName} – ${p.protocolType ? `${p.protocolType} ` : ''}s ${p.nok} NOK, skúšku treba zopakovať`,
        link: `/sets/${set.id}/protocol/${p.id}`,
        group: vehicleName(p.vehicleId),
      });
    if (p.status === 'closed') continue;
    const state = p.returned ? 'vrátený kontrolórom na doplnenie' : PROTOCOL_STATUS_LABEL[p.status].toLowerCase();
    blockers.push({
      kind: 'protocol',
      text: `${p.templateName} – ${state}`,
      link: `/sets/${set.id}/protocol/${p.id}`,
      group: vehicleName(p.vehicleId),
    });
  }
  const open = findings.filter((f) => f.trainsetId === set.id && !isFindingDone(f.status));
  for (const f of open) {
    const item: ReadinessItem = {
      kind: 'finding',
      text: `${f.number} ${f.location} – ${PRIORITY_LABEL[f.priority].toLowerCase()} závažnosť`,
      link: `/findings/${f.id}`,
      group: 'Chyby',
    };
    (f.priority === 'critical' || f.priority === 'high' ? blockers : warnings).push(item);
  }
  return {
    ready: blockers.length === 0,
    blockers,
    warnings,
    protocolsTotal: protocols.length,
    protocolsClosed: protocols.filter((p) => p.status === 'closed').length,
    openFindings: open.length,
    byVehicle: progressByVehicle(set),
  };
}
