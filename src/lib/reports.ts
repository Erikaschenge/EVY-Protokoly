import type { Finding, FindingHistoryEntry, ProtocolInstance, Trainset } from '../types';
import { FINDING_STATUS_LABEL, isFindingDone, PRIORITY_LABEL, PROTOCOL_STATUS_LABEL } from './labels';
import { displayValue, fieldsFor, ruleText } from './protocolLogic';

export type ReportRow = Record<string, string | number>;

const pad = (n: number) => String(n).padStart(2, '0');
/** Dátum a čas v miestnom čase vo formáte vhodnom pre Excel (RRRR-MM-DD HH:MM). */
export function excelDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const lastAt = (history: FindingHistoryEntry[], action: FindingHistoryEntry['action']) =>
  [...history].reverse().find((h) => h.action === action)?.createdAt;

/** Záznam o uzatvorení (vrátane starého stavu „Overené“). */
const closedEntry = (f: Finding) => [...f.history].reverse().find((h) => h.action === 'closed' || h.action === 'verified');

const DAY = 24 * 60 * 60 * 1000;
/** Počet dní od nahlásenia po overenie/uzatvorenie (alebo po dnešok, ak je chyba otvorená). */
export function daysOpen(f: Finding, today = new Date()): number {
  const start = new Date(f.createdAt).getTime();
  const endIso = closedEntry(f)?.createdAt;
  const end = endIso && isFindingDone(f.status) ? new Date(endIso).getTime() : today.getTime();
  return Number.isFinite(start) ? Math.max(0, Math.round(((end - start) / DAY) * 10) / 10) : 0;
}

export function findingRows(findings: Finding[], sets: Trainset[], today = new Date()): ReportRow[] {
  return findings.map((f) => {
    const set = sets.find((s) => s.id === f.trainsetId);
    const vehicle = set?.vehicles.find((v) => v.id === f.vehicleId);
    return {
      'Číslo chyby': f.number,
      Nálepka: f.labelNumber,
      Súprava: set?.name || 'Neznáma súprava',
      Zákazka: set?.orderNumber || '',
      Zákazník: set?.customer || '',
      Vozidlo: vehicle ? `${vehicle.roleCode} ${vehicle.serialNumber}`.trim() : 'Celá jednotka',
      Miesto: f.location,
      Kategória: f.category,
      Závažnosť: PRIORITY_LABEL[f.priority] || f.priority,
      Stav: FINDING_STATUS_LABEL[f.status] || f.status,
      Popis: f.description,
      Nahlásil: f.createdBy || '',
      Nahlásené: excelDate(f.createdAt),
      Pridelené: f.assignedToName || '',
      'Popis opravy': f.repairDescription,
      'Technické posúdenie': f.technicalAssessment || '',
      'Navrhované riešenie': f.proposedSolution || '',
      Odstránené: excelDate(lastAt(f.history, 'fixed')),
      'Potvrdil TK': isFindingDone(f.status) ? closedEntry(f)?.user || '' : '',
      Uzatvorené: excelDate(isFindingDone(f.status) ? closedEntry(f)?.createdAt : undefined),
      'Počet vrátení': f.history.filter((h) => h.action === 'rejected').length,
      'Dni otvorené': daysOpen(f, today),
      'Fotky pred': f.beforePhotos.length,
      'Fotky po': f.afterPhotos.length,
    };
  });
}

function countBy<T>(items: T[], key: (x: T) => string, open: (x: T) => boolean): ReportRow[] {
  const map = new Map<string, { total: number; open: number }>();
  for (const x of items) {
    const k = key(x);
    const cur = map.get(k) || { total: 0, open: 0 };
    cur.total++;
    if (open(x)) cur.open++;
    map.set(k, cur);
  }
  return [...map.entries()].sort((a, b) => b[1].total - a[1].total).map(([k, v]) => ({ Hodnota: k, Spolu: v.total, Otvorené: v.open }));
}

/** Súhrn chybovosti po skupinách: stav, závažnosť, kategória, súprava. */
export function findingSummaryRows(findings: Finding[], sets: Trainset[]): ReportRow[] {
  const open = (f: Finding) => !isFindingDone(f.status);
  const groups: [string, ReportRow[]][] = [
    ['Stav', countBy(findings, (f) => FINDING_STATUS_LABEL[f.status], open)],
    ['Závažnosť', countBy(findings, (f) => PRIORITY_LABEL[f.priority], open)],
    ['Kategória', countBy(findings, (f) => f.category || '–', open)],
    ['Súprava', countBy(findings, (f) => sets.find((s) => s.id === f.trainsetId)?.name || 'Neznáma súprava', open)],
  ];
  const rows: ReportRow[] = [{ Skupina: 'Spolu', Hodnota: 'Všetky chyby', Spolu: findings.length, Otvorené: findings.filter(open).length }];
  for (const [group, list] of groups) for (const r of list) rows.push({ Skupina: group, ...r });
  return rows;
}

