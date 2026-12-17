import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Shell } from '../components/Shell';
import { ErrorBox, Notice, NotFound } from '../components/ui';
import { getCatalog } from '../lib/catalog';
import { useAction, useAsync } from '../lib/hooks';
import { now } from '../lib/ids';
import { requireUser, useSession } from '../lib/session';
import {
  canCheckSlot,
  canDecide,
  canViewTraveler,
  canEditValue,
  canSignSlot,
  canUndo,
  isComplete,
  knownCodesOf,
  matchProtocols,
  PHASE_LABEL,
  PROTOCOL_STATUS_SHORT,
  requiredSlots,
  ROW_STATUS_LABEL,
  rowInfo,
  rowStatus,
  rowValue,
  tokenLabel,
  travelerDocId,
  travelerProgress,
  type RowInfo,
  type Slot,
} from '../lib/traveler';
import { groupRepo, templateRepo, travelerRepo, travelerTemplateRepo, trainsetRepo } from '../repository';
import type { AppUser, ProtocolSummary, Trainset, TravelerInstance, TravelerRowState, TravelerSign, TravelerTemplate, WorkGroup } from '../types';

const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('sk-SK') : '');
const signText = (s: TravelerSign) => `${s.name}${s.personalNumber ? ` (${s.personalNumber})` : ''}, ${fmtDate(s.at)}`;

type Ctx = {
  s: Trainset;
  template: TravelerTemplate;
  instance: TravelerInstance | null;
  vehicleId?: string;
  known: Set<string>;
  groups: WorkGroup[];
};

/** Spoločné načítanie pre obrazovku aj tlač: súprava, šablóna (alebo kópia vo vyplnenej sprievodke), kódy, skupiny. */
function useTraveler(sid: string, tid: string, vid: string) {
  const vehicleId = vid === 'unit' ? undefined : vid;
  const docId = travelerDocId(tid, vehicleId);
  const base = useAsync(
    () =>
      Promise.all([
        trainsetRepo.get(sid),
        travelerTemplateRepo.get(tid),
        templateRepo.list().then((x) => x.map((t) => t.code)),
        groupRepo.list().catch(() => [] as WorkGroup[]),
      ]),
    [sid, tid],
  );
  const [instance, setInstance] = useState<TravelerInstance | null | undefined>(undefined);
  const [liveError, setLiveError] = useState('');
  useEffect(() => travelerRepo.subscribe(sid, docId, setInstance, (e) => setLiveError(e.message)), [sid, docId]);
  const [s, tpl, codes = [], groups = []] = base.data || [];
  const template = instance?.templateSnapshot || tpl;
  const ctx = useMemo<Ctx | undefined>(
    () =>
      s && template && instance !== undefined
        ? { s, template, instance, vehicleId, known: knownCodesOf(codes, Object.values(s.protocolIndex)), groups }
        : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [base.data, instance, vehicleId],
  );
  return { base, ctx, docId, vehicleId, liveError, loading: base.loading || instance === undefined, missing: !base.loading && (!s || !template) };
}

/** Riadky s významom, protokolmi a stavom – pre obrazovku aj tlač. */
function analyze(ctx: Ctx) {
  const protocols = Object.values(ctx.s.protocolIndex);
  return ctx.template.chapters.map((c) => ({
    chapter: c,
    rows: c.rows.map((row) => {
      const info = rowInfo(row, ctx.known);
      const protocolsFor = (code: string) => matchProtocols(code, protocols, ctx.vehicleId, c.phase);
      const state = ctx.instance?.rows?.[row.id];
      return { info, state, protocolsFor, status: rowStatus(info, state, protocolsFor) };
    }),
  }));
}
type Analyzed = ReturnType<typeof analyze>;

