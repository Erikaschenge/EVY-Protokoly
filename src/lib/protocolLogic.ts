import type { AppUser, Answer, ApprovalMode, EvalRule, FieldDef, NdtItem, ProtocolInstance, ProtocolSummary, Signature, TableColumn, TableDef, Template } from '../types';
import { can, inMyGroups } from './permissions';

export const DEFAULT_NDT_METHODS = ['VT', 'MT', 'UT', 'PT'];
const MAX_QUANTITY = 100;

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

export const formatNumber = (n: number) => String(n).replace('.', ',');

export function quantityOf(f: FieldDef): number {
  return Math.min(MAX_QUANTITY, Math.max(1, Math.floor(f.quantity || 1)));
}

/** Rozbalí body šablóny na konkrétne vyplňované polia (podľa vozidiel jednotky a počtu opakovaní). */
export function fieldsFor(t: Template): FieldDef[] {
  return t.fields.flatMap((raw) => {
    const f = raw.type === 'table_row' ? { ...raw, table: t.tables?.find((x) => x.id === raw.tableId), label: rowLabel(raw, t) } : raw;
    // Informačný blok sa neopakuje pre vozidlá ani počet kusov.
    if (f.type === 'info') return [f];
    let expanded: FieldDef[] = [f];
    if (t.header.subjectType === 'vehicle_unit') {
      const slots =
        f.scope === 'all_vehicles'
          ? t.header.vehicleSlots
          : f.scope === 'selected_vehicles'
            ? t.header.vehicleSlots.filter((s) => f.vehicleSlotIds?.includes(s.id))
            : [];
      if (slots.length) {
        expanded = slots.map((slot) => ({
          ...f,
          id: `${f.id}::${slot.id}`,
          label: `${f.label} – ${slot.label}`,
          vehicleSlotIds: [slot.id],
        }));
      }
    }
    // NDT má opakovanie riešené vo vnútri jedného bodu (riadky kusov).
    const q = f.type === 'ndt' ? 1 : quantityOf(f);
    if (q <= 1) return expanded;
    return expanded.flatMap((x) =>
      Array.from({ length: q }, (_, i) => ({ ...x, id: `${x.id}#${i + 1}`, label: `${x.label} (${i + 1}/${q})`, quantity: 1 })),
    );
  });
}

/** Vstupné (vypĺňané) stĺpce tabuľky. */
export const isInputColumn = (c: TableColumn) => c.kind !== 'fixed' && c.kind !== 'image';
/** Stĺpec, ktorý dáva výsledok OK/NOK (OK/NOK, číslo s pravidlom, stav 0/1 s očakávaným stavom). */
export const isEvaluatingColumn = (c: TableColumn) =>
  c.kind === 'ok_nok' || (c.kind === 'number' && ruleIsComplete(c.rule)) || (c.kind === 'binary' && c.expectedBinary !== undefined);

/** Informačná tabuľka: má len pevné stĺpce a obrázky, nič sa v nej nevypĺňa. */
export const isInfoTable = (table: TableDef | undefined) => !!table && !table.columns.some(isInputColumn);

/** Evidenčná tabuľka: niečo sa vypĺňa (výrobné číslo, dátum, hodnota), ale nič sa nevyhodnocuje – bez stĺpca Výsledok. */
export const isRecordTable = (table: TableDef | undefined) =>
  !!table && table.columns.some(isInputColumn) && !table.columns.some(isEvaluatingColumn);

/**
 * Stĺpce, ktoré musia byť vyplnené, aby bol riadok kompletný. Textový stĺpec je pri vyhodnocovanej tabuľke poznámka
 * (nepovinný), v evidenčnej tabuľke je to zapisovaný údaj (povinný).
 */
export const isRequiredColumn = (c: TableColumn, table: TableDef | undefined) =>
  isInputColumn(c) && (c.kind !== 'text' || isRecordTable(table));

