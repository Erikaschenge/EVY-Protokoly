import type { Finding, Trainset } from '../types';
import { isFindingDone, PRIORITY_LABEL, PROTOCOL_STATUS_LABEL } from './labels';
import { nokBlocks } from './protocolLogic';

export type ReadinessItem = { kind: 'protocol' | 'finding'; text: string; link: string };
export type Readiness = {
  ready: boolean;
  blockers: ReadinessItem[];
  warnings: ReadinessItem[];
  protocolsTotal: number;
  protocolsClosed: number;
  openFindings: number;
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
        text: `${p.templateName} (${vehicleName(p.vehicleId)}) – ${p.protocolType || ''} s ${p.nok} NOK, skúšku treba zopakovať`.replace(' –  s', ' – s'),
        link: `/sets/${set.id}/protocol/${p.id}`,
      });
    if (p.status === 'closed') continue;
    const state = p.returned ? 'vrátený kontrolórom na doplnenie' : PROTOCOL_STATUS_LABEL[p.status].toLowerCase();
    blockers.push({
      kind: 'protocol',
      text: `${p.templateName} (${vehicleName(p.vehicleId)}) – ${state}`,
      link: `/sets/${set.id}/protocol/${p.id}`,
    });
  }
  const open = findings.filter((f) => f.trainsetId === set.id && !isFindingDone(f.status));
  for (const f of open) {
    const item: ReadinessItem = {
      kind: 'finding',
      text: `${f.number} ${f.location} – ${PRIORITY_LABEL[f.priority].toLowerCase()} závažnosť`,
      link: `/findings/${f.id}`,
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
  };
}
