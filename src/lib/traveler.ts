import type {
  AppUser,
  ProtocolStatus,
  ProtocolSummary,
  Trainset,
  TravelerPhase,
  TravelerRow,
  TravelerRowState,
  TravelerSign,
  TravelerTemplate,
  VehicleCatalog,
  WorkGroup,
} from '../types';
import { getCatalog } from './catalog';
import { inMyGroups } from './permissions';
import { parseProtocolCode } from './protocolCode';

/*
 * Sprievodka opravy: prehľad všetkých činností na vozidle / jednotke podľa Wordu.
 * Riadok s kódom protokolu ukazuje stav protokolu v súprave, ostatné riadky sa potvrdzujú priamo v sprievodke
 * („Vykonal“ podľa skupiny v stĺpci, „Kontroloval“ len pri 100 % kontrole).
 */

export const PHASE_LABEL: Record<TravelerPhase, string> = { in: 'Vstupné', out: 'Výstupné' };

const fold = (v: unknown) =>
  String(v ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Fáza z názvu kapitoly alebo kategórie protokolu: „VSTUPNÉ…“ → in, „VÝSTUPNÉ…“ → out. */
export function phaseFromName(name: string | undefined): TravelerPhase | undefined {
  const n = fold(name);
  if (n.startsWith('vstup')) return 'in';
  if (n.startsWith('vystup')) return 'out';
  return undefined;
}

// ---------------------------------------------------------------- stĺpce Vykonal / Kontroloval

/** Jedna časť stĺpca (oddelené „/“), napr. „PP-100%, 2312, 2314“ alebo „100% pri D3, 2323“. */
export type Slot = { key: string; text: string; pct: number; asNeeded: boolean; qualifier?: string; who: string[] };

export function parseSlots(text: string | undefined): Slot[] {
  return String(text ?? '')
    .split(/\s*\/\s*|\n/)
    .map((x) => x.replace(/\s+/g, ' ').trim())
    .filter((x) => x && x !== '-' && x !== '_')
    .map((seg, i) => {
      const m = seg.match(/^(PP)?[\s-]*(?:(\d+)\s*%)?\s*(pri\s+[^,]+)?\s*,?\s*(.*)$/i);
      const asNeeded = !!m?.[1];
      const pct = m?.[2] ? Number(m[2]) : 100;
      const qualifier = m?.[3]?.trim() || undefined;
      const who = (m?.[4] ?? seg)
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
      return { key: String(i), text: seg, pct, asNeeded, qualifier, who };
    });
}

/** Čo znamená skupina v stĺpci (na zobrazenie). */
export function tokenLabel(token: string): string {
  const t = fold(token);
  if (t === 'pmr') return 'projektový manažér';
  if (t === 'zssk') return 'zákazník (zapisuje PM)';
  if (t === '2600') return 'kontrolór TK';
  if (t === '2300' || t === '23xx' || t === 'vsetky caty') return 'výroba – ktorýkoľvek majster';
  if (t === 'koo') return 'kooperácia – potvrdzuje hl. majster';
  if (/^23\d\d$/.test(t)) return `skupina ${token}`;
  return `${token} – potvrdzuje hl. majster`;
}

/** Pracovná skupina aplikácie k číslu zo sprievodky („2312“ → skupina s týmto číslom v názve). */
export function groupForCode(code: string, groups: WorkGroup[]): WorkGroup | undefined {
  const c = fold(code);
  return groups.find((g) => {
    const n = fold(g.name);
    return n === c || new RegExp(`(^|\\D)${c}(\\D|$)`).test(n);
  });
}

const PRODUCTION_WIDE = ['2300', '23xx', 'vsetky caty'];

/** Smie používateľ podpísať časť s touto skupinou? */
export function canSignToken(user: AppUser | null | undefined, token: string, groups: WorkGroup[]): boolean {
  if (!user || !user.active) return false;
  if (user.role === 'admin') return true;
  const t = fold(token);
  if (t === 'pmr' || t === 'zssk') return user.role === 'project_manager';
  if (t === '2600') return user.role === 'inspector';
  if (PRODUCTION_WIDE.includes(t)) return user.role === 'foreman' || user.role === 'head_foreman';
  if (/^23\d\d$/.test(t)) {
    if (user.role === 'head_foreman') return true;
    if (user.role !== 'worker' && user.role !== 'foreman') return false;
    const g = groupForCode(t, groups);
    // Skupina v aplikácii nie je → potvrdí ktorýkoľvek majster.
    return g ? inMyGroups(user, g.id) : user.role === 'foreman';
  }
  // KOO, iné útvary a externí (1600, 2200, EAE, EWE, revízny technik…) – potvrdzuje hlavný majster.
  return user.role === 'head_foreman';
}

// ---------------------------------------------------------------- význam riadku

const CODE_RE = /[A-Z0-9]{3}\.[0-9A-Z]{1,2}-[0-9A-Z]{3}\.[A-Z]\.\d{2}[a-z]?/g;

export type RowInfo = {
  row: TravelerRow;
  /** Kódy protokolov, ktoré aplikácia pozná (šablóna alebo protokol v súprave) – stav sa preberá z protokolu */
  protocolCodes: string[];
  /** Záznam mimo aplikácie (formulár OIK, SAP, kód bez šablóny…) – stačí potvrdiť, že bol vyplnený */
  externalRecord?: string;
  /** Riadok sa potvrdzuje v sprievodke (nie je len odkazom na protokol) */
  manual: boolean;
  slots: Slot[];
  /** Povinné 100 % kontroly (stĺpec Kontroloval) – len pri ručne potvrdzovanom riadku */
  checks: Slot[];
  /** PP alebo podmienený riadok ([#], [?]) – majster rozhodne vykonať / nevykonáva sa */
  decision: boolean;
  condition?: string;
  holdPoint: boolean;
  /** Údaj, ktorý sa zapisuje pri potvrdení (napr. „Predný č.“ podvozku) */
  valueLabel?: string;
};

export function rowInfo(row: TravelerRow, knownCodes: Set<string>): RowInfo {
  const record = row.record.replace(/\s+/g, ' ').trim();
  const codes = [...new Set(record.match(CODE_RE) || [])];
  const protocolCodes = codes.filter((c) => knownCodes.has(c));
  const isTextValue = /č\.\s*$/.test(record); // „Predný č.“ – údaj, ktorý sa zapíše pri potvrdení
  const rest = row.record
    .split(/\n|\s\/\s/)
    .map((x) => x.trim())
    .filter((x) => x && x !== '-' && x !== '_' && !protocolCodes.includes(x));
  const externalRecord = rest.length && !isTextValue ? rest.join(' / ') : undefined;
  const manual = !row.note && (!protocolCodes.length || !!externalRecord);
  const slots = parseSlots(row.executor);
  const condition = row.activity.match(/\[[#?]\]/)?.[0];
  return {
    row,
    protocolCodes,
    externalRecord,
    manual,
    slots,
    checks: manual ? parseSlots(row.control).filter((s) => s.pct >= 100) : [],
    decision: !row.note && (slots.some((s) => s.asNeeded) || !!condition),
    condition,
    // Zádržný bod podľa textu („Zádržný bod - Kontrola…“), nie podľa čísla – x.99 býva aj „Poškodené diely…“.
    holdPoint: !row.note && /^z[aá]dr[zž]n[yý] bod/i.test(row.activity.trim()),
    valueLabel: isTextValue ? record : undefined,
  };
}

/** Kódy, ktoré aplikácia pozná: šablóny protokolov + protokoly v súprave. */
export const knownCodesOf = (templateCodes: string[], protocols: Pick<ProtocolSummary, 'templateCode'>[]) =>
  new Set([...templateCodes, ...protocols.map((p) => p.templateCode)].map((c) => c.trim()).filter(Boolean));

/**
 * Protokoly k riadku: rovnaký kód, rovnaké vozidlo (pri sprievodke jednotky celá súprava)
 * a kategória zodpovedá fáze kapitoly (Vstup…/Výstup…). Zopakovaný protokol nahrádza pôvodný.
 */
export function matchProtocols(code: string, protocols: ProtocolSummary[], vehicleId: string | undefined, phase: TravelerPhase | undefined): ProtocolSummary[] {
  return protocols
    .filter((p) => p.templateCode.trim() === code && !p.repeatedBy)
    .filter((p) => !vehicleId || !p.vehicleId || p.vehicleId === vehicleId)
    .filter((p) => {
      if (!phase) return true;
      const pp = phaseFromName(p.protocolType);
      return !pp || pp === phase;
    })
    .sort((a, b) => a.order - b.order);
}

// ---------------------------------------------------------------- stav riadku

export type RowStatus = 'note' | 'skipped' | 'done' | 'check' | 'open' | 'undecided' | 'missing';
export const ROW_STATUS_LABEL: Record<RowStatus, string> = {
  note: '',
  skipped: 'Nevykonáva sa',
  done: 'Hotové',
  check: 'Čaká na kontrolu',
  open: 'Otvorené',
  undecided: 'Podľa potreby – nerozhodnuté',
  missing: 'Protokol nie je pridaný',
};

/** Povinné časti „Vykonal“: 100 % časti; pri „pri D3 / pri D4“ stačí jedna z nich. Bez textu = jeden podpis. */
export function requiredSlots(info: RowInfo): { all: Slot[]; anyOf: Slot[] } {
  const slots = info.slots.length ? info.slots : [{ key: '0', text: '', pct: 100, asNeeded: false, who: [] }];
  return { all: slots.filter((s) => s.pct >= 100 && !s.qualifier), anyOf: slots.filter((s) => s.qualifier) };
}

export function rowStatus(info: RowInfo, state: TravelerRowState | undefined, protocolsFor: (code: string) => ProtocolSummary[]): RowStatus {
  if (info.row.note) return 'note';
  if (state?.decision === 'skip') return 'skipped';
  const signed = Object.keys(state?.done || {}).length > 0;
  if (info.decision && !state?.decision && !signed && !info.protocolCodes.some((c) => protocolsFor(c).length)) return 'undecided';
  const protos = info.protocolCodes.map((c) => protocolsFor(c));
  if (protos.some((list) => !list.length) && !info.manual) return 'missing';
  const protocolsDone = protos.every((list) => list.length > 0 && list.every((p) => p.status === 'closed'));
  let manualDone = true;
  if (info.manual) {
    const { all, anyOf } = requiredSlots(info);
    manualDone = all.every((s) => state?.done?.[s.key]) && (!anyOf.length || anyOf.some((s) => state?.done?.[s.key]));
  }
  if (!protocolsDone || !manualDone) return protos.some((list) => !list.length) ? 'missing' : 'open';
  if (info.checks.some((s) => !state?.checked?.[s.key])) return 'check';
  return 'done';
}

export const isComplete = (s: RowStatus) => s === 'done' || s === 'skipped' || s === 'note';

export type TravelerProgress = { total: number; done: number; skipped: number; check: number; open: number; undecided: number; missing: number };
export function travelerProgress(statuses: RowStatus[]): TravelerProgress {
  const out: TravelerProgress = { total: 0, done: 0, skipped: 0, check: 0, open: 0, undecided: 0, missing: 0 };
  for (const s of statuses) {
    if (s === 'note') continue;
    out.total++;
    out[s]++;
  }
  return out;
}

// ---------------------------------------------------------------- oprávnenia v riadku

export function canSignSlot(user: AppUser | null | undefined, info: RowInfo, slot: Slot, groups: WorkGroup[]): boolean {
  if (!user || !user.active) return false;
  if (info.externalRecord && user.role === 'head_foreman') return true;
  if (!slot.who.length) return ['foreman', 'head_foreman', 'admin'].includes(user.role);
  return slot.who.some((t) => canSignToken(user, t, groups));
}

/** Kontrolu nesmie podpísať ten, kto činnosť vykonal (štyri oči). */
export function canCheckSlot(user: AppUser | null | undefined, slot: Slot, state: TravelerRowState | undefined, groups: WorkGroup[]): boolean {
  if (!user) return false;
  const doers = Object.values(state?.done || {}).map((x) => x.userId);
  if (user.role !== 'admin' && doers.includes(user.id)) return false;
  return slot.who.some((t) => canSignToken(user, t, groups));
}

/** Rozhodnutie „vykonať / nevykonáva sa“: majster skupiny z riadku, hlavný majster, admin. */
export function canDecide(user: AppUser | null | undefined, info: RowInfo, groups: WorkGroup[]): boolean {
  if (!user || !user.active) return false;
  if (user.role === 'admin' || user.role === 'head_foreman') return true;
  if (user.role !== 'foreman') return false;
  return info.slots.some((s) => s.who.some((t) => canSignToken(user, t, groups))) || !info.slots.length;
}

/** Zrušiť podpis smie jeho autor (kým nie je skontrolované), hlavný majster a admin. */
export function canUndo(user: AppUser | null | undefined, sign: TravelerSign | undefined, state: TravelerRowState | undefined, isCheck: boolean): boolean {
  if (!user || !sign) return false;
  if (user.role === 'admin' || user.role === 'head_foreman') return true;
  if (sign.userId !== user.id) return false;
  return isCheck || !Object.keys(state?.checked || {}).length;
}

// ---------------------------------------------------------------- ktoré sprievodky patria súprave

export const travelerDocId = (templateId: string, vehicleId?: string) => `${templateId}__${vehicleId || 'unit'}`;

/** Sprievodka vozidla podľa typu vozidla (z kódu, napr. 660.8-000.S.01 → HV5). */
export function vehicleTravelers(all: TravelerTemplate[], roleCode: string, catalog: VehicleCatalog = getCatalog()): TravelerTemplate[] {
  return all.filter((t) => t.status === 'active' && t.kind === 'vehicle' && parseProtocolCode(t.code, catalog)?.vehicle === roleCode);
}

/** Sprievodky jednotky podľa radu súpravy (660.J-000.S.01a, 660.J-000.S.97 → 660). */
export function unitTravelers(all: TravelerTemplate[], set: Pick<Trainset, 'series'>): TravelerTemplate[] {
  return all
    .filter((t) => t.status === 'active' && t.kind === 'unit' && t.code.split('.')[0].trim() === String(set.series || '').trim())
    .sort((a, b) => a.code.localeCompare(b.code, 'sk'));
}

export const PROTOCOL_STATUS_SHORT: Record<ProtocolStatus, string> = {
  not_started: 'nezačatý',
  in_progress: 'rozpracovaný',
  review: 'na kontrole',
  closed: 'uzatvorený',
};
