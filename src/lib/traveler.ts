import type {
  AppUser,
  ProtocolStatus,
  Role,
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
import { can, inMyGroups } from './permissions';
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

// ---------------------------------------------------------------- kto čo potvrdzuje (nastavuje admin pri používateľovi)

/** Oprávnenia v sprievodke. Riadky skupiny (2309, 2312…) potvrdzuje navyše vždy majster tej skupiny. */
export const TRAVELER_RIGHTS: { key: string; label: string }[] = [
  { key: '2300', label: '2300 / 23xx / všetky čaty – celá výroba' },
  { key: 'GROUPS', label: 'Riadky všetkých skupín (2309, 2312…), nielen vlastných' },
  { key: 'PMR', label: 'PMR – projektový manažér' },
  { key: 'ZSSK', label: 'ZSSK – kontrola zákazníkom (zapisuje sa za zákazníka)' },
  { key: '2600', label: '2600 – kontrolór TK' },
  { key: 'KOO', label: 'KOO – kooperácia' },
  { key: 'OTHER', label: 'Iné útvary a externí (1600, 2200, EAE, EWE, revízny technik…)' },
  { key: 'EXT', label: 'Záznamy mimo aplikácie (OIK, FTgZ19…) – potvrdiť, že sú vyplnené' },
];
const RIGHT_KEYS = TRAVELER_RIGHTS.map((r) => r.key);

/** Predvolené oprávnenia podľa role (keď ich admin pri používateľovi nezmenil). */
export const DEFAULT_TRAVELER_RIGHTS: Record<Role, string[]> = {
  worker: [],
  foreman: ['2300'],
  head_foreman: ['2300', 'GROUPS', 'KOO', 'OTHER', 'EXT'],
  inspector: ['2600'],
  project_manager: ['PMR', 'ZSSK'],
  tpv: [],
  admin: RIGHT_KEYS,
};

/** Sprievodku otvárajú majstri, hl. majster, PM, kontrolór TK, TPV (náhľad) a admin – pracovník nie. */
export const canViewTraveler = (user: AppUser | null | undefined) => can(user, 'traveler.view');

/** Oprávnenia používateľa v sprievodke (nastavené adminom, inak podľa role). */
export function travelerRightsOf(user: AppUser | null | undefined): string[] {
  if (!user) return [];
  if (user.role === 'admin') return RIGHT_KEYS;
  return user.travelerRights ?? DEFAULT_TRAVELER_RIGHTS[user.role] ?? [];
}

/** Čo znamená označenie v stĺpci (na zobrazenie). */
export function tokenLabel(token: string): string {
  const t = fold(token);
  if (t === 'pmr') return 'projektový manažér';
  if (t === 'zssk') return 'zákazník (zapisuje PM)';
  if (t === '2600') return 'kontrolór TK';
  if (t === '2300' || t === '23xx' || t === 'vsetky caty') return 'celá výroba';
  if (t === 'koo') return 'kooperácia';
  if (/^23\d\d$/.test(t)) return `skupina ${token}`;
  return `${token} – iný útvar`;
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

const NAMED = ['pmr', 'zssk', '2600', 'koo'];

/** Smie používateľ podpísať časť s týmto označením? Podľa oprávnení pri používateľovi (inak podľa role). */
export function canSignToken(user: AppUser | null | undefined, token: string, groups: WorkGroup[]): boolean {
  if (!user || !user.active || !canViewTraveler(user)) return false;
  if (user.role === 'admin') return true;
  const rights = new Set(travelerRightsOf(user).map(fold));
  const t = fold(token);
  if (rights.has(t)) return true; // výslovne pridelené označenie (PMR, 2600, KOO, 1600, 2312…)
  if (PRODUCTION_WIDE.includes(t)) return rights.has('2300');
  if (/^23\d\d$/.test(t)) {
    if (rights.has('groups')) return true;
    const g = groupForCode(t, groups);
    const foreman = user.role === 'foreman' || user.role === 'head_foreman';
    // Riadky skupiny potvrdzuje jej majster; skupina, ktorá v aplikácii nie je → ako celá výroba.
    return g ? foreman && inMyGroups(user, g.id) : rights.has('2300');
  }
  if (NAMED.includes(t)) return false;
  // Iné útvary a externí (1600, 2200, EAE, EWE, revízny technik…)
  return rights.has('other');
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
  // Vpisovací riadok: nastavený v šablóne, inak automaticky „Predný č.“ (záznam končiaci „č.“).
  const isTextValue = !row.note && (row.input ?? /č\.\s*$/.test(record));
  const codes = isTextValue ? [] : [...new Set(record.match(CODE_RE) || [])];
  const protocolCodes = codes.filter((c) => knownCodes.has(c));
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
    valueLabel: isTextValue ? (record && record !== '-' ? record : 'Údaj') : undefined,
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
  if (!user || !user.active || !canViewTraveler(user)) return false;
  if (info.externalRecord && travelerRightsOf(user).includes('EXT')) return true;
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

/** Vpísaný údaj riadku (staršie záznamy mali údaj v poznámke podpisu). */
export const rowValue = (state: TravelerRowState | undefined): string =>
  state?.value?.text ??
  Object.values(state?.done || {})
    .map((x) => x.note)
    .filter(Boolean)
    .join(', ');

/** Vpisovať údaj smie ten, kto môže riadok potvrdiť; po kontrole už len hlavný majster a admin. */
export function canEditValue(user: AppUser | null | undefined, info: RowInfo, state: TravelerRowState | undefined, groups: WorkGroup[]): boolean {
  if (!user || !user.active || !canViewTraveler(user) || !info.valueLabel || state?.decision === 'skip') return false;
  if (user.role === 'admin' || user.role === 'head_foreman') return true;
  if (Object.keys(state?.checked || {}).length) return false;
  const slots = info.slots.length ? info.slots : [{ key: '0', text: '', pct: 100, asNeeded: false, who: [] }];
  return slots.some((s) => canSignSlot(user, info, s, groups));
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
