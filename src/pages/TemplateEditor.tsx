import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Shell } from '../components/Shell';
import { TemplatePreview } from '../components/TemplatePreview';
import { ErrorBox, Notice, NotFound } from '../components/ui';
import { useAction, useAsync, useCatalog } from '../lib/hooks';
import { now, uid } from '../lib/ids';
import { compressToDataUrl } from '../lib/images';
import { DEFAULT_NDT_METHODS, formatNumber, isInfoTable, isRecordTable, parseDecimal, ruleText, validateTemplate } from '../lib/protocolLogic';
import { defaultUnitSlots, singleVehicleSlot } from '../lib/templateDefaults';
import {
  addChapter,
  chapterFields,
  chapterItems,
  chapterList,
  deleteChapter,
  insertFields,
  moveChapter,
  moveItem,
  moveRow,
  moveToChapter,
  normalizeChapters,
  removeFields,
  renameChapter,
} from '../lib/chapters';
import { APPROVAL_LABEL } from '../lib/labels';
import { requirePermission } from '../lib/session';
import { parseProtocolCode } from '../lib/protocolCode';
import { categoryRepo, DEFAULT_CATEGORIES, groupRepo, protocolRepo, templateRepo } from '../repository';
import { needsNewVersion, nextVersion } from '../lib/templateVersion';
import type {
  ApprovalMode,
  EvalRule,
  FieldDef,
  FieldType,
  MeasuringMode,
  PhotoMode,
  RuleKind,
  TableColumn,
  TableColumnKind,
  TableDef,
  Template,
  TemplateStatus,
  TemplateVersion,
  WorkGroup,
} from '../types';

const TYPE_LABEL: Record<FieldType, string> = {
  ok_nok: 'OK / NOK / N/A',
  number: 'Číslo (meranie)',
  text: 'Text',
  multiline: 'Viacriadkový text',
  single_choice: 'Výber z možností',
  date: 'Dátum',
  time: 'Čas',
  datetime: 'Dátum a čas',
  binary: 'Stav 0/1',
  ndt: 'Defektoskopia (NDT)',
  table_row: 'Riadok tabuľky',
  info: 'Informačný blok (pokyny, upozornenia)',
};
const COLUMN_KIND_SHORT: Record<TableColumnKind, string> = {
  fixed: 'pevný',
  image: 'obrázok',
  number: 'číslo',
  ok_nok: 'OK/NOK',
  binary: '0/1',
  text: 'text',
  date: 'dátum',
};
const COLUMN_KIND_LABEL: Record<TableColumnKind, string> = {
  fixed: 'Pevný text (zo šablóny)',
  image: 'Obrázok / piktogram',
  number: 'Číslo (meranie)',
  ok_nok: 'OK / NOK (vyhovuje)',
  binary: 'Stav 0/1 (napr. svieti/nesvieti)',
  text: 'Text (napr. výrobné číslo)',
  date: 'Dátum',
};
const RULE_LABEL: [RuleKind, string][] = [
  ['none', 'Bez automatického vyhodnotenia'],
  ['range', 'Rozsah od – do'],
  ['tolerance', 'Cieľ s toleranciou'],
  ['gte', 'Viac alebo rovné (≥)'],
  ['gt', 'Viac ako (>)'],
  ['lte', 'Menej alebo rovné (≤)'],
  ['lt', 'Menej ako (<)'],
  ['eq', 'Presne (=)'],
  ['manual', 'Ručné vyhodnotenie'],
];

function NumberInput({ label, value, onChange }: { label: string; value?: number; onChange: (v: number | undefined) => void }) {
  const [text, setText] = useState(value === undefined ? '' : formatNumber(value));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    const parsed = parseDecimal(text);
    if (parsed !== value && !(parsed === null && value === undefined)) setText(value === undefined ? '' : formatNumber(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <label>
      {label}
      <input
        inputMode="decimal"
        value={text}
        aria-invalid={invalid || undefined}
        onChange={(e) => {
          setText(e.target.value);
          const n = parseDecimal(e.target.value);
          setInvalid(n === null);
          if (n !== null) onChange(n);
        }}
      />
      {invalid && <small className="required">Zadajte číslo</small>}
    </label>
  );
}

function RuleEditor({ f, patch }: { f: FieldDef; patch: (p: Partial<FieldDef>) => void }) {
  const r: EvalRule = f.rule || { kind: 'none' };
  const set = (p: Partial<EvalRule>) => patch({ rule: { ...r, ...p } });
  const k = r.kind;
  return (
    <div className="numberRule">
      <label>
        Jednotka
        <input value={f.unit || ''} placeholder="napr. mm, Ω, MΩ, V, bar" onChange={(e) => patch({ unit: e.target.value || undefined })} />
      </label>
      <label>
        Podmienka
        <select value={k} onChange={(e) => patch({ rule: { kind: e.target.value as RuleKind } })}>
          {RULE_LABEL.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
          {(k === 'min' || k === 'max') && <option value={k}>{k === 'min' ? 'Minimum (≥)' : 'Maximum (≤)'}</option>}
        </select>
      </label>
      {(k === 'range' || k === 'gte' || k === 'gt' || k === 'min') && (
        <NumberInput label={k === 'range' ? 'Minimum' : 'Hraničná hodnota'} value={r.min} onChange={(v) => set({ min: v })} />
      )}
      {(k === 'range' || k === 'lte' || k === 'lt' || k === 'max') && (
        <NumberInput label={k === 'range' ? 'Maximum' : 'Hraničná hodnota'} value={r.max} onChange={(v) => set({ max: v })} />
      )}
      {(k === 'eq' || k === 'tolerance') && (
        <NumberInput label={k === 'eq' ? 'Požadovaná hodnota' : 'Cieľová hodnota'} value={r.target} onChange={(v) => set({ target: v })} />
      )}
      {k === 'tolerance' && (
        <>
          <NumberInput label="Mínusová tolerancia" value={r.minus} onChange={(v) => set({ minus: v === undefined ? undefined : Math.abs(v) })} />
          <NumberInput label="Plusová tolerancia" value={r.plus} onChange={(v) => set({ plus: v === undefined ? undefined : Math.abs(v) })} />
        </>
      )}
      <div className="rulePreview">{ruleText(f) || 'Predpis sa nebude automaticky vyhodnocovať.'}</div>
    </div>
  );
}

const splitOptions = (v: string) =>
  v
    .split(/[|\n]/)
    .map((x) => x.trim())
    .filter(Boolean);

function OptionsInput({ label, value, onChange, placeholder }: { label: string; value?: string[]; onChange: (v: string[] | undefined) => void; placeholder?: string }) {
  const [text, setText] = useState((value || []).join(' | '));
  return (
    <label className="wide">
      {label}
      <input
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          setText(e.target.value);
          const list = splitOptions(e.target.value);
          onChange(list.length ? list : undefined);
        }}
      />
      <small>Možnosti oddeľte znakom |</small>
    </label>
  );
}