/** Názov riadku tabuľky: zadaný názov, inak hodnoty pevných stĺpcov (napr. „S240 – 1/2“). */
export function rowLabel(f: FieldDef, t: Template): string {
  if (f.label.trim()) return f.label;
  const table = t.tables?.find((x) => x.id === f.tableId);
  const fixed = (table?.columns || []).filter((c) => c.kind === 'fixed').map((c) => f.cells?.[c.id] || '').filter(Boolean);
  return [table?.title, fixed.join(' – ')].filter(Boolean).join(': ') || 'Riadok tabuľky';
}

/** Hlavička stĺpca s jednotkou, napr. „Teplota skla [°C]“. */
export const columnHeader = (c: TableColumn) => (c.unit ? `${c.label} [${c.unit}]` : c.label);

const filled = (v: unknown) => (typeof v === 'number' ? Number.isFinite(v) : typeof v === 'string' && v.trim() !== '');

/** Výsledok jednej bunky tabuľky (len pre bunky, ktoré sa vyhodnocujú). */
export function cellResult(c: TableColumn, v: string | number | undefined): 'OK' | 'NOK' | undefined {
  if (c.kind === 'ok_nok') return v === 'OK' || v === 'NOK' ? v : undefined;
  if (c.kind === 'number') return evaluateRule(c.rule, typeof v === 'number' ? v : undefined);
  if (c.kind === 'binary' && c.expectedBinary !== undefined && (v === 0 || v === 1)) return v === c.expectedBinary ? 'OK' : 'NOK';
  return undefined;
}

/**
 * Výsledok riadku tabuľky: NOK, ak je niektorá bunka NOK; OK, ak sú všetky vstupné bunky vyplnené
 * a aspoň jedna sa vyhodnocuje; inak bez výsledku (len zaznamenané hodnoty).
 */
export function tableRowResult(table: TableDef | undefined, cells: Record<string, string | number> = {}): 'OK' | 'NOK' | undefined {
  const inputs = (table?.columns || []).filter(isInputColumn);
  const results = inputs.map((c) => cellResult(c, cells[c.id]));
  if (results.includes('NOK')) return 'NOK';
  const required = inputs.filter((c) => isRequiredColumn(c, table));
  const complete = required.length > 0 && required.every((c) => filled(cells[c.id]));
  return complete && results.includes('OK') ? 'OK' : undefined;
}