export function protocolRows(set: Trainset, protocols: ProtocolInstance[]): ReportRow[] {
  return protocols.map((p) => {
    const vehicle = set.vehicles.find((v) => v.id === p.vehicleId);
    return {
      Súprava: set.name,
      Zákazka: set.orderNumber,
      Zákazník: set.customer,
      Vozidlo: vehicle ? `${vehicle.roleCode} ${vehicle.serialNumber}`.trim() : 'Celá jednotka',
      'Kód šablóny': p.templateSnapshot?.code || '',
      Protokol: p.templateSnapshot?.name || 'Neznáma šablóna',
      'Verzia šablóny': p.templateSnapshot?.version || '',
      'Číslo protokolu': p.protocolNumber,
      'Druh protokolu': p.protocolType,
      Stav: PROTOCOL_STATUS_LABEL[p.status] || p.status,
      'Počet NOK': Object.values(p.answers).filter((a) => a.result === 'NOK').length,
      Uzatvoril: p.closedBy || '',
      Uzatvorené: excelDate(p.closedAt),
      'Posledná zmena': excelDate(p.updatedAt),
    };
  });
}

const MAX_PHOTO_COLUMNS = 3;

/** Vstupná / výstupná kategória podľa názvu (Vstupný, Vstupné vizuálne kontroly… / Výstupný, Výstupné…). */
export const isEntryType = (type?: string) => /^vstup/i.test((type || '').trim());
export const isExitType = (type?: string) => /^(výstup|vystup)/i.test((type || '').trim());

/** Výstupný protokol k vstupnému: rovnaká šablóna (alebo kód) a rovnaké vozidlo. */
export function exitCounterpart(p: ProtocolInstance, all: ProtocolInstance[]): ProtocolInstance | undefined {
  if (!isEntryType(p.protocolType)) return undefined;
  return all
    .filter(
      (q) =>
        q.id !== p.id &&
        isExitType(q.protocolType) &&
        (q.vehicleId || '') === (p.vehicleId || '') &&
        (q.templateId === p.templateId || (!!q.templateSnapshot?.code && q.templateSnapshot.code === p.templateSnapshot?.code)),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
}

function resolution(p: ProtocolInstance, exit: ProtocolInstance | undefined, fieldId: string): string {
  if (!isEntryType(p.protocolType)) return '';
  if (!exit) return 'Výstupná kontrola nevykonaná';
  const r = exit.answers[fieldId]?.result;
  if (r === 'OK') return 'Vyriešené';
  if (r === 'NOK') return 'Pretrváva';
  if (r === 'NA') return 'Výstupná kontrola: N/A';
  return 'Výstupná kontrola nevyplnená';
}

/**
 * Zoznam všetkých nezhôd (NOK) v protokoloch súpravy. Pri vstupných protokoloch dopĺňa
 * výsledok rovnakého bodu vo výstupnom protokole (či sa nezhoda počas opravy vyriešila).
 */
export function nokRows(set: Trainset, protocols: ProtocolInstance[], include: (p: ProtocolInstance) => boolean = () => true): ReportRow[] {
  const rows: ReportRow[] = [];
  for (const p of protocols) {
    if (!p.templateSnapshot || !include(p)) continue;
    const vehicle = set.vehicles.find((v) => v.id === p.vehicleId);
    const exit = exitCounterpart(p, protocols);
    for (const f of fieldsFor(p.templateSnapshot)) {
      const a = p.answers[f.id];
      if (a?.result !== 'NOK') continue;
      const exitAnswer = exit?.answers[f.id];
      const photos = a.photos || [];
      const row: ReportRow = {
        Súprava: set.name,
        Zákazka: set.orderNumber,
        Vozidlo: vehicle ? `${vehicle.roleCode} ${vehicle.serialNumber}`.trim() : 'Celá jednotka',
        Protokol: p.templateSnapshot.name,
        'Druh protokolu': p.protocolType,
        'Číslo protokolu': p.protocolNumber,
        Sekcia: f.section,
        'Kontrolný bod': f.label,
        Predpis: ruleText(f).replace(/^Predpis: /, ''),
        'Hodnota / zistenie': f.type === 'ok_nok' ? '' : displayValue(f, a),
        'Popis nezhody': a.note || '',
        Zadal: a.updatedBy || '',
        Dátum: excelDate(a.updatedAt),
        'Stav riešenia': resolution(p, exit, f.id),
        'Výstupná hodnota': exitAnswer && f.type !== 'ok_nok' ? displayValue(f, exitAnswer) : '',
        'Počet fotiek': photos.length,
      };
      for (let i = 0; i < MAX_PHOTO_COLUMNS; i++) row[`Foto ${i + 1}`] = photos[i] || '';
      rows.push(row);
    }
  }
  return rows;
}