function ColumnEditor({ c, set, remove, move, first, last }: { c: TableColumn; set: (p: Partial<TableColumn>) => void; remove: () => void; move: (d: -1 | 1) => void; first: boolean; last: boolean }) {
  const pseudo: FieldDef = { id: c.id, section: '', label: c.label, type: 'number', rule: c.rule, unit: c.unit };
  return (
    <div className="columnRow">
      <label>
        Názov stĺpca
        <input value={c.label} onChange={(e) => set({ label: e.target.value })} />
      </label>
      <label>
        Druh
        <select value={c.kind} onChange={(e) => set({ kind: e.target.value as TableColumnKind })}>
          {(Object.keys(COLUMN_KIND_LABEL) as TableColumnKind[]).map((k) => (
            <option key={k} value={k}>
              {COLUMN_KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      {c.kind === 'number' && <RuleEditor f={pseudo} patch={(p) => set({ rule: p.rule ?? c.rule, unit: 'unit' in p ? p.unit : c.unit })} />}
      {c.kind === 'binary' && (
        <>
          <label>
            Význam 1
            <input value={c.oneMeaning || ''} placeholder="napr. svieti" onChange={(e) => set({ oneMeaning: e.target.value || undefined })} />
          </label>
          <label>
            Význam 0
            <input value={c.zeroMeaning || ''} placeholder="napr. nesvieti" onChange={(e) => set({ zeroMeaning: e.target.value || undefined })} />
          </label>
          <label>
            Očakávaný stav
            <select
              value={c.expectedBinary === undefined ? '' : String(c.expectedBinary)}
              onChange={(e) => set({ expectedBinary: e.target.value === '' ? undefined : (Number(e.target.value) as 0 | 1) })}
            >
              <option value="">Bez vyhodnotenia (len záznam)</option>
              <option value="1">1{c.oneMeaning ? ` – ${c.oneMeaning}` : ''}</option>
              <option value="0">0{c.zeroMeaning ? ` – ${c.zeroMeaning}` : ''}</option>
            </select>
          </label>
        </>
      )}
      <div className="editorActions">
        <button type="button" className="secondary small" disabled={first} onClick={() => move(-1)} aria-label="Stĺpec doľava">
          ←
        </button>
        <button type="button" className="secondary small" disabled={last} onClick={() => move(1)} aria-label="Stĺpec doprava">
          →
        </button>
        <button type="button" className="danger small" onClick={remove}>
          Odstrániť stĺpec
        </button>
      </div>
    </div>
  );
}

type ItemControls = {
  up?: () => void;
  down?: () => void;
  chapters: string[];
  moveTo: (chapter: string) => void;
  remove: () => void;
};

/** Presun bodu alebo tabuľky do inej kapitoly (zobrazí sa len pri viacerých kapitolách). */
function MoveToChapter({ current, ctl }: { current: string; ctl: ItemControls }) {
  const others = ctl.chapters.filter((c) => c !== current);
  if (!others.length) return null;
  return (
    <select className="moveTo" value="" aria-label="Presunúť do inej kapitoly" onChange={(e) => e.target.value && ctl.moveTo(e.target.value)}>
      <option value="">Presunúť do kapitoly…</option>
      {others.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
    </select>
  );
}

/** Názov kapitoly – uloží sa po opustení poľa alebo Enter (počas písania sa kapitola nepremenúva). */
/** Skupiny, ktorým možno prideliť body: hlavná + ďalšie skupiny z hlavičky. */
function pointGroupChoices(t: Template, groups: WorkGroup[]) {
  const ids = [t.groupId, ...(t.extraGroupIds || [])].filter((x): x is string => !!x);
  return ids.map((id) => ({ id, name: groups.find((g) => g.id === id)?.name || id, main: id === t.groupId }));
}

/** Výber pracovnej skupiny bodu (prázdne = hlavná skupina). „mixed“ = body sa líšia. */
function GroupSelect({
  t,
  groups,
  value,
  onChange,
  label = 'Skupina',
}: {
  t: Template;
  groups: WorkGroup[];
  value: string | undefined | 'mixed';
  onChange: (groupId: string | undefined) => void;
  label?: string;
}) {
  const choices = pointGroupChoices(t, groups);
  if (!t.extraGroupIds?.length || choices.length < 2) return null;
  const current = value === 'mixed' ? 'mixed' : value && value !== t.groupId ? value : t.groupId || '';
  return (
    <label className="inlineLabel groupSelect" title="Bod vypĺňa a vidí ako editovateľný len pracovník tejto skupiny">
      {label}
      <select value={current} onChange={(e) => e.target.value !== 'mixed' && onChange(e.target.value === t.groupId ? undefined : e.target.value)}>
        {current === 'mixed' && <option value="mixed">rôzne</option>}
        {choices.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
            {c.main ? ' (hlavná)' : ''}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Spoločná skupina bodov (undefined = hlavná), „mixed“ ak sa líšia. */
function commonGroup(fields: FieldDef[], t: Template): string | undefined | 'mixed' {
  const ids = [...new Set(fields.filter((f) => f.type !== 'info').map((f) => f.groupId || t.groupId || ''))];
  return ids.length > 1 ? 'mixed' : ids[0] || undefined;
}

function ChapterName({ name, onCommit }: { name: string; onCommit: (v: string) => boolean }) {
  const [draft, setDraft] = useState(name);
  useEffect(() => setDraft(name), [name]);
  const commit = () => {
    if (!onCommit(draft)) setDraft(name);
  };
  return (
    <label className="chapterNameInput">
      Názov kapitoly
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
    </label>
  );
}

function NewChapter({ existing, onAdd }: { existing: string[]; onAdd: (name: string) => void }) {
  const [name, setName] = useState('');
  const trimmed = name.trim();
  const duplicate = existing.includes(trimmed);
  const add = () => {
    if (!trimmed || duplicate) return;
    onAdd(trimmed);
    setName('');
  };
  return (
    <section className="editorCard newChapter">
      <label>
        Nová kapitola
        <input
          value={name}
          placeholder="napr. Kabína strojvodcu"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') add();
          }}
        />
      </label>
      <button type="button" onClick={add} disabled={!trimmed || duplicate}>
        + Pridať kapitolu
      </button>
      {duplicate && <small className="required">Kapitola s týmto názvom už existuje.</small>}
    </section>
  );
}

/** Tabuľka v kapitole: nadpis, stĺpce, spoločné nastavenia riadkov a riadky s pevnými hodnotami. */
function TableGroupEditor({
  t,
  setT,
  tableId,
  rows,
  ctl,
  addImage,
  newRow,
  groups,
}: {
  t: Template;
  setT: (t: Template) => void;
  tableId: string;
  rows: FieldDef[];
  ctl: ItemControls;
  groups: WorkGroup[];
  addImage: (fieldId: string, files: FileList | null) => void;
  newRow: () => FieldDef;
}) {
  const table = (t.tables || []).find((x) => x.id === tableId);
  if (!table) return <div className="error">Tabuľka riadkov chýba v šablóne.</div>;
  const tables = t.tables || [];
  const setTable = (p: Partial<TableDef>) => setT({ ...t, tables: tables.map((x) => (x.id === table.id ? { ...x, ...p } : x)) });
  const setCol = (cid: string, p: Partial<TableColumn>) => setTable({ columns: table.columns.map((c) => (c.id === cid ? { ...c, ...p } : c)) });
  const fixedCols = table.columns.filter((c) => c.kind === 'fixed' || c.kind === 'image');
  const rowIds = rows.map((r) => r.id);
  const patchRow = (id: string, p: Partial<FieldDef>) => setT({ ...t, fields: t.fields.map((f) => (f.id === id ? { ...f, ...p } : f)) });
  const patchAll = (p: Partial<FieldDef>) => setT({ ...t, fields: t.fields.map((f) => (rowIds.includes(f.id) ? { ...f, ...p } : f)) });
  const first = rows[0];
  const infoTable = isInfoTable(table);
  const multiGroup = (t.extraGroupIds?.length || 0) > 0;
  return (
    <section className="editorCard tableEditor">
      <div className="tableEditorHead">
        <label className="wide">
          Nadpis tabuľky
          <input value={table.title} onChange={(e) => setTable({ title: e.target.value })} />
        </label>
        <div className="editorActions">
          <button type="button" className="secondary" disabled={!ctl.up} onClick={ctl.up} aria-label="Tabuľku vyššie">
            ↑
          </button>
          <button type="button" className="secondary" disabled={!ctl.down} onClick={ctl.down} aria-label="Tabuľku nižšie">
            ↓
          </button>
          <MoveToChapter current={first.section} ctl={ctl} />
          <button
            type="button"
            className="danger"
            onClick={() => {
              if (window.confirm(`Odstrániť tabuľku „${table.title}“ aj s ${rows.length} riadkami?`)) ctl.remove();
            }}
          >
            Odstrániť tabuľku
          </button>
        </div>
      </div>

      <details className="columnsBox">
        <summary>
          Stĺpce tabuľky ({table.columns.length}): {table.columns.map((c) => `${c.label} (${COLUMN_KIND_SHORT[c.kind]})`).join(' | ')}
        </summary>
        {table.columns.map((c, i) => (
          <ColumnEditor
            key={c.id}
            c={c}
            first={i === 0}
            last={i === table.columns.length - 1}
            set={(p) => setCol(c.id, p)}
            remove={() => setTable({ columns: table.columns.filter((x) => x.id !== c.id) })}
            move={(d) => {
              const cols = [...table.columns];
              const [x] = cols.splice(i, 1);
              cols.splice(i + d, 0, x);
              setTable({ columns: cols });
            }}
          />
        ))}
        <button type="button" className="secondary small" onClick={() => setTable({ columns: [...table.columns, { id: uid(), label: 'Nový stĺpec', kind: 'fixed' }] })}>
          + Pridať stĺpec
        </button>
      </details>

      {infoTable ? (
        <p className="subjectLine">
          <b>Informačná tabuľka</b> – má len pevné stĺpce, pracovník v nej nič nevypĺňa (napr. nastavovacie hodnoty). Ak sa má niečo vyplniť,
          zmeňte druh stĺpca v „Stĺpce tabuľky“ (napr. na Číslo alebo OK/NOK).
        </p>
      ) : (
      <>
      {isRecordTable(table) && (
        <p className="subjectLine">
          <b>Evidenčná tabuľka</b> – pracovník zapisuje údaje (text, dátum, číslo), nič sa nevyhodnocuje, preto nemá stĺpec Výsledok.
          Pri povinných riadkoch musia byť vyplnené všetky vypĺňané stĺpce. Na vyhodnotenie pridajte stĺpec OK/NOK alebo číslo s pravidlom.
        </p>
      )}
      <div className="checkRow rowSettings">
        <span>Všetky riadky:</span>
        <GroupSelect t={t} groups={groups} value={commonGroup(rows, t)} onChange={(g) => patchAll({ groupId: g })} />
        <label className="check">
          <input type="checkbox" checked={!!first.required} onChange={(e) => patchAll({ required: e.target.checked })} />
          Povinné
        </label>
        <label className="check">
          <input type="checkbox" checked={!!first.allowNA} onChange={(e) => patchAll({ allowNA: e.target.checked })} />
          Povoliť N/A
        </label>
        <label>
          Fotografia
          <select value={first.photoMode || 'optional'} onChange={(e) => patchAll({ photoMode: e.target.value as PhotoMode })}>
            <option value="optional">Nepovinná</option>
            <option value="always">Povinná vždy</option>
            <option value="on_fail">Povinná pri NOK</option>
          </select>
        </label>
        {first.photoMode && first.photoMode !== 'optional' && (
          <label>
            Min. počet
            <input
              type="number"
              min={1}
              value={Math.max(1, first.minPhotos || 0)}
              onChange={(e) => patchAll({ minPhotos: Math.max(1, Math.floor(Number(e.target.value) || 1)) })}
            />
          </label>
        )}
      </div>
      </>
      )}

      <div className="tableScroll">
        <table className="rowsTable">
          <thead>
            <tr>
              <th>#</th>
              {fixedCols.map((c) => (
                <th key={c.id}>{c.label}</th>
              ))}
              <th>Názov riadku v reportoch (nepovinný)</th>
              {multiGroup && <th>Skupina</th>}
              {t.header.approval === 'points' && <th title="Kontrolný bod TK – kontrolór musí riadok potvrdiť">TK</th>}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, ri) => (
              <tr key={r.id}>
                <td>{ri + 1}</td>
                {fixedCols.map((c) => (
                  <td key={c.id}>
                    {c.kind === 'image' ? (
                      r.referenceImages?.[0] ? (
                        <span className="rowImage">
                          <img src={r.referenceImages[0].dataUrl} alt={c.label} />
                          <button type="button" className="linkButton" aria-label="Odstrániť obrázok" onClick={() => patchRow(r.id, { referenceImages: [] })}>
                            ×
                          </button>
                        </span>
                      ) : (
                        <label className="upload small">
                          Obrázok
                          <input hidden type="file" accept="image/*" onChange={(e) => addImage(r.id, e.target.files)} />
                        </label>
                      )
                    ) : (
                      // Viacriadkový text bunky (Enter = nový riadok, ako vo Worde)
                      <textarea
                        className="cellText"
                        rows={Math.min(4, (r.cells?.[c.id] || '').split('\n').length)}
                        value={r.cells?.[c.id] || ''}
                        onChange={(e) => patchRow(r.id, { cells: { ...r.cells, [c.id]: e.target.value } })}
                      />
                    )}
                  </td>
                ))}
                <td>
                  <input value={r.label} placeholder="automaticky z hodnôt" onChange={(e) => patchRow(r.id, { label: e.target.value })} />
                </td>
                {multiGroup && (
                  <td>
                    <GroupSelect t={t} groups={groups} label="" value={r.groupId} onChange={(g) => patchRow(r.id, { groupId: g })} />
                  </td>
                )}
                {t.header.approval === 'points' && (
                  <td className="tkToggle">
                    <input
                      type="checkbox"
                      aria-label="Kontrolný bod TK"
                      checked={!!r.inspectionPoint}
                      onChange={(e) => patchRow(r.id, { inspectionPoint: e.target.checked || undefined })}
                    />
                  </td>
                )}
                <td className="rowActions">
                  <button type="button" className="secondary small" disabled={ri === 0} onClick={() => setT(moveRow(t, r.id, -1))} aria-label="Riadok vyššie">
                    ↑
                  </button>
                  <button
                    type="button"
                    className="secondary small"
                    disabled={ri === rows.length - 1}
                    onClick={() => setT(moveRow(t, r.id, 1))}
                    aria-label="Riadok nižšie"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="danger small"
                    disabled={rows.length === 1}
                    title={rows.length === 1 ? 'Posledný riadok – odstráňte celú tabuľku' : undefined}
                    onClick={() => setT({ ...t, fields: t.fields.filter((f) => f.id !== r.id) })}
                    aria-label="Odstrániť riadok"
                  >
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="secondary small" onClick={() => setT(insertFields(t, first.section, [newRow()], rows[rows.length - 1].id))}>
        + Riadok tabuľky
      </button>
    </section>
  );
}

function blankTemplate(): Template {
  return {
    id: uid(),
    code: '',
    name: '',
    vehicleSeries: '',
    version: '1',
    status: 'draft',
    description: '',
    updatedAt: now(),
    header: {
      subjectType: 'single_vehicle',
      measuringMode: 'hidden',
      vehicleSlots: [singleVehicleSlot('Vozidlo')],
      templateEffectiveDate: new Date().toISOString().slice(0, 10),
    },
    fields: [],
    sectionImages: {},
  };
}

/** História verzií šablóny: súčasná + uložené predchádzajúce, s náhľadom a obnovením. */
function VersionHistory({
  templateId,
  current,
  preview,
  restore,
  close,
}: {
  templateId: string;
  current: Template | undefined;
  preview: (t: Template) => void;
  restore: (v: TemplateVersion) => void;
  close: () => void;
}) {
  const list = useAsync(() => templateRepo.versions(templateId), [templateId]);
  const when = (x?: string) => (x ? new Date(x).toLocaleDateString('sk-SK') : '—');
  // Dátum účinnosti je „RRRR-MM-DD“ (alebo text z importu) – zobraziť po slovensky.
  const day = (x?: string) => (x && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x.split('-').reverse().map(Number).join('. ') : x || '');
  return (
    <div className="previewOverlay assignOverlay" role="dialog" aria-modal="true" aria-label="História verzií">
      <div className="assignDialog versionDialog">
        <h2>História verzií</h2>
        <ErrorBox message={list.error} />
        <table className="assignTable">
          <thead>
            <tr>
              <th>Verzia</th>
              <th>Uložil</th>
              <th>Platila</th>
              <th>Zmena</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {current && (
              <tr>
                <td>
                  <b>{current.version}</b> <small className="catTag">súčasná</small>
                </td>
                <td>{current.updatedBy || '—'}</td>
                <td>od {day(current.header.templateEffectiveDate) || when(current.updatedAt)}</td>
                <td>{current.changeNote || '—'}</td>
                <td />
              </tr>
            )}
            {(list.data || []).map((v) => (
              <tr key={v.id}>
                <td>
                  <b>{v.version}</b>
                </td>
                <td>{v.savedBy || '—'}</td>
                <td>
                  od {day(v.template.header?.templateEffectiveDate) || when(v.savedAt)} do {when(v.replacedAt)}
                </td>
                <td>{v.changeNote || '—'}</td>
                <td className="rowActions">
                  <button type="button" className="secondary small" onClick={() => preview(v.template)}>
                    Náhľad
                  </button>{' '}
                  <button type="button" className="secondary small" onClick={() => restore(v)}>
                    Obnoviť
                  </button>
                </td>
              </tr>
            ))}
            {!list.loading && !list.data?.length && (
              <tr>
                <td colSpan={5}>
                  <small>Staršie verzie zatiaľ nie sú. História sa začne ukladať pri prvej zmene aktívneho protokolu.</small>
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <div className="toolbar">
          <button type="button" onClick={close}>
            Zavrieť
          </button>
        </div>
      </div>
    </div>
  );
}

export function TemplateEditor() {
  const { id } = useParams();
  const n = useNavigate();
  const loaded = useAsync(() => (id ? templateRepo.get(id) : Promise.resolve(blankTemplate())), [id]);
  const [t, setT] = useState<Template>();
  const action = useAction();
  const groups = useAsync(() => groupRepo.list(), []);
  const catalog = useCatalog();
  const cats = useAsync(() => categoryRepo.list(), []);
  const [preview, setPreview] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [versionPreview, setVersionPreview] = useState<Template>();
  const [restoredFrom, setRestoredFrom] = useState<string>();
  useEffect(() => {
    if (loaded.data) setT(loaded.data);
  }, [loaded.data]);

  if (loaded.loading || (loaded.data && !t))
    return (
      <Shell title="Editor protokolu">
        <Notice>Načítavam editor…</Notice>
      </Shell>
    );
  if (loaded.error)
    return (
      <Shell title="Editor protokolu">
        <ErrorBox message={loaded.error} />
      </Shell>
    );
  if (!t)
    return (
      <Shell title="Editor protokolu">
        <NotFound what="Protokol" back="/templates" backLabel="Späť na správu protokolov" />
      </Shell>
    );

  const wasActive = loaded.data?.status === 'active';
  const unit = t.vehicleSeries === 'UNIT';
  const patch = (fid: string, p: Partial<FieldDef>) => setT({ ...t, fields: t.fields.map((f) => (f.id === fid ? { ...f, ...p } : f)) });
  const slots = unit ? (t.header.vehicleSlots.length > 1 ? t.header.vehicleSlots : defaultUnitSlots()) : t.header.vehicleSlots;

  const addSectionImage = (section: string, files: FileList | null) =>
    action.run(async () => {
      const file = files?.[0];
      if (!file) return;
      const dataUrl = await compressToDataUrl(file);
      setT((cur) =>
        cur && {
          ...cur,
          sectionImages: { ...(cur.sectionImages || {}), [section]: [...(cur.sectionImages?.[section] || []), { id: uid(), name: file.name, dataUrl, caption: '' }] },
        },
      );
    });
  const addFieldImage = (fid: string, files: FileList | null) =>
    action.run(async () => {
      const file = files?.[0];
      if (!file) return;
      const dataUrl = await compressToDataUrl(file);
      setT((cur) =>
        cur && {
          ...cur,
          fields: cur.fields.map((f) =>
            f.id === fid ? { ...f, referenceImages: [...(f.referenceImages || []), { id: uid(), name: file.name, dataUrl, caption: '' }] } : f,
          ),
        },
      );
    });

  const changeType = (f: FieldDef, type: FieldType) =>
    patch(f.id, {
      type,
      tableId: type === 'table_row' ? f.tableId || t.tables?.[0]?.id : undefined,
      required: type === 'info' ? false : f.required,
      rule: type === 'number' ? f.rule || { kind: 'none' } : undefined,
      options: type === 'single_choice' || type === 'ndt' ? f.options : undefined,
      nokOptions: type === 'single_choice' ? f.nokOptions : undefined,
      allowNA: type === 'ok_nok' ? (f.allowNA ?? true) : f.allowNA,
    });

  /** Šablóna tak, ako sa uloží (doplnené vozidlá a rozsah bodov podľa príslušnosti). */
  const prepare = (): Template => ({
    ...normalizeChapters(t),
    header: {
      ...t.header,
      subjectType: unit ? 'vehicle_unit' : 'single_vehicle',
      vehicleSlots: unit ? slots : [singleVehicleSlot(t.vehicleSeries === 'ALL' || !t.vehicleSeries ? 'Vozidlo' : t.vehicleSeries)],
    },
    fields: normalizeChapters(t).fields.map((f) => ({
      ...f,
      scope: unit ? f.scope : 'inspection',
      // Skupina bodu len z ďalších skupín hlavičky (hlavná = prázdne); kód profesie sa už nepoužíva.
      groupId: f.groupId && f.groupId !== t.groupId && t.extraGroupIds?.includes(f.groupId) ? f.groupId : undefined,
      profession: undefined,
    })),
  });

  const save = () =>
    action.run(async () => {
      let prepared = prepare();
      const user = requirePermission('template.manage');
      const problems = validateTemplate(prepared);
      if (problems.length) throw new Error(problems.slice(0, 10).join('\n') + (problems.length > 10 ? `\n… a ďalších ${problems.length - 10}.` : ''));
      const stored = id ? loaded.data : undefined;
      // Zmena aktívneho protokolu = nová verzia (1, 2, 3…), povinná poznámka, platí odo dňa uloženia, stará do histórie.
      if (stored && needsNewVersion(stored, prepared)) {
        const version = nextVersion(stored.version);
        const note = (
          window.prompt(
            `Ukladáte zmenu aktívneho protokolu – vznikne verzia ${version} (doterajšia ${stored.version} sa uloží do histórie).\n\nČo sa zmenilo? (povinné)`,
            restoredFrom ? `Obnovená verzia ${restoredFrom}` : '',
          ) || ''
        ).trim();
        if (!note) throw new Error('Bez poznámky k zmene sa nová verzia neuloží. Zmeny ostali v editore.');
        prepared = { ...prepared, version, changeNote: note, header: { ...prepared.header, templateEffectiveDate: now().slice(0, 10) } };
        const saved = await templateRepo.saveNewVersion(stored, prepared, user.name);
        // Nezačaté protokoly v súpravách môžu prejsť na novú verziu (rozpracované ostávajú na starej).
        const pending = await templateRepo.unstartedProtocols(saved.id);
        if (
          pending.length &&
          window.confirm(
            `${pending.length} nezačatých protokolov v súpravách používa staršiu verziu tohto protokolu.\n\nPrejsť na verziu ${version}? Pridelenie, čísla a výberová kontrola ostanú. Rozpracované a uzatvorené protokoly ostávajú na svojej verzii.`,
          )
        ) {
          const moved = await protocolRepo.upgradeTemplate(pending, saved, user.name);
          window.alert(`Na verziu ${version} prešlo ${moved} z ${pending.length} protokolov.`);
        }
      } else await templateRepo.save(prepared, user.name);
      n('/templates');
    });

  /** Karta jedného bodu (alebo informačného bloku) v kapitole. */
  const fieldCard = (f: FieldDef, ctl: ItemControls) => (
        <section className="editorCard" key={f.id}>
          <div className="editGrid">
            <label>
              {f.type === 'info' ? 'Nadpis (nepovinný)' : f.type === 'table_row' ? 'Názov riadku (nepovinný)' : 'Názov bodu'}
              <input value={f.label} onChange={(e) => patch(f.id, { label: e.target.value })} />
            </label>
            <label>
              Typ
              <select value={f.type} onChange={(e) => changeType(f, e.target.value as FieldType)}>
                {(Object.keys(TYPE_LABEL) as FieldType[]).filter((x) => x !== 'table_row' || f.type === 'table_row').map((x) => (
                  <option key={x} value={x}>
                    {TYPE_LABEL[x]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Číslo bodu
              <input value={f.displayNumber || ''} onChange={(e) => patch(f.id, { displayNumber: e.target.value || undefined })} />
            </label>
            {f.type === 'info' ? (
              <label className="wide">
                Text pokynov
                <textarea rows={5} value={f.help || ''} onChange={(e) => patch(f.id, { help: e.target.value || undefined })} />
                <small>Odrážku začnite „- “, tučné písmo zapíšte ako **text**, prázdny riadok oddelí odsek.</small>
              </label>
            ) : (
              <label className="wideField">
                Pomocný text
                <input value={f.help || ''} onChange={(e) => patch(f.id, { help: e.target.value || undefined })} />
              </label>
            )}
            {f.type === 'table_row' && (
              <>
                <label>
                  Tabuľka
                  <select value={f.tableId || ''} onChange={(e) => patch(f.id, { tableId: e.target.value || undefined })}>
                    <option value="">Vyberte tabuľku</option>
                    {(t.tables || []).map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.title}
                      </option>
                    ))}
                  </select>
                </label>
                {(t.tables || [])
                  .find((x) => x.id === f.tableId)
                  ?.columns.filter((c) => c.kind === 'fixed' || c.kind === 'image')
                  .map((c) => (
                    <label key={c.id}>
                      {c.label}
                      {c.kind === 'image' ? ' (text, ak nie je obrázok)' : ''}
                      <input value={f.cells?.[c.id] || ''} onChange={(e) => patch(f.id, { cells: { ...f.cells, [c.id]: e.target.value } })} />
                    </label>
                  ))}
              </>
            )}
            {f.type !== 'info' && (
            <>
            <div className="checkRow">
              <label className="check">
                <input type="checkbox" checked={!!f.required} onChange={(e) => patch(f.id, { required: e.target.checked })} />
                Povinný
              </label>
              <label className="check">
                <input type="checkbox" checked={!!f.allowNA} onChange={(e) => patch(f.id, { allowNA: e.target.checked })} />
                Povoliť N/A
              </label>
              {t.header.approval === 'points' && (
                <label className="check tkCheck">
                  <input type="checkbox" checked={!!f.inspectionPoint} onChange={(e) => patch(f.id, { inspectionPoint: e.target.checked || undefined })} />
                  Kontrolný bod TK
                </label>
              )}
              <GroupSelect t={t} groups={groups.data || []} value={f.groupId} onChange={(g) => patch(f.id, { groupId: g })} />
            </div>

            {f.type === 'number' && <RuleEditor f={f} patch={(p) => patch(f.id, p)} />}
            {f.type === 'single_choice' && (
              <>
                <OptionsInput
                  label="Možnosti výberu"
                  value={f.options}
                  placeholder="Vyhovel | Nevyhovel"
                  onChange={(options) => patch(f.id, { options, nokOptions: f.nokOptions?.filter((x) => options?.includes(x)) })}
                />
                {!!f.options?.length && (
                  <div className="checkSet nokOptions" title="Zvolená NOK možnosť sa vyhodnotí ako NOK (popis, fotka, report nezhôd)">
                    <span>Znamená NOK:</span>
                    {f.options.map((o) => (
                      <label className="check" key={o}>
                        <input
                          type="checkbox"
                          checked={!!f.nokOptions?.includes(o)}
                          onChange={(e) => {
                            const next = e.target.checked ? [...(f.nokOptions || []), o] : (f.nokOptions || []).filter((x) => x !== o);
                            patch(f.id, { nokOptions: next.length ? next : undefined });
                          }}
                        />
                        {o}
                      </label>
                    ))}
                  </div>
                )}
              </>
            )}
            {f.type === 'ndt' && (
              <>
                <OptionsInput
                  label="Metódy NDT"
                  value={f.options}
                  placeholder={DEFAULT_NDT_METHODS.join(' | ')}
                  onChange={(options) => patch(f.id, { options })}
                />
                <label>
                  Predvolená metóda
                  <select value={f.defaultMethod || ''} onChange={(e) => patch(f.id, { defaultMethod: e.target.value || undefined })}>
                    <option value="">Prvá v zozname</option>
                    {(f.options?.length ? f.options : DEFAULT_NDT_METHODS).map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                </label>
              </>
            )}
            {f.type === 'binary' && (
              <>
                <label>
                  Očakávaný stav
                  <select
                    value={f.expectedBinary === undefined ? '' : String(f.expectedBinary)}
                    onChange={(e) => patch(f.id, { expectedBinary: e.target.value === '' ? undefined : (Number(e.target.value) as 0 | 1) })}
                  >
                    <option value="">Bez vyhodnotenia</option>
                    <option value="0">0</option>
                    <option value="1">1</option>
                  </select>
                </label>
                <label>
                  Význam stavu 0
                  <input value={f.zeroMeaning || ''} onChange={(e) => patch(f.id, { zeroMeaning: e.target.value || undefined })} />
                </label>
                <label>
                  Význam stavu 1
                  <input value={f.oneMeaning || ''} onChange={(e) => patch(f.id, { oneMeaning: e.target.value || undefined })} />
                </label>
              </>
            )}
            {f.type !== 'table_row' && (
            <label>
              {f.type === 'ndt' ? 'Počet kusov' : 'Počet opakovaní'}
              <input
                type="number"
                min={1}
                max={100}
                value={f.quantity ?? 1}
                onChange={(e) => patch(f.id, { quantity: e.target.value === '' ? undefined : Math.floor(Number(e.target.value)) })}
              />
            </label>
            )}
            {unit && (
              <label>
                Rozsah
                <select value={f.scope || 'inspection'} onChange={(e) => patch(f.id, { scope: e.target.value as FieldDef['scope'] })}>
                  <option value="inspection">Celý protokol</option>
                  <option value="all_vehicles">Každé vozidlo zvlášť</option>
                  <option value="selected_vehicles">Vybrané vozidlá</option>
                </select>
              </label>
            )}
            {unit && f.scope === 'selected_vehicles' && (
              <fieldset className="vehicleScope">
                <legend>Vybrané vozidlá</legend>
                {slots.map((slot) => (
                  <label className="check" key={slot.id}>
                    <input
                      type="checkbox"
                      checked={(f.vehicleSlotIds || []).includes(slot.id)}
                      onChange={(e) =>
                        patch(f.id, {
                          vehicleSlotIds: e.target.checked ? [...(f.vehicleSlotIds || []), slot.id] : (f.vehicleSlotIds || []).filter((x) => x !== slot.id),
                        })
                      }
                    />
                    {slot.label}
                  </label>
                ))}
              </fieldset>
            )}
            <label>
              Fotografia
              <select value={f.photoMode || 'optional'} onChange={(e) => patch(f.id, { photoMode: e.target.value as PhotoMode })}>
                <option value="optional">Nepovinná</option>
                <option value="always">Povinná vždy</option>
                <option value="on_fail">Povinná pri NOK</option>
              </select>
            </label>
            {f.photoMode && f.photoMode !== 'optional' && (
              <label>
                Min. počet fotografií
                <input
                  type="number"
                  min={1}
                  value={Math.max(1, f.minPhotos || 0)}
                  onChange={(e) => patch(f.id, { minPhotos: Math.max(1, Math.floor(Number(e.target.value) || 1)) })}
                />
              </label>
            )}
            </>
            )}
          </div>
          {!!f.referenceImages?.length && (
            <div className="refs">
              {f.referenceImages.map((img) => (
                <figure key={img.id}>
                  <img src={img.dataUrl} alt={img.caption || img.name} />
                  <button
                    type="button"
                    className="danger small"
                    onClick={() => patch(f.id, { referenceImages: f.referenceImages!.filter((x) => x.id !== img.id) })}
                  >
                    Odstrániť
                  </button>
                </figure>
              ))}
            </div>
          )}
          <div className="editorActions">
            <button type="button" className="secondary" disabled={!ctl.up} aria-label="Posunúť vyššie" onClick={ctl.up}>
              ↑
            </button>
            <button type="button" className="secondary" disabled={!ctl.down} aria-label="Posunúť nižšie" onClick={ctl.down}>
              ↓
            </button>
            <MoveToChapter current={f.section} ctl={ctl} />
            <label className="upload">
              Referenčný obrázok
              <input hidden type="file" accept="image/*" onChange={(e) => addFieldImage(f.id, e.target.files)} />
            </label>
            <button
              type="button"
              className="danger"
              onClick={() => {
                if (window.confirm(`Zmazať ${f.type === 'info' ? 'informačný blok' : `bod „${f.label}“`}?`)) setT(removeFields(t, [f.id]));
              }}
            >
              Zmazať
            </button>
          </div>
        </section>
  );

  const chapters = chapterList(t);
  const newPoint = (chapter: string, type: FieldType): FieldDef => ({
    id: uid(),
    section: chapter,
    label: type === 'info' ? '' : 'Nový bod',
    help: type === 'info' ? 'Text pokynov' : undefined,
    type,
    required: type !== 'info',
    allowNA: type === 'ok_nok',
    photoMode: 'on_fail',
    minPhotos: 1,
    scope: 'inspection',
    referenceImages: [],
  });
  const addTable = (chapter: string) => {
    const table: TableDef = {
      id: uid(),
      title: 'Nová tabuľka',
      columns: [
        { id: uid(), label: 'Spínač', kind: 'fixed' },
        { id: uid(), label: 'Poloha', kind: 'fixed' },
        { id: uid(), label: 'Vyhovuje', kind: 'ok_nok' },
      ],
    };
    const row: FieldDef = { ...newPoint(chapter, 'table_row'), label: '', tableId: table.id, cells: {}, allowNA: false };
    setT(insertFields({ ...t, tables: [...(t.tables || []), table] }, chapter, [row]));
  };
  const commitChapterName = (from: string, to: string) => {
    const name = to.trim();
    if (!name || name === from) return false;
    if (chapters.includes(name)) {
      action.setError(`Kapitola „${name}“ už existuje.`);
      return false;
    }
    setT(renameChapter(t, from, name));
    return true;
  };

  return (
    <Shell title="Editor protokolu">
      {wasActive && (
        <Notice>
          Protokol je aktívny. Uložením zmeny vznikne nová verzia {nextVersion(loaded.data?.version)} (poznámka k zmene je povinná),
          doterajšia sa uloží do histórie. Rozpracované protokoly ostávajú na svojej verzii, nezačaté môžete pri uložení prepnúť na novú.
        </Notice>
      )}
      <ErrorBox message={action.error} onClose={() => action.setError('')} />
      {restoredFrom && (
        <Notice>
          V editore je obsah verzie {restoredFrom} z histórie. Uložením vznikne nová verzia s týmto obsahom; Zrušiť = bez zmeny.
        </Notice>
      )}
      <div className="toolbar previewToolbar">
        {id && (
          <button type="button" className="secondary" onClick={() => setHistoryOpen(true)}>
            História verzií
          </button>
        )}
        <button type="button" className="secondary" onClick={() => setPreview(true)}>
          Náhľad protokolu
        </button>
      </div>
      {t.updatedBy && (
        <p className="subjectLine">
          Naposledy upravil {t.updatedBy}, {new Date(t.updatedAt).toLocaleString('sk-SK')}
        </p>
      )}
      <div className="form grid2">
        <label>
          Kód *
          <input
            value={t.code}
            onChange={(e) => {
              // Vozidlo podľa kódu (660.0 = HV6, .8 = HV5, .1 = VV5, .2 = VV6) – pri šablóne celej jednotky sa nemení.
              const info = parseProtocolCode(e.target.value);
              const vehicle = info?.vehicle && t.vehicleSeries !== 'UNIT' ? info.vehicle : t.vehicleSeries;
              setT({ ...t, code: e.target.value, vehicleSeries: vehicle });
            }}
          />
          {parseProtocolCode(t.code) && (
            <small className="codeHint">
              Podľa kódu: jednotka {parseProtocolCode(t.code)!.unit}
              {parseProtocolCode(t.code)!.vehicle ? `, vozidlo ${parseProtocolCode(t.code)!.vehicle}` : ''}
            </small>
          )}
        </label>
        <label>
          Názov *
          <input value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} />
        </label>
        <label>
          Príslušnosť šablóny
          <select value={t.vehicleSeries || ''} onChange={(e) => setT({ ...t, vehicleSeries: e.target.value })}>
            <option value="">Vyberte</option>
            {catalog.vehicleTypes.map((x) => (
              <option key={x.code} value={x.code}>
                {x.code}
                {x.name ? ` – ${x.name}` : ''}
              </option>
            ))}
            <option value="ALL">Všetky vozidlá</option>
            <option value="UNIT">Celá jednotka</option>
            {t.vehicleSeries && !['ALL', 'UNIT', ...catalog.vehicleTypes.map((x) => x.code)].includes(t.vehicleSeries) && <option>{t.vehicleSeries}</option>}
          </select>
        </label>
        <label title="Verzia sa zvyšuje automaticky pri uložení zmeny aktívneho protokolu">
          Verzia
          <input value={t.version} readOnly className="readOnly" />
          {t.changeNote && <small>Zmena: {t.changeNote}</small>}
        </label>
        <label>
          Dátum účinnosti
          <input type="date" value={t.header.templateEffectiveDate} onChange={(e) => setT({ ...t, header: { ...t.header, templateEffectiveDate: e.target.value } })} />
        </label>
        <label>
          Podnadpis v tlači
          <input
            value={t.header.subtitle || ''}
            placeholder="napr. Vstupný / výstupný protokol"
            onChange={(e) => setT({ ...t, header: { ...t.header, subtitle: e.target.value || undefined } })}
          />
        </label>
        <label>
          Meradlá
          <select
            value={t.header.measuringMode}
            onChange={(e) => setT({ ...t, header: { ...t.header, measuringMode: e.target.value as MeasuringMode } })}
          >
            <option value="hidden">Nepoužívajú sa</option>
            <option value="optional">Voliteľné</option>
            <option value="required">Povinné pred uzatvorením</option>
          </select>
        </label>
        <label>
          Pracovná skupina
          <select value={t.groupId || ''} onChange={(e) => setT({ ...t, groupId: e.target.value || undefined })}>
            <option value="">Bez skupiny (vidia všetci)</option>
            {(groups.data || [])
              .filter((g) => g.active || g.id === t.groupId)
              .map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
          </select>
        </label>
        <fieldset className="checkSet">
          <legend>Ďalšie skupiny, ktoré protokol vypĺňajú (body im priradíte v kapitolách – pole „Skupina“)</legend>
          {(groups.data || [])
            .filter((g) => g.id !== t.groupId && (g.active || t.extraGroupIds?.includes(g.id)))
            .map((g) => (
              <label className="check" key={g.id}>
                <input
                  type="checkbox"
                  checked={!!t.extraGroupIds?.includes(g.id)}
                  onChange={(e) => {
                    const next = e.target.checked ? [...(t.extraGroupIds || []), g.id] : (t.extraGroupIds || []).filter((x) => x !== g.id);
                    setT({ ...t, extraGroupIds: next.length ? next : undefined });
                  }}
                />
                {g.name}
              </label>
            ))}
          {!(groups.data || []).some((g) => g.id !== t.groupId) && <small>Žiadne ďalšie skupiny.</small>}
        </fieldset>
        <fieldset className="checkSet">
          <legend>Kategórie, v ktorých sa protokol používa</legend>
          {(cats.data || DEFAULT_CATEGORIES).map((c) => (
            <label className="check" key={c.name}>
              <input
                type="checkbox"
                checked={!!t.categories?.includes(c.name)}
                onChange={(e) => {
                  const next = e.target.checked ? [...(t.categories || []), c.name] : (t.categories || []).filter((x) => x !== c.name);
                  setT({ ...t, categories: next.length ? next : undefined });
                }}
              />
              {c.name}
            </label>
          ))}
          <small>{t.categories?.length ? '' : 'Nič nezaškrtnuté = protokol sa dá použiť vo všetkých kategóriách.'}</small>
        </fieldset>
        <label>
          Schválenie kontrolórom TK
          <select
            value={t.header.approval || 'none'}
            onChange={(e) => setT({ ...t, header: { ...t.header, approval: e.target.value as ApprovalMode } })}
          >
            {(Object.keys(APPROVAL_LABEL) as ApprovalMode[]).map((k) => (
              <option key={k} value={k}>
                {k === 'none' ? 'Nevyžaduje sa – pracovník uzatvára sám' : k === 'protocol' ? 'Kontrolór schvaľuje celý protokol' : 'Kontrolór potvrdzuje vybrané kontrolné body'}
              </option>
            ))}
          </select>
        </label>
        <label>
          Výberová kontrola počas skúšky [%]
          <input
            type="number"
            min={0}
            max={100}
            step={1}
            value={t.header.spotCheckPercent ?? ''}
            placeholder="0 = bez výberovej kontroly"
            onChange={(e) =>
              setT({ ...t, header: { ...t.header, spotCheckPercent: e.target.value === '' ? undefined : Math.max(0, Math.min(100, Number(e.target.value))) } })
            }
          />
        </label>
        <label>
          Stav
          <select value={t.status} onChange={(e) => setT({ ...t, status: e.target.value as TemplateStatus })}>
            <option value="draft">Návrh</option>
            <option value="active">Aktívny</option>
            <option value="archived">Archívny</option>
          </select>
        </label>
        <label className="wide">
          Popis
          <textarea rows={2} value={t.description} onChange={(e) => setT({ ...t, description: e.target.value })} />
        </label>
      </div>

      <h2>Kapitoly a body ({t.fields.length})</h2>
      {!chapters.length && <Notice>Šablóna zatiaľ nemá kapitoly. Začnite pridaním prvej kapitoly.</Notice>}
      {chapters.map((ch, ci) => {
        const items = chapterItems(chapterFields(t, ch));
        const images = (t.sectionImages || {})[ch] || [];
        const ctlFor = (ii: number, ids: string[]): ItemControls => ({
          up: ii > 0 ? () => setT(moveItem(t, ch, ii, -1)) : undefined,
          down: ii < items.length - 1 ? () => setT(moveItem(t, ch, ii, 1)) : undefined,
          chapters,
          moveTo: (target) => target !== ch && setT(moveToChapter(t, ids, target)),
          remove: () => setT(removeFields(t, ids)),
        });
        return (
          <details className="chapterCard" key={ci} open>
            <summary>
              <span className="chapterNo">{ci + 1}</span>
              <strong>{ch}</strong>
              {(() => {
                const g = commonGroup(t.fields.filter((f) => f.section === ch), t);
                if (!t.extraGroupIds?.length || !g) return null;
                return <span className="catTag">{g === 'mixed' ? 'viac skupín' : groups.data?.find((x) => x.id === g)?.name || g}</span>;
              })()}
              <small>
                {items.length} {items.length === 1 ? 'položka' : items.length >= 2 && items.length <= 4 ? 'položky' : 'položiek'}
              </small>
            </summary>
            <div className="chapterTools">
              <ChapterName name={ch} onCommit={(v) => commitChapterName(ch, v)} />
              <GroupSelect
                t={t}
                groups={groups.data || []}
                label="Skupina bodov kapitoly"
                value={commonGroup(t.fields.filter((f) => f.section === ch), t)}
                onChange={(g) => setT({ ...t, fields: t.fields.map((f) => (f.section === ch ? { ...f, groupId: g } : f)) })}
              />
              <button type="button" className="secondary small" disabled={ci === 0} onClick={() => setT(moveChapter(t, ch, -1))} aria-label="Kapitolu vyššie">
                ↑ Kapitola
              </button>
              <button
                type="button"
                className="secondary small"
                disabled={ci === chapters.length - 1}
                onClick={() => setT(moveChapter(t, ch, 1))}
                aria-label="Kapitolu nižšie"
              >
                ↓ Kapitola
              </button>
              <label className="upload small">
                Obrázok kapitoly
                <input hidden type="file" accept="image/*" onChange={(e) => addSectionImage(ch, e.target.files)} />
              </label>
              <button
                type="button"
                className="danger small"
                onClick={() => {
                  if (!items.length || window.confirm(`Odstrániť kapitolu „${ch}“ aj s ${items.length} položkami?`)) setT(deleteChapter(t, ch));
                }}
              >
                Odstrániť kapitolu
              </button>
            </div>
            {images.length > 0 && (
              <div className="chapterImages">
                {images.map((x) => (
                  <figure key={x.id}>
                    <img src={x.dataUrl} alt={x.caption || x.name} />
                    <input
                      placeholder="Popis obrázka"
                      value={x.caption || ''}
                      onChange={(e) =>
                        setT({ ...t, sectionImages: { ...t.sectionImages, [ch]: images.map((y) => (y.id === x.id ? { ...y, caption: e.target.value } : y)) } })
                      }
                    />
                    <button
                      type="button"
                      className="danger small"
                      onClick={() => setT({ ...t, sectionImages: { ...t.sectionImages, [ch]: images.filter((y) => y.id !== x.id) } })}
                    >
                      Odstrániť obrázok
                    </button>
                  </figure>
                ))}
              </div>
            )}
            {!items.length && <p className="emptySection">Kapitola je prázdna – pridajte bod, informačný blok alebo tabuľku.</p>}
            {items.map((item, ii) =>
              item.kind === 'field' ? (
                fieldCard(item.field, ctlFor(ii, [item.field.id]))
              ) : (
                <TableGroupEditor
                  key={item.rows[0].id}
                  t={t}
                  setT={setT}
                  tableId={item.tableId}
                  rows={item.rows}
                  ctl={ctlFor(
                    ii,
                    item.rows.map((r) => r.id),
                  )}
                  addImage={addFieldImage}
                  groups={groups.data || []}
                  newRow={() => ({ ...newPoint(ch, 'table_row'), label: '', tableId: item.tableId, cells: {}, allowNA: item.rows[0].allowNA, required: item.rows[0].required, groupId: item.rows[0].groupId, photoMode: item.rows[0].photoMode, minPhotos: item.rows[0].minPhotos })}
                />
              ),
            )}
            <div className="chapterAdd">
              <span>Pridať do kapitoly:</span>
              <button type="button" className="secondary small" onClick={() => setT(insertFields(t, ch, [newPoint(ch, 'ok_nok')]))}>
                + Bod OK/NOK
              </button>
              <button type="button" className="secondary small" onClick={() => setT(insertFields(t, ch, [{ ...newPoint(ch, 'number'), rule: { kind: 'none' } }]))}>
                + Meranie
              </button>
              <button type="button" className="secondary small" onClick={() => setT(insertFields(t, ch, [newPoint(ch, 'text')]))}>
                + Iný typ bodu
              </button>
              <button type="button" className="secondary small" onClick={() => setT(insertFields(t, ch, [newPoint(ch, 'info')]))}>
                + Informačný blok
              </button>
              <button type="button" className="secondary small" onClick={() => addTable(ch)}>
                + Tabuľka
              </button>
            </div>
          </details>
        );
      })}
      <NewChapter
        existing={chapters}
        onAdd={(name) => setT(addChapter(t, name))}
      />
      {preview && <TemplatePreview template={prepare()} groups={groups.data || []} close={() => setPreview(false)} />}
      {versionPreview && <TemplatePreview template={versionPreview} groups={groups.data || []} close={() => setVersionPreview(undefined)} />}
      {historyOpen && id && (
        <VersionHistory
          templateId={id}
          current={loaded.data}
          preview={(x) => setVersionPreview(x)}
          restore={(v) => {
            if (!window.confirm(`Načítať do editora obsah verzie ${v.version}? Neuložené zmeny v editore sa stratia.`)) return;
            const cur = loaded.data!;
            // Obsah zo starej verzie, identita a stav súčasnej šablóny.
            setT({ ...v.template, id: cur.id, status: cur.status, version: cur.version, changeNote: cur.changeNote, updatedAt: cur.updatedAt });
            setRestoredFrom(v.version);
            setHistoryOpen(false);
          }}
          close={() => setHistoryOpen(false)}
        />
      )}
      <div className="sticky">
        <button type="button" className="secondary" onClick={() => n('/templates')}>
          Zrušiť
        </button>
        <button type="button" className="secondary" onClick={() => setPreview(true)}>
          Náhľad protokolu
        </button>
        <button type="button" onClick={save} disabled={action.busy}>
          {action.busy ? 'Ukladám…' : 'Uložiť šablónu'}
        </button>
      </div>
    </Shell>
  );
}