function subjectOf(ctx: Ctx) {
  const v = ctx.s.vehicles.find((x) => x.id === ctx.vehicleId);
  if (!v) return `${ctx.s.name}`;
  // Názov šablóny už typ vozidla obsahuje („… vozidla HV5“) – stačí výrobné číslo.
  const typeInName = new RegExp(`\\b${v.roleCode}\\b`).test(ctx.template.name);
  return [typeInName ? '' : v.roleCode, v.serialNumber].filter(Boolean).join(' ') || v.roleCode;
}

// ---------------------------------------------------------------- obrazovka

export function TravelerPage() {
  const { sid = '', tid = '', vid = 'unit' } = useParams();
  const n = useNavigate();
  const me = useSession();
  const action = useAction();
  const { base, ctx, docId, vehicleId, liveError, loading, missing } = useTraveler(sid, tid, vid);
  const [filter, setFilter] = useState<'all' | 'open' | 'mine'>('all');
  const analyzed = useMemo(() => (ctx ? analyze(ctx) : []), [ctx]);
  if (me && !canViewTraveler(me)) return <Shell title="Sprievodka"><Notice>Sprievodka opravy je prístupná majstrom, hlavnému majstrovi, projektovému manažérovi, kontrolórovi TK a TPV (náhľad).</Notice></Shell>;
  if (loading) return <Shell title="Sprievodka">Načítavam…</Shell>;
  if (base.error) return <Shell title="Sprievodka"><ErrorBox message={base.error} /></Shell>;
  if (missing || !ctx) return <NotFound what="Sprievodka" />;
  const { s, template, groups } = ctx;
  const all = analyzed.flatMap((c) => c.rows);
  const progress = travelerProgress(all.map((r) => r.status));

  const write = (rowId: string, state: TravelerRowState | null) =>
    action.run(async () => {
      const user = requireUser();
      await travelerRepo.setRow(
        s.id,
        docId,
        ctx.instance ? null : { id: docId, trainsetId: s.id, templateId: template.id, vehicleId, templateSnapshot: template },
        rowId,
        state,
        user.name,
      );
    });
  const sign = (user: AppUser, note?: string): TravelerSign => ({ name: user.name, personalNumber: user.personalNumber, at: now(), userId: user.id, note });
  const clean = (st: TravelerRowState): TravelerRowState | null => {
    const out: TravelerRowState = { ...st };
    for (const k of Object.keys(out) as (keyof TravelerRowState)[]) if (out[k] === undefined) delete out[k];
    if (out.done && !Object.keys(out.done).length) delete out.done;
    if (out.checked && !Object.keys(out.checked).length) delete out.checked;
    if (!out.decision) delete out.decidedBy;
    return Object.keys(out).length ? out : null;
  };

  const doSign = (info: RowInfo, state: TravelerRowState | undefined, slot: Slot) => {
    const user = me;
    if (!user) return;
    if (info.valueLabel && !rowValue(state) && !window.confirm(`${info.valueLabel} nie je vpísané. Potvrdiť riadok ${info.row.number} aj tak?`)) return;
    write(info.row.id, { ...state, done: { ...state?.done, [slot.key]: sign(user) } });
  };
  const saveValue = (info: RowInfo, state: TravelerRowState | undefined, text: string) => {
    if (!me) return;
    write(info.row.id, clean({ ...state, value: text ? { text, by: sign(me) } : undefined }));
  };
  const doCheck = (info: RowInfo, state: TravelerRowState | undefined, slot: Slot) => {
    if (!me) return;
    write(info.row.id, { ...state, checked: { ...state?.checked, [slot.key]: sign(me) } });
  };
  const undo = (info: RowInfo, state: TravelerRowState | undefined, kind: 'done' | 'checked', key: string) => {
    if (!state || !window.confirm('Zrušiť tento podpis?')) return;
    const part = { ...state[kind] };
    delete part[key];
    write(info.row.id, clean({ ...state, [kind]: part }));
  };
  const decide = (info: RowInfo, state: TravelerRowState | undefined, decision: 'perform' | 'skip' | undefined) => {
    if (!me) return;
    let note: string | undefined;
    if (decision === 'skip') {
      const v = window.prompt(`${info.row.number} – nevykonáva sa.\n\nDôvod (nepovinné):`, '');
      if (v === null) return;
      note = v.trim() || undefined;
    }
    write(info.row.id, clean({ ...state, decision, decidedBy: decision ? sign(me, note) : undefined }));
  };

  const mine = (r: Analyzed[number]['rows'][number]) => {
    if (isComplete(r.status)) return false;
    if (r.status === 'undecided') return canDecide(me, r.info, groups);
    if (r.info.manual && requiredSlots(r.info).all.concat(requiredSlots(r.info).anyOf).some((sl) => !r.state?.done?.[sl.key] && canSignSlot(me, r.info, sl, groups))) return true;
    return r.status === 'check' && r.info.checks.some((sl) => !r.state?.checked?.[sl.key] && canCheckSlot(me, sl, r.state, groups));
  };
  const visible = (r: Analyzed[number]['rows'][number]) =>
    r.info.row.note ? filter === 'all' : filter === 'all' || (filter === 'open' ? !isComplete(r.status) : mine(r));
  const back = vehicleId ? `/sets/${s.id}?vehicle=${vehicleId}` : `/sets/${s.id}`;

  return (
    <Shell title={`${template.name} – ${subjectOf(ctx)}`}>
      <ErrorBox message={action.error || liveError} onClose={() => action.setError('')} />
      <div className="travHead">
        <div>
          <Link to={back}>← {s.name}</Link>
          <div>
            <b>{template.code}</b> · verzia šablóny z dňa {template.effectiveDate || '—'}
          </div>
        </div>
        <div className="travStats">
          <span className="ok">Hotové {progress.done + progress.skipped} / {progress.total}</span>
          {progress.skipped > 0 && <span>z toho nevykonáva sa {progress.skipped}</span>}
          {progress.check > 0 && <span className="check">čaká na kontrolu {progress.check}</span>}
          {progress.undecided > 0 && <span className="undecided">PP nerozhodnuté {progress.undecided}</span>}
          {progress.missing > 0 && <span className="missing">protokol nie je pridaný {progress.missing}</span>}
          <span>otvorené {progress.open}</span>
        </div>
        <div className="toolbar">
          <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="Zobraziť">
            <option value="all">Všetky riadky</option>
            <option value="open">Len nedokončené</option>
            <option value="mine">Len čo môžem potvrdiť ja</option>
          </select>
          <button type="button" className="secondary" onClick={() => n(`/sets/${s.id}/traveler/${tid}/${vid}/print`)}>
            Tlač
          </button>
        </div>
      </div>
      {template.notes?.length ? (
        <div className="travNotes preserveLines">{template.notes.join('\n')}</div>
      ) : null}
      {analyzed.map(({ chapter, rows }) => {
        const shown = rows.filter(visible);
        if (!shown.length && (filter !== 'all' || rows.length)) return null;
        const p = travelerProgress(rows.map((r) => r.status));
        return (
          <details key={chapter.id} className="travChapter" open={filter !== 'all' || p.done + p.skipped < p.total}>
            <summary>
              <b>{chapter.number}</b> {chapter.name}
              {chapter.phase && <small className="catTag">{PHASE_LABEL[chapter.phase]}</small>}
              {p.total > 0 && (
                <small className={`travCount${p.done + p.skipped === p.total ? ' complete' : ''}`}>
                  {p.done + p.skipped}/{p.total}
                </small>
              )}
            </summary>
            {shown.length > 0 && (
              <table className="travTable">
                <thead>
                  <tr>
                    <th>Číslo</th>
                    <th>Pracovná činnosť</th>
                    <th>Záznam</th>
                    <th>Vykonal, samokontrola</th>
                    <th>Kontroloval</th>
                    <th>Stav</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const { info, state, status } = r;
                    if (info.row.note)
                      return (
                        <tr key={info.row.id} className="travNote">
                          <td className="travNum">-</td>
                          <td colSpan={5} className="preserveLines">
                            {info.row.activity}
                          </td>
                        </tr>
                      );
                    // Zádržný bod kontroluje svoju kapitolu – počítajú sa len nedokončené riadky pred ním v tej istej kapitole.
                    const openBefore = info.holdPoint ? rows.slice(0, rows.indexOf(r)).filter((x) => !isComplete(x.status)).length : 0;
                    const decider = info.decision && canDecide(me, info, groups);
                    return (
                      <tr key={info.row.id} className={`trav-${status}${info.holdPoint ? ' holdPoint' : ''}`}>
                        <td className="travNum">{info.row.number}</td>
                        <td className="preserveLines">
                          {info.row.activity}
                          {info.holdPoint && (
                            <small className="holdHint">
                              Zádržný bod{openBefore ? ` – v kapitole je pred ním ešte ${openBefore} nedokončených riadkov` : ' – riadky kapitoly pred ním sú hotové'}
                            </small>
                          )}
                        </td>
                        <td>
                          <RecordCell
                            r={r}
                            sid={s.id}
                            canEdit={canEditValue(me, info, state, groups)}
                            onValue={(text) => saveValue(info, state, text)}
                          />
                        </td>
                        <td>
                          {info.manual ? (
                            <SlotList
                              slots={info.slots.length ? info.slots : [{ key: '0', text: '', pct: 100, asNeeded: false, who: [] }]}
                              signs={state?.done}
                              disabled={status === 'skipped'}
                              can={(sl) => canSignSlot(me, info, sl, groups)}
                              canUndo={(sig) => canUndo(me, sig, state, false)}
                              onSign={(sl) => doSign(info, state, sl)}
                              onUndo={(key) => undo(info, state, 'done', key)}
                              label="Vykonané"
                              hint={info.externalRecord ? `Potvrďte, že záznam ${info.externalRecord} je vyplnený` : undefined}
                            />
                          ) : (
                            <small className="muted preserveLines">{info.row.executor}</small>
                          )}
                        </td>
                        <td>
                          <small className="muted preserveLines">{info.row.control}</small>
                          {info.checks.length > 0 && status !== 'skipped' && (
                            <SlotList
                              slots={info.checks}
                              signs={state?.checked}
                              disabled={status !== 'check' && status !== 'done'}
                              can={(sl) => canCheckSlot(me, sl, state, groups)}
                              canUndo={(sig) => canUndo(me, sig, state, true)}
                              onSign={(sl) => doCheck(info, state, sl)}
                              onUndo={(key) => undo(info, state, 'checked', key)}
                              label="Skontrolované"
                              hideText
                            />
                          )}
                        </td>
                        <td className="travState">
                          <span className={`travBadge ${status}`}>{ROW_STATUS_LABEL[status]}</span>
                          {info.decision && (
                            <small className="muted">
                              {info.condition ? `podmienka ${info.condition}` : 'podľa potreby (PP)'}
                              {state?.decision && state.decidedBy ? ` · ${state.decision === 'skip' ? 'nevykonáva sa' : 'vykonať'}: ${state.decidedBy.name}` : ''}
                              {state?.decision === 'skip' && state.decidedBy?.note ? ` (${state.decidedBy.note})` : ''}
                            </small>
                          )}
                          {decider && !state?.decision && !Object.keys(state?.done || {}).length && (
                            <span className="travDecide">
                              <button type="button" className="secondary small" onClick={() => decide(info, state, 'perform')} disabled={action.busy}>
                                Vykonať
                              </button>
                              <button type="button" className="secondary small" onClick={() => decide(info, state, 'skip')} disabled={action.busy}>
                                Nevykonáva sa
                              </button>
                            </span>
                          )}
                          {decider && state?.decision && !Object.keys(state?.done || {}).length && (
                            <button type="button" className="linkButton" onClick={() => decide(info, state, undefined)} disabled={action.busy}>
                              zmeniť rozhodnutie
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </details>
        );
      })}
      <p className="muted small">
        Riadok s kódom protokolu, ktorý je v aplikácii, preberá stav z protokolu (pridáva sa cez kategórie ako doteraz). Ostatné riadky sa potvrdzujú tu:
        riadky skupiny potvrdzuje majster skupiny, ostatné označenia (2300, PMR, 2600, KOO, iné útvary, záznamy mimo aplikácie) ten, komu ich admin
        povolil pri používateľovi. Povinná je len 100 % kontrola; kontrolu nemôže podpísať ten, kto činnosť vykonal.
      </p>
    </Shell>
  );
}

function RecordCell({ r, sid, canEdit, onValue }: { r: Analyzed[number]['rows'][number]; sid: string; canEdit: boolean; onValue: (text: string) => void }) {
  const { info, state } = r;
  const items: ReactNode[] = info.protocolCodes.map((code) => {
    const list = r.protocolsFor(code);
    return (
      <div key={code} className="travProto">
        <span>{code}</span>
        {list.length ? (
          list.map((p: ProtocolSummary) => (
            <Link key={p.id} to={`/sets/${sid}/protocol/${p.id}`} className={`status ${p.status}`}>
              {PROTOCOL_STATUS_SHORT[p.status]}
              {p.protocolType ? ` · ${p.protocolType}` : ''}
            </Link>
          ))
        ) : (
          <em className="status missing">nie je pridaný</em>
        )}
      </div>
    );
  });
  return (
    <>
      {items}
      {info.externalRecord && (
        <div className="travExternal" title="Záznam sa vedie mimo aplikácie – v sprievodke sa len potvrdí">
          {info.externalRecord} <small>mimo aplikácie</small>
        </div>
      )}
      {info.valueLabel && <ValueInput label={info.valueLabel} value={rowValue(state)} by={state?.value?.by} canEdit={canEdit} onSave={onValue} />}
    </>
  );
}

/** Vpisovacie pole (napr. „Predný č.“) – uloží sa po opustení poľa alebo Enter. */
function ValueInput({ label, value, by, canEdit, onSave }: { label: string; value: string; by?: TravelerSign; canEdit: boolean; onSave: (text: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const who = by ? `Vpísal ${signText(by)}` : undefined;
  if (!canEdit)
    return (
      <div className="travValue" title={who}>
        <span>{label}</span> <b>{value || '—'}</b>
      </div>
    );
  return (
    <label className="travValue" title={who}>
      <span>{label}</span>
      <input
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => v.trim() !== value && onSave(v.trim())}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        placeholder="vpíšte"
      />
    </label>
  );
}

function SlotList({
  slots,
  signs,
  disabled,
  can,
  canUndo: mayUndo,
  onSign,
  onUndo,
  label,
  hint,
  hideText,
}: {
  slots: Slot[];
  signs: Record<string, TravelerSign> | undefined;
  disabled: boolean;
  can: (s: Slot) => boolean;
  canUndo: (s: TravelerSign) => boolean;
  onSign: (s: Slot) => void;
  onUndo: (key: string) => void;
  label: string;
  hint?: string;
  hideText?: boolean;
}) {
  return (
    <div className="slotList">
      {slots.map((sl) => {
        const sig = signs?.[sl.key];
        return (
          <div key={sl.key} className="slot">
            {!hideText && sl.text && (
              <small className="muted" title={sl.who.map(tokenLabel).join(', ')}>
                {sl.text}
              </small>
            )}
            {hideText && <small className="muted">{sl.text}:</small>}
            {sig ? (
              <span className="signed">
                ✓ {signText(sig)}
                {sig.note ? ` – ${sig.note}` : ''}
                {mayUndo(sig) && (
                  <button type="button" className="linkButton" onClick={() => onUndo(sl.key)} title="Zrušiť podpis">
                    ×
                  </button>
                )}
              </span>
            ) : !disabled && can(sl) ? (
              <button type="button" className="small" onClick={() => onSign(sl)} title={hint}>
                {label}
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- tlač (rozloženie ako vo Worde)

export function TravelerPrint() {
  const { sid = '', tid = '', vid = 'unit' } = useParams();
  const n = useNavigate();
  const me = useSession();
  const { base, ctx, loading, missing } = useTraveler(sid, tid, vid);
  const analyzed = useMemo(() => (ctx ? analyze(ctx) : []), [ctx]);
  if (me && !canViewTraveler(me)) return <Notice>Sprievodka opravy je prístupná majstrom, hlavnému majstrovi, projektovému manažérovi, kontrolórovi TK a TPV (náhľad).</Notice>;
  if (loading) return <Notice>Pripravujem tlač…</Notice>;
  if (base.error) return <ErrorBox message={base.error} />;
  if (missing || !ctx) return <NotFound what="Sprievodka" />;
  const { s, template } = ctx;
  const catalog = getCatalog();
  const vehicles = ctx.vehicleId ? s.vehicles.filter((v) => v.id === ctx.vehicleId) : s.vehicles;
  const v0 = vehicles[0];
  const typeName = ctx.vehicleId ? catalog.vehicleTypes.find((x) => x.code === v0?.roleCode)?.name || v0?.vehicleType || '' : 'El. jednotka';
  const uniq = (xs: (string | undefined)[]) => [...new Set(xs.filter(Boolean))].join(', ');
  const progress = travelerProgress(analyzed.flatMap((c) => c.rows.map((r) => r.status)));
  const finished = progress.done + progress.skipped === progress.total;
  const execCell = (r: Analyzed[number]['rows'][number]) => {
    const { info, state } = r;
    const out: ReactNode[] = [];
    for (const code of info.protocolCodes)
      for (const p of r.protocolsFor(code))
        out.push(
          <div key={p.id}>
            {p.status === 'closed' ? `${fmtDate(p.updatedAt)} · protokol ${p.protocolNumber || ''} uzatvorený` : `protokol ${PROTOCOL_STATUS_SHORT[p.status]}`}
          </div>,
        );
    for (const [key, sig] of Object.entries(state?.done || {}))
      out.push(
        <div key={key}>
          {fmtDate(sig.at)} · {sig.personalNumber || ''} · {sig.name}
          {sig.note ? ` · ${sig.note}` : ''}
        </div>,
      );
    return out;
  };
  return (
    <div className="printPage travPrint">
      {!finished && <div className="watermark">ROZPRACOVANÁ SPRIEVODKA</div>}
      <div className="printActions">
        <button type="button" className="secondary" onClick={() => n(`/sets/${s.id}/traveler/${tid}/${vid}`)}>
          Späť na sprievodku
        </button>
        <button type="button" onClick={() => window.print()}>
          Vytlačiť / Uložiť PDF
        </button>
      </div>
      <div className="docTop">
        <div className="printLogo">
          <img src="./zos-trnava-logo.png" alt="ŽOS Trnava" />
        </div>
        <div className="docTitle">
          <strong>{template.name}</strong>
        </div>
        <div className="version">
          Verzia šablóny z dňa:
          <br />
          <b>{template.effectiveDate}</b>
        </div>
      </div>
      <table className="headerTable">
        <tbody>
          <tr>
            <td>Zákazník</td>
            <th>{s.customer}</th>
            <td>Druh vozidla</td>
            <th>{typeName}</th>
            <td>Rad</td>
            <th colSpan={2}>{ctx.vehicleId ? v0?.roleCode : s.series}</th>
          </tr>
          {vehicles.map((v) => (
            <tr key={v.id}>
              <td>Výrobné číslo {vehicles.length > 1 ? v.roleCode : ''}</td>
              <th>{v.serialNumber}</th>
              <td>UIC číslo {vehicles.length > 1 ? v.roleCode : ''}</td>
              <th colSpan={4}>{v.uic}</th>
            </tr>
          ))}
          <tr>
            <td>Druh zákazky</td>
            <th>{s.orderTypes.join(' ')}</th>
            <td>Hlásenie č.</td>
            <th>{uniq(vehicles.map((v) => v.reportNumber))}</th>
            <td>Protokol č.</td>
            <th>{uniq(vehicles.map((v) => v.protocolNumber))}</th>
            <th>{template.code}</th>
          </tr>
          <tr>
            <td>Rozsah zákazky</td>
            <th>{s.orderScopes.join(' ')}</th>
            <td>ECM F2</td>
            <th>{s.ecmF2}</th>
            <td>Druh dokladu</td>
            <th colSpan={2}>{ctx.vehicleId ? 'Sprievodka vozidla' : 'Sprievodka jednotky'}</th>
          </tr>
        </tbody>
      </table>
      {template.notes?.length ? <p className="preserveLines travPrintNotes">{template.notes.join('\n')}</p> : null}
      <table className="results travPrintTable">
        <colgroup>
          <col style={{ width: '7%' }} />
          <col style={{ width: '40%' }} />
          <col style={{ width: '17%' }} />
          <col style={{ width: '22%' }} />
          <col style={{ width: '14%' }} />
        </colgroup>
        <thead>
          <tr>
            <th colSpan={2}>Pracovná činnosť</th>
            <th>Záznam číslo (príloha sprievodky)</th>
            <th>Vykonal, samokontrola<br /><small>Dátum · Os. číslo · Podpis</small></th>
            <th>Kontroloval<br /><small>Dátum · Os. číslo · Podpis</small></th>
          </tr>
        </thead>
        <tbody>
          {analyzed.map(({ chapter, rows }) => [
            <tr key={chapter.id} className="travPrintChapter">
              <td>{chapter.number}</td>
              <td colSpan={4}>{chapter.name}</td>
            </tr>,
            ...rows.map((r) =>
              r.info.row.note ? (
                <tr key={r.info.row.id} className="travPrintNote">
                  <td>-</td>
                  <td colSpan={4} className="preserveLines">{r.info.row.activity}</td>
                </tr>
              ) : (
                <tr key={r.info.row.id} className={r.status === 'skipped' ? 'struck' : ''}>
                  <td>{r.info.row.number}</td>
                  <td className="preserveLines">
                    {r.info.row.activity}
                    {r.status === 'skipped' && (
                      <small> — nevykonáva sa{r.state?.decidedBy ? ` (${r.state.decidedBy.name}${r.state.decidedBy.note ? `: ${r.state.decidedBy.note}` : ''})` : ''}</small>
                    )}
                  </td>
                  <td className="preserveLines">
                    {r.info.row.record}
                    {r.info.valueLabel && rowValue(r.state) ? ` ${rowValue(r.state)}` : ''}
                  </td>
                  <td>
                    <small className="preserveLines travReq">{r.info.row.executor}</small>
                    {execCell(r)}
                  </td>
                  <td>
                    <small className="preserveLines travReq">{r.info.row.control}</small>
                    {Object.entries(r.state?.checked || {}).map(([k, sig]) => (
                      <div key={k}>
                        {fmtDate(sig.at)} · {sig.personalNumber || ''} · {sig.name}
                      </div>
                    ))}
                  </td>
                </tr>
              ),
            ),
          ])}
        </tbody>
      </table>
      <p className="travPrintFoot">
        Stav k {new Date().toLocaleString('sk-SK')}: hotové {progress.done + progress.skipped} z {progress.total} činností
        {progress.skipped ? ` (nevykonáva sa ${progress.skipped})` : ''}.
      </p>
    </div>
  );
}