/** Prevedie text na číslo. Akceptuje desatinnú čiarku aj bodku. undefined = prázdne, null = neplatné. */
export function parseDecimal(raw: string): number | undefined | null {
  const s = raw.trim().replace(/\s/g, '').replace(',', '.');
  if (s === '') return undefined;
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const almostEqual = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
const gte = (a: number, b: number) => a > b || almostEqual(a, b);
const lte = (a: number, b: number) => a < b || almostEqual(a, b);

/** Je pravidlo úplne zadané? Neúplné pravidlo sa nevyhodnocuje automaticky (nie je to NOK). */
export function ruleIsComplete(r?: EvalRule): boolean {
  if (!r) return false;
  switch (r.kind) {
    case 'range':
      return isNum(r.min) && isNum(r.max);
    case 'min':
    case 'gte':
    case 'gt':
      return isNum(r.min);
    case 'max':
    case 'lte':
    case 'lt':
      return isNum(r.max);
    case 'eq':
    case 'tolerance':
      return isNum(r.target);
    default:
      return false;
  }
}

export function toleranceBounds(r: EvalRule): [number, number] {
  return [r.target! - Math.abs(r.minus ?? 0), r.target! + Math.abs(r.plus ?? 0)];
}

export function evaluate(f: FieldDef, value: number | undefined): 'OK' | 'NOK' | undefined {
  return evaluateRule(f.rule, value);
}

export function evaluateRule(r: EvalRule | undefined, value: number | undefined): 'OK' | 'NOK' | undefined {
  if (!isNum(value) || !r || !ruleIsComplete(r)) return undefined;
  switch (r.kind) {
    case 'range':
      return gte(value, r.min!) && lte(value, r.max!) ? 'OK' : 'NOK';
    case 'min':
    case 'gte':
      return gte(value, r.min!) ? 'OK' : 'NOK';
    case 'gt':
      return value > r.min! && !almostEqual(value, r.min!) ? 'OK' : 'NOK';
    case 'max':
    case 'lte':
      return lte(value, r.max!) ? 'OK' : 'NOK';
    case 'lt':
      return value < r.max! && !almostEqual(value, r.max!) ? 'OK' : 'NOK';
    case 'eq':
      return almostEqual(value, r.target!) ? 'OK' : 'NOK';
    case 'tolerance': {
      const [lo, hi] = toleranceBounds(r);
      return gte(value, lo) && lte(value, hi) ? 'OK' : 'NOK';
    }
    default:
      return undefined;
  }
}

export function ruleText(f: FieldDef): string {
  if (f.expectedText) return `Predpis: ${f.expectedText}`;
  if (f.type === 'table_row' || f.type === 'info') return '';
  const t = ruleTextFor(f.rule, f.unit);
  return t ? `Predpis: ${t}` : '';
}

/** Text pravidla bez predpony, napr. „30 – 70 %“ alebo „≥ 1 km“. */
export function ruleTextFor(r: EvalRule | undefined, unit?: string): string {
  if (!r || !ruleIsComplete(r)) return '';
  const u = unit ? ` ${unit}` : '';
  const n = formatNumber;
  switch (r.kind) {
    case 'range':
      return `${n(r.min!)} – ${n(r.max!)}${u}`;
    case 'min':
    case 'gte':
      return `≥ ${n(r.min!)}${u}`;
    case 'gt':
      return `> ${n(r.min!)}${u}`;
    case 'max':
    case 'lte':
      return `≤ ${n(r.max!)}${u}`;
    case 'lt':
      return `< ${n(r.max!)}${u}`;
    case 'eq':
      return `= ${n(r.target!)}${u}`;
    case 'tolerance':
      return `${n(r.target!)}${u} (−${n(Math.abs(r.minus ?? 0))} / +${n(Math.abs(r.plus ?? 0))})`;
    default:
      return '';
  }
}

export function ndtResult(items: NdtItem[], quantity: number): 'OK' | 'NOK' | undefined {
  const rows = items.slice(0, quantity);
  if (rows.some((x) => x.result === 'NOK')) return 'NOK';
  if (rows.length >= quantity && rows.every((x) => x.result === 'OK')) return 'OK';
  return undefined;
}

/** Dáva bod výsledok OK/NOK? (OK/NOK, meranie s pravidlom alebo ručným vyhodnotením, 0/1 s očakávaným stavom, NDT, výber s NOK možnosťami) */
export function evaluates(f: FieldDef): boolean {
  switch (f.type) {
    case 'ok_nok':
    case 'ndt':
      return true;
    case 'number':
      return ruleIsComplete(f.rule) || f.rule?.kind === 'manual';
    case 'binary':
      return f.expectedBinary !== undefined;
    case 'single_choice':
      return !!f.nokOptions?.length;
    default:
      return false;
  }
}

/** Výsledok výberu z možností: NOK, ak je zvolená možnosť označená ako NOK; OK pri ostatných; bez NOK možností nič. */
export function choiceResult(f: FieldDef, value: string | undefined): 'OK' | 'NOK' | undefined {
  if (!f.nokOptions?.length || !value) return undefined;
  return f.nokOptions.includes(value) ? 'NOK' : 'OK';
}

export function isAnswered(f: FieldDef, a?: Answer): boolean {
  if (f.type === 'info' || (f.type === 'table_row' && isInfoTable(f.table))) return true;
  if (!a) return false;
  if (a.result === 'NA') return true;
  switch (f.type) {
    case 'ok_nok':
      return a.result === 'OK' || a.result === 'NOK';
    case 'binary':
      return a.value === 0 || a.value === 1;
    case 'number':
      return isNum(a.value);
    case 'ndt': {
      const q = quantityOf(f);
      const items = a.items || [];
      return items.length >= q && items.slice(0, q).every((x) => x.result === 'OK' || x.result === 'NOK');
    }
    case 'table_row': {
      const required = (f.table?.columns || []).filter((c) => isRequiredColumn(c, f.table));
      return required.every((c) => filled(a.cells?.[c.id]));
    }
    default:
      return typeof a.value === 'string' && a.value.trim() !== '';
  }
}

/** Koľko fotografií je pre bod povinných pri danej odpovedi. */
export function requiredPhotos(f: FieldDef, a?: Answer): number {
  const min = Math.max(1, Math.floor(f.minPhotos || 0));
  if (f.photoMode === 'always') return a?.result === 'NA' ? 0 : min;
  if (f.photoMode === 'on_fail' && a?.result === 'NOK') return min;
  return 0;
}

export type MissingItem = { field: FieldDef; reason: 'answer' | 'photo' | 'photo_pending' };

export function missingItems(t: Template, answers: Record<string, Answer>, pendingPhotos: Record<string, number> = {}): MissingItem[] {
  return missingForFields(fieldsFor(t), answers, pendingPhotos);
}

/** Kontrola úplnosti pre už rozbalené polia (výsledok fieldsFor). */
export function missingForFields(
  fields: FieldDef[],
  answers: Record<string, Answer>,
  pendingPhotos: Record<string, number> = {},
): MissingItem[] {
  const result: MissingItem[] = [];
  for (const f of fields) {
    if (f.type === 'info' || (f.type === 'table_row' && isInfoTable(f.table))) continue;
    const a = answers[f.id];
    if (f.required && !isAnswered(f, a)) {
      result.push({ field: f, reason: 'answer' });
      continue;
    }
    const need = requiredPhotos(f, a);
    const have = a?.photos?.length || 0;
    if (need > have) result.push({ field: f, reason: have + (pendingPhotos[f.id] || 0) >= need ? 'photo_pending' : 'photo' });
  }
  return result;
}

export function nokCount(p: Pick<ProtocolInstance, 'answers'>): number {
  return Object.values(p.answers || {}).filter((a) => a.result === 'NOK').length;
}

/** Ako sa protokol schvaľuje: majster (kategória bez TK), alebo podľa šablóny (TK celý protokol / kontrolné body / nič). */
export function effectiveApproval(p: Pick<ProtocolInstance, 'approver' | 'templateSnapshot'>): ApprovalMode | 'foreman' {
  if (p.approver === 'foreman') return 'foreman';
  return p.templateSnapshot?.header.approval || 'none';
}

/** Pracovná skupina bodu: vlastná, inak hlavná skupina šablóny. */
export const fieldGroup = (f: Pick<FieldDef, 'groupId'>, t: Pick<Template, 'groupId'> | null | undefined) => f.groupId || t?.groupId;

/** Skupiny, ktoré majú v šablóne aspoň jeden bod (na pridelenie pracovníkov). */
export function pointGroupsOf(t: Template | null | undefined): string[] | undefined {
  if (!t) return undefined;
  const ids = [...new Set(t.fields.filter((f) => f.type !== 'info').map((f) => fieldGroup(f, t)).filter((x): x is string => !!x))];
  return ids.length ? ids : undefined;
}

/** Skupiny protokolu, za ktoré ešte nie je pridelený pracovník (staré pridelenie bez skupiny platí za všetky). */
export function unassignedGroups(p: Pick<ProtocolSummary, 'pointGroups' | 'assignees'>): string[] {
  const list = p.assignees || [];
  if (list.some((a) => !a.groupId)) return [];
  return (p.pointGroups || []).filter((g) => !list.some((a) => a.groupId === g));
}

/**
 * Smie používateľ odstrániť protokol? Hlavný majster / TPV / admin akýkoľvek; majster len nezačatý protokol svojej skupiny
 * (žiadny vyplnený bod – stav „Nezačatý“).
 */
export function canDeleteProtocol(user: AppUser | null | undefined, p: Pick<ProtocolSummary, 'status' | 'groupId' | 'groupIds'>): boolean {
  if (can(user, 'protocol.delete')) return true;
  return can(user, 'protocol.deleteUnstarted') && p.status === 'not_started' && inMyGroups(user, p.groupIds || p.groupId);
}

/** Je protokol pridelený tomuto používateľovi (za ktorúkoľvek skupinu)? */
export const isAssignedTo = (p: Pick<ProtocolSummary, 'assignees'>, userId: string) => !!p.assignees?.some((a) => a.id === userId);

/** Všetky pracovné skupiny šablóny (hlavná + ďalšie profesie); undefined = bez obmedzenia. */
export function protocolGroups(t: Template | null | undefined): string[] | undefined {
  const ids = [t?.groupId, ...(t?.extraGroupIds || [])].filter((x): x is string => !!x);
  return ids.length ? [...new Set(ids)] : undefined;
}

/**
 * Kto skúšku vykonal: všetci, ktorí vyplnili aspoň jeden bod (podľa posledného zápisu), v poradí prvého zápisu.
 * Pracovník, ktorý protokol odovzdáva, je uvedený vždy.
 */
export function performersOf(p: Pick<ProtocolInstance, 'answers'>, submitter?: { name: string; personalNumber?: string }, at = ''): Signature[] {
  const map = new Map<string, Signature>();
  const answers = Object.values(p.answers || {}).sort((a, b) => (a.updatedAt || '').localeCompare(b.updatedAt || ''));
  for (const a of answers) {
    if (!a.updatedBy) continue;
    const key = a.updatedById || a.updatedBy;
    const prev = map.get(key);
    map.set(key, { name: a.updatedBy, personalNumber: a.updatedByPn || prev?.personalNumber, at: a.updatedAt });
  }
  if (submitter && ![...map.values()].some((x) => x.name === submitter.name))
    map.set('submitter', { name: submitter.name, personalNumber: submitter.personalNumber, at });
  return [...map.values()].map((x) => (x.personalNumber ? x : { name: x.name, at: x.at }));
}

/** Je protokol problémom pre odovzdanie: kategória nepripúšťa NOK, protokol má NOK a nebol nahradený opakovanou skúškou. */
export const nokBlocks = (p: Pick<ProtocolSummary, 'nokNotAllowed' | 'nok' | 'repeatedBy'>) => !!p.nokNotAllowed && p.nok > 0 && !p.repeatedBy;

export function summarize(p: ProtocolInstance): ProtocolSummary {
  return {
    id: p.id,
    templateId: p.templateId,
    templateCode: p.templateSnapshot?.code || '',
    templateName: p.templateSnapshot?.name || 'Neznáma šablóna',
    templateMissing: p.templateSnapshot ? undefined : true,
    vehicleId: p.vehicleId,
    order: p.order,
    status: p.status,
    nok: nokCount(p),
    protocolNumber: p.protocolNumber || '',
    reportNumber: p.reportNumber || undefined,
    protocolType: p.protocolType || undefined,
    groupId: p.templateSnapshot?.groupId,
    groupIds: protocolGroups(p.templateSnapshot),
    approval: effectiveApproval(p),
    pointGroups: pointGroupsOf(p.templateSnapshot),
    assignees: p.assignees?.length ? p.assignees : undefined,
    nokNotAllowed: p.nokNotAllowed || undefined,
    repeatOf: p.repeatOf,
    repeatedBy: p.repeatedBy,
    returned: p.status === 'in_progress' && !!p.returnNote ? true : undefined,
    spotCheckPending: p.spotCheckRequired && !p.signatures?.spotCheck && p.status !== 'closed' ? true : undefined,
    spotCheck: p.spotCheckRequired ? (p.signatures?.spotCheck ? 'done' : 'pending') : undefined,
    updatedAt: p.updatedAt,
  };
}

/** Kontrolné body TK protokolu (rozbalené polia). Prázdne, ak protokol nevyžaduje potvrdenie bodov. */
export function inspectionFields(t: Template): FieldDef[] {
  return t.header.approval === 'points' ? fieldsFor(t).filter((f) => f.inspectionPoint) : [];
}

/** Kontrolné body TK, ktoré ešte kontrolór nepotvrdil. */
export function unconfirmedInspections(p: Pick<ProtocolInstance, 'templateSnapshot' | 'inspections'>): FieldDef[] {
  if (!p.templateSnapshot) return [];
  return inspectionFields(p.templateSnapshot).filter((f) => !p.inspections?.[f.id]);
}

const formatDate = (v: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  return m ? `${Number(m[3])}. ${Number(m[2])}. ${m[1]}` : v;
};

/** Textová hodnota pre tlač a prehľady. */
export function displayValue(f: FieldDef, a?: Answer): string {
  if (!a) return '';
  if (a.result === 'NA') return 'N/A';
  switch (f.type) {
    case 'ok_nok':
      return a.result || '';
    case 'number':
      return isNum(a.value) ? `${formatNumber(a.value)}${f.unit ? ` ${f.unit}` : ''}` : '';
    case 'binary': {
      if (a.value !== 0 && a.value !== 1) return '';
      const meaning = a.value === 0 ? f.zeroMeaning : f.oneMeaning;
      return `${a.value}${meaning ? ` (${meaning})` : ''}`;
    }
    case 'table_row':
      return (f.table?.columns || [])
        .filter(isInputColumn)
        .map((c) => `${c.label}: ${cellText(c, a.cells?.[c.id]) || '–'}`)
        .join('; ');
    case 'ndt':
      return (a.items || [])
        .slice(0, quantityOf(f))
        .map((x, i) => `${i + 1}: ${x.method} ${x.result || '–'}${x.note ? ` (${x.note})` : ''}`)
        .join('; ');
    case 'date':
      return typeof a.value === 'string' ? formatDate(a.value) : '';
    case 'datetime':
      return typeof a.value === 'string' ? `${formatDate(a.value)} ${a.value.slice(11, 16)}`.trim() : '';
    default:
      return a.value === undefined ? '' : String(a.value);
  }
}

/** Text bunky tabuľky pre tlač a prehľady. */
export function cellText(c: TableColumn, v: string | number | undefined): string {
  if (v === undefined || v === '') return '';
  if (c.kind === 'number' && typeof v === 'number') return formatNumber(v);
  if (c.kind === 'date' && typeof v === 'string') return formatDate(v);
  if (c.kind === 'binary' && (v === 0 || v === 1)) {
    const meaning = v === 0 ? c.zeroMeaning : c.oneMeaning;
    return meaning || String(v);
  }
  return String(v);
}

/** Náhodný výber protokolu na výberovú kontrolu podľa percenta v šablóne. */
export function rollSpotCheck(t: Template, random: () => number = Math.random): boolean {
  const pct = t.header.spotCheckPercent || 0;
  return pct > 0 && random() * 100 < pct;
}

/** Kontrola šablóny pred uložením. Vráti zoznam problémov; prázdny zoznam = v poriadku. */
export function validateTemplate(t: Template): string[] {
  const errors: string[] = [];
  if (!t.code.trim()) errors.push('Vyplňte kód protokolu.');
  if (!t.name.trim()) errors.push('Vyplňte názov protokolu.');
  if (t.status === 'active' && !t.fields.length) errors.push('Aktívny protokol musí mať aspoň jeden bod.');
  if (t.header.approval === 'points' && t.fields.length && !t.fields.some((f) => f.inspectionPoint))
    errors.push('Pri schvaľovaní „kontrolné body TK“ označte aspoň jeden bod ako kontrolný bod TK.');
  const pct = t.header.spotCheckPercent;
  if (pct !== undefined && (!Number.isFinite(pct) || pct < 0 || pct > 100)) errors.push('Výberová kontrola musí byť 0 – 100 %.');
  const tableIds = new Set<string>();
  for (const table of t.tables || []) {
    const where = `Tabuľka „${table.title || table.id}“`;
    if (tableIds.has(table.id)) errors.push(`${where}: duplicitné ID tabuľky.`);
    tableIds.add(table.id);
    if (!table.title.trim()) errors.push(`${where}: chýba nadpis.`);
    if (!table.columns.length) errors.push(`${where}: nemá žiadny stĺpec.`);
    table.columns.forEach((c, i) => {
      if (!c.label.trim()) errors.push(`${where}: stĺpec ${i + 1} nemá názov.`);
      if (c.kind === 'number' && c.rule && c.rule.kind !== 'none' && c.rule.kind !== 'manual' && !ruleIsComplete(c.rule))
        errors.push(`${where}, stĺpec „${c.label}“: pravidlo nemá vyplnené všetky hodnoty.`);
    });
  }
  const seen = new Set<string>();
  t.fields.forEach((f, i) => {
    const where = `Bod ${i + 1}${f.label ? ` „${f.label}“` : ''}`;
    if (seen.has(f.id)) errors.push(`${where}: duplicitné ID bodu „${f.id}“.`);
    seen.add(f.id);
    if (f.type === 'table_row') {
      if (!f.tableId || !tableIds.has(f.tableId)) errors.push(`${where}: riadok odkazuje na neexistujúcu tabuľku.`);
    } else if (f.type === 'info') {
      if (!f.label.trim() && !f.help?.trim()) errors.push(`${where}: informačný blok nemá text.`);
    } else if (!f.label.trim()) errors.push(`${where}: chýba názov bodu.`);
    if (!f.section.trim()) errors.push(`${where}: chýba sekcia.`);
    if (f.type === 'single_choice' && !f.options?.length)
      errors.push(`${where}: zadajte aspoň jednu možnosť výberu.`);
    const unknownNok = (f.nokOptions || []).filter((x) => !f.options?.includes(x));
    if (f.type === 'single_choice' && unknownNok.length)
      errors.push(`${where}: NOK možnosť „${unknownNok.join(', ')}“ nie je medzi možnosťami výberu.`);
    if (f.type === 'number' && f.rule && f.rule.kind !== 'none' && f.rule.kind !== 'manual') {
      if (!ruleIsComplete(f.rule)) errors.push(`${where}: pravidlo vyhodnotenia nemá vyplnené všetky hodnoty.`);
      else if (f.rule.kind === 'range' && f.rule.min! > f.rule.max!) errors.push(`${where}: minimum je väčšie ako maximum.`);
    }
    if (f.quantity !== undefined && (!Number.isInteger(f.quantity) || f.quantity < 1 || f.quantity > MAX_QUANTITY))
      errors.push(`${where}: počet opakovaní musí byť celé číslo 1 – ${MAX_QUANTITY}.`);
    if (f.minPhotos !== undefined && (f.minPhotos < 0 || !Number.isInteger(f.minPhotos)))
      errors.push(`${where}: minimálny počet fotografií musí byť celé nezáporné číslo.`);
    if (t.header.subjectType === 'vehicle_unit' && f.scope === 'selected_vehicles' && !f.vehicleSlotIds?.length)
      errors.push(`${where}: vyberte aspoň jedno vozidlo.`);
  });
  return errors;
}
