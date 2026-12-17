import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Shell } from '../components/Shell';
import { ErrorBox, Notice, NotFound } from '../components/ui';
import { useAction, useAsync } from '../lib/hooks';
import { parseProtocolCode } from '../lib/protocolCode';
import { requirePermission } from '../lib/session';
import { knownCodesOf, PHASE_LABEL, rowInfo } from '../lib/traveler';
import { blankTraveler, duplicateTraveler, finalizeIds, move, newChapter, newRow, nextRowNumber, validateTraveler } from '../lib/travelerEdit';
import { templateRepo, travelerRepo, travelerTemplateRepo } from '../repository';
import { importTravelerWorkbook } from '../services/travelerImport';
import type { TravelerChapter, TravelerPhase, TravelerRow, TravelerTemplate } from '../types';

const targetOf = (t: Pick<TravelerTemplate, 'kind' | 'code'>) =>
  t.kind === 'unit'
    ? /^\d+\./.test(t.code.trim())
      ? `Jednotka ${t.code.trim().split('.')[0]}`
      : 'Jednotka ? (kód má začínať radom, napr. 660.J-…)'
    : `Vozidlo ${parseProtocolCode(t.code)?.vehicle || '? (kód sa nedá priradiť)'}`;
const rowCount = (t: TravelerTemplate) => t.chapters.reduce((n, c) => n + c.rows.filter((r) => !r.note).length, 0);
const STATUS_LABEL: Record<TravelerTemplate['status'], string> = { draft: 'Návrh', active: 'Aktívna', archived: 'Archivovaná' };

/**
 * Po zmene šablóny ponúkne prechod už začatých sprievodiek v súpravách na novú podobu.
 * Potvrdené riadky ostanú (kľúč = ID riadku), doplnené pribudnú.
 */
async function offerUpgrade(t: TravelerTemplate, user: string): Promise<string> {
  let list;
  try {
    list = await travelerRepo.outdated(t);
  } catch {
    return '';
  }
  if (!list.length) return '';
  const ok = window.confirm(
    `${list.length} už začatých sprievodiek ${t.code} v súpravách má staršiu podobu šablóny.\n\n` +
      'Aktualizovať ich? Potvrdené riadky ostanú, doplnené riadky pribudnú, odstránené riadky sa prestanú zobrazovať.\n' +
      'Zrušiť = začaté sprievodky ostanú podľa staršej podoby.',
  );
  if (!ok) return `Začaté sprievodky (${list.length}) ostali podľa staršej podoby.`;
  const moved = await travelerRepo.upgrade(list, t, user);
  return `Aktualizované začaté sprievodky: ${moved}.`;
}

// ---------------------------------------------------------------- zoznam

/** Správa šablón sprievodiek opravy (TPV): import z Excelu, nová, úprava, kópia, archivácia. */
export function TravelerList() {
  const n = useNavigate();
  const data = useAsync(() => travelerTemplateRepo.list(), []);
  const action = useAction();
  const inputRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');
  const list = data.data || [];

  const importFiles = (files: File[]) =>
    action.run(async () => {
      const user = requirePermission('template.manage');
      const out: string[] = [];
      const existing = await travelerTemplateRepo.list();
      for (const f of files) {
        try {
          const { template, warnings } = await importTravelerWorkbook(f);
          const same = existing.find((x) => x.code.trim() === template.code.trim());
          if (
            same &&
            !window.confirm(
              `Sprievodka ${template.code} už existuje (z dňa ${same.effectiveDate || '?'}). Nahradiť ju importom z dňa ${template.effectiveDate || '?'}?\n\n` +
                'Fázy kapitol sa prevezmú z Excelu. Začaté sprievodky v súpravách sa dajú v ďalšom kroku aktualizovať.',
            )
          ) {
            out.push(`– ${template.code}: preskočené`);
            continue;
          }
          // Nahradenie ponechá ID šablóny (väzba na vyplnené sprievodky) aj jej stav.
          const saved = await travelerTemplateRepo.save({ ...template, id: same?.id || template.id, status: same?.status || template.status }, user.name);
          out.push(`✓ ${template.code} ${template.name} (${rowCount(template)} činností)`, ...warnings.map((w) => `   • ${w}`));
          if (same) {
            const note = await offerUpgrade(saved, user.name);
            if (note) out.push(`   ${note}`);
          }
        } catch (e) {
          out.push(`✗ ${f.name}: ${(e as Error).message}`);
        }
      }
      setMessage(out.join('\n'));
      data.reload();
    });

  const setStatus = (t: TravelerTemplate, status: TravelerTemplate['status']) =>
    action.run(async () => {
      const user = requirePermission('template.manage');
      if (status === 'active') {
        const { errors } = validateTraveler(t, list);
        if (errors.length) throw new Error(`Sprievodku ${t.code} nemožno aktivovať:\n${errors.slice(0, 8).join('\n')}`);
      }
      await travelerTemplateRepo.save({ ...t, status }, user.name);
      data.reload();
    });
  const duplicate = (t: TravelerTemplate) =>
    action.run(async () => {
      const user = requirePermission('template.manage');
      const copy = duplicateTraveler(t);
      await travelerTemplateRepo.save(copy, user.name);
      n(`/travelers/${copy.id}`);
    });
  const remove = (t: TravelerTemplate) =>
    action.run(async () => {
      requirePermission('template.manage');
      if (!window.confirm(`Odstrániť šablónu sprievodky ${t.code}?\n\nUž vyplnené sprievodky v súpravách sa potom pri vozidle neotvoria. Na opravu bodu sprievodku radšej upravte alebo nahraďte importom.`)) return;
      await travelerTemplateRepo.remove(t.id);
      data.reload();
    });

  return (
    <Shell title="Sprievodky opráv">
      <ErrorBox message={action.error || data.error} onClose={() => action.setError('')} />
      <p className="muted">
        Sprievodka je prehľad všetkých činností opravy vozidla alebo jednotky. Pri vozidle sa zobrazí podľa kódu (660.8-000.S.01 → HV5), sprievodky
        jednotky (660.J-…) pri každej súprave radu 660. Riadky s kódom protokolu ukazujú stav protokolu, ostatné sa potvrdzujú priamo v sprievodke.
        Návrh sa v súpravách nezobrazuje.
      </p>
      <div className="toolbar">
        <button type="button" className="secondary" onClick={() => n('/templates')}>
          ← Správa protokolov
        </button>
        <button type="button" onClick={() => n('/travelers/new')}>
          + Nová sprievodka
        </button>
        <button type="button" className="secondary" onClick={() => inputRef.current?.click()} disabled={action.busy}>
          {action.busy ? 'Pracujem…' : 'Importovať z Excelu (aj viac naraz)'}
        </button>
        <a className="upload" href="./EVY-Predloha-importu-sprievodky.xlsx" download>
          Stiahnuť predlohu
        </a>
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files || [])];
            e.target.value = '';
            if (files.length) importFiles(files);
          }}
        />
      </div>
      {message && (
        <div className="notice preserveLines">
          {message}
          <button type="button" className="linkButton" onClick={() => setMessage('')}>
            Zavrieť
          </button>
        </div>
      )}
      {data.loading ? (
        <Notice>Načítavam…</Notice>
      ) : !list.length ? (
        <Notice>Zatiaľ nie je žiadna sprievodka. Vytvorte novú alebo ju importujte z Excelu.</Notice>
      ) : (
        <table className="catalogTable">
          <thead>
            <tr>
              <th>Kód</th>
              <th>Názov</th>
              <th>Pre</th>
              <th>Verzia z dňa</th>
              <th>Činností</th>
              <th>Stav</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((t) => (
              <tr key={t.id} className={t.status === 'active' ? '' : 'muted'}>
                <td>
                  <b>{t.code}</b>
                </td>
                <td>{t.name}</td>
                <td>{targetOf(t)}</td>
                <td>{t.effectiveDate || '—'}</td>
                <td>{rowCount(t)}</td>
                <td>{STATUS_LABEL[t.status] || t.status}</td>
                <td className="rowActions">
                  <button type="button" className="secondary small" onClick={() => n(`/travelers/${t.id}`)}>
                    Upraviť
                  </button>{' '}
                  <button type="button" className="secondary small" onClick={() => duplicate(t)} title="Kópia ako návrh, napr. pre iné vozidlo">
                    Duplikovať
                  </button>{' '}
                  {t.status === 'active' ? (
                    <button type="button" className="secondary small" onClick={() => setStatus(t, 'archived')}>
                      Archivovať
                    </button>
                  ) : (
                    <button type="button" className="secondary small" onClick={() => setStatus(t, 'active')}>
                      Aktivovať
                    </button>
                  )}{' '}
                  <button type="button" className="danger small" onClick={() => remove(t)}>
                    Odstrániť
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Shell>
  );
}

// ---------------------------------------------------------------- editor

/** Ako aplikácia riadok chápe – krátke štítky pod riadkom v editore. */
function rowHints(r: TravelerRow, known: Set<string>): string[] {
  if (r.note) return ['poznámka – nepotvrdzuje sa'];
  const i = rowInfo(r, known);
  const out: string[] = [];
  i.protocolCodes.forEach((c) => out.push(`protokol ${c}`));
  if (i.externalRecord) out.push(`mimo aplikácie: ${i.externalRecord}`);
  if (i.valueLabel) out.push(`vpisuje sa „${i.valueLabel}“`);
  if (i.decision) out.push(i.condition ? `podmienka ${i.condition}` : 'PP – rozhodne majster');
  if (i.holdPoint) out.push('zádržný bod');
  if (i.checks.length) out.push(`povinná kontrola: ${i.checks.flatMap((s) => s.who).join(', ')}`);
  return out;
}

/** 1 činnosť, 2 činnosti, 5 činností */
const activities = (n: number) => `${n} ${n === 1 ? 'činnosť' : n >= 2 && n <= 4 ? 'činnosti' : 'činností'}`;
const lines = (v: string) => Math.max(1, Math.min(6, v.split('\n').length));

type ChapterProps = {
  chapter: TravelerChapter;
  index: number;
  count: number;
  open: boolean;
  known: Set<string>;
  toggle: (id: string) => void;
  update: (id: string, fn: (c: TravelerChapter) => TravelerChapter) => void;
  moveChapter: (id: string, dir: -1 | 1) => void;
  removeChapter: (id: string) => void;
};

/** Jedna kapitola v editore (memo – pri písaní sa prekreslí len upravovaná kapitola). */
const ChapterEditor = memo(function ChapterEditor({ chapter: c, index, count, open, known, toggle, update, moveChapter, removeChapter }: ChapterProps) {
  const patch = (p: Partial<TravelerChapter>) => update(c.id, (x) => ({ ...x, ...p }));
  const patchRow = (rid: string, p: Partial<TravelerRow>) => update(c.id, (x) => ({ ...x, rows: x.rows.map((r) => (r.id === rid ? { ...r, ...p } : r)) }));
  const rowAt = (rid: string) => c.rows.findIndex((r) => r.id === rid);
  const addRow = (note: boolean, after?: string) =>
    update(c.id, (x) => {
      const row = note ? newRow(true) : { ...newRow(), number: nextRowNumber(x) };
      const at = after ? x.rows.findIndex((r) => r.id === after) + 1 : x.rows.length;
      return { ...x, rows: [...x.rows.slice(0, at), row, ...x.rows.slice(at)] };
    });
  const copyRow = (rid: string) =>
    update(c.id, (x) => {
      const i = x.rows.findIndex((r) => r.id === rid);
      const src = x.rows[i];
      const copy = { ...newRow(src.note), activity: src.activity, record: src.record, executor: src.executor, control: src.control, number: src.note ? '' : nextRowNumber(x) };
      return { ...x, rows: [...x.rows.slice(0, i + 1), copy, ...x.rows.slice(i + 1)] };
    });
  const removeRow = (rid: string) => {
    const r = c.rows[rowAt(rid)];
    if ((r.activity.trim() || r.number) && !window.confirm(`Odstrániť ${r.note ? 'poznámku' : `riadok ${r.number}`}?`)) return;
    update(c.id, (x) => ({ ...x, rows: x.rows.filter((y) => y.id !== rid) }));
  };
  const rows = c.rows.filter((r) => !r.note).length;
  return (
    <section className="travEditChapter">
      <div className="travEditHead">
        <button type="button" className="linkButton" onClick={() => toggle(c.id)} aria-label={open ? 'Zbaliť' : 'Rozbaliť'}>
          {open ? '▾' : '▸'}
        </button>
        <input className="numInput" value={c.number} onChange={(e) => patch({ number: e.target.value })} placeholder="Číslo" aria-label="Číslo kapitoly" />
        <input className="nameInput" value={c.name} onChange={(e) => patch({ name: e.target.value })} placeholder="Názov kapitoly, napr. VSTUPNÉ SKÚŠKY VOZIDIEL" aria-label="Názov kapitoly" />
        <select value={c.phase || ''} onChange={(e) => patch({ phase: (e.target.value || undefined) as TravelerPhase | undefined })} aria-label="Fáza kapitoly">
          <option value="">Fáza: bez</option>
          <option value="in">Fáza: {PHASE_LABEL.in}</option>
          <option value="out">Fáza: {PHASE_LABEL.out}</option>
        </select>
        <small className="travCount">{activities(rows)}</small>
        <span className="chapterActions">
          <button type="button" className="secondary small" onClick={() => moveChapter(c.id, -1)} disabled={index === 0} title="Posunúť kapitolu vyššie">
            ↑
          </button>
          <button type="button" className="secondary small" onClick={() => moveChapter(c.id, 1)} disabled={index === count - 1} title="Posunúť kapitolu nižšie">
            ↓
          </button>
          <button type="button" className="danger small" onClick={() => removeChapter(c.id)} title="Odstrániť kapitolu">
            ✕
          </button>
        </span>
      </div>
      {open && (
        <>
          {c.rows.length > 0 && (
            <table className="travEditTable">
              <thead>
                <tr>
                  <th>Číslo</th>
                  <th>Pracovná činnosť</th>
                  <th>Záznam číslo</th>
                  <th>Vykonal, samokontrola</th>
                  <th>Kontroloval</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {c.rows.map((r, i) => (
                  <tr key={r.id} className={r.note ? 'travNote' : ''}>
                    <td>{r.note ? <span className="muted">pozn.</span> : <input className="numInput" value={r.number} onChange={(e) => patchRow(r.id, { number: e.target.value })} aria-label="Číslo činnosti" />}</td>
                    <td colSpan={r.note ? 4 : 1}>
                      <textarea
                        rows={lines(r.activity)}
                        value={r.activity}
                        onChange={(e) => patchRow(r.id, { activity: e.target.value })}
                        placeholder={r.note ? 'Text poznámky' : 'Pracovná činnosť'}
                        aria-label="Pracovná činnosť"
                      />
                      <span className="travHints">
                        {rowHints(r, known).map((h) => (
                          <small key={h} className="catTag">
                            {h}
                          </small>
                        ))}
                      </span>
                    </td>
                    {!r.note && (
                      <>
                        <td>
                          <textarea rows={lines(r.record)} value={r.record} onChange={(e) => patchRow(r.id, { record: e.target.value })} placeholder="kód protokolu, formulár alebo -" aria-label="Záznam číslo" />
                          <label className="check travInputCheck" title="V sprievodke bude pri riadku pole na vpísanie údaju; text v Zázname je jeho názov (napr. Predný č.)">
                            <input
                              type="checkbox"
                              checked={!!rowInfo(r, known).valueLabel}
                              onChange={(e) => patchRow(r.id, { input: e.target.checked })}
                            />
                            vpisuje sa údaj
                          </label>
                        </td>
                        <td>
                          <textarea rows={lines(r.executor)} value={r.executor} onChange={(e) => patchRow(r.id, { executor: e.target.value })} placeholder="100%, 2312" aria-label="Vykonal" />
                        </td>
                        <td>
                          <textarea rows={lines(r.control)} value={r.control} onChange={(e) => patchRow(r.id, { control: e.target.value })} placeholder="5%, 2300" aria-label="Kontroloval" />
                        </td>
                      </>
                    )}
                    <td className="rowActions">
                      <button type="button" className="secondary small" onClick={() => update(c.id, (x) => ({ ...x, rows: move(x.rows, i, -1) }))} disabled={i === 0} title="Vyššie">
                        ↑
                      </button>
                      <button type="button" className="secondary small" onClick={() => update(c.id, (x) => ({ ...x, rows: move(x.rows, i, 1) }))} disabled={i === c.rows.length - 1} title="Nižšie">
                        ↓
                      </button>
                      <button type="button" className="secondary small" onClick={() => addRow(false, r.id)} title="Vložiť nový riadok pod tento">
                        +
                      </button>
                      <button type="button" className="secondary small" onClick={() => copyRow(r.id)} title="Kopírovať riadok">
                        ⧉
                      </button>
                      <button type="button" className="danger small" onClick={() => removeRow(r.id)} title="Odstrániť">
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="toolbar travEditAdd">
            <button type="button" className="secondary small" onClick={() => addRow(false)}>
              + Riadok
            </button>
            <button type="button" className="secondary small" onClick={() => addRow(true)}>
              + Poznámka
            </button>
          </div>
        </>
      )}
    </section>
  );
});

/** Editor šablóny sprievodky: hlavička, kapitoly a riadky (vytvorenie bez importu aj oprava importovanej). */
export function TravelerEditor() {
  const { id = '' } = useParams();
  const n = useNavigate();
  const data = useAsync(
    () =>
      Promise.all([
        id ? travelerTemplateRepo.get(id) : Promise.resolve(blankTraveler()),
        travelerTemplateRepo.list(),
        templateRepo.list().then((x) => x.map((t) => t.code)),
      ]),
    [id],
  );
  const action = useAction();
  const [t, setT] = useState<TravelerTemplate>();
  const [original, setOriginal] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  useEffect(() => {
    const loaded = data.data?.[0];
    if (!loaded) return;
    setT(loaded);
    setOriginal(JSON.stringify(loaded));
    // Veľká sprievodka (stovky riadkov) sa otvorí so zbalenými kapitolami.
    setOpen(new Set(rowCount(loaded) > 60 ? [] : loaded.chapters.map((c) => c.id)));
  }, [data.data]);
  const known = useMemo(() => knownCodesOf(data.data?.[2] || [], []), [data.data]);

  const update = useCallback((cid: string, fn: (c: TravelerChapter) => TravelerChapter) => {
    setT((prev) => prev && { ...prev, chapters: prev.chapters.map((c) => (c.id === cid ? fn(c) : c)) });
  }, []);
  const toggle = useCallback((cid: string) => {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(cid)) next.delete(cid);
      else next.add(cid);
      return next;
    });
  }, []);
  const moveChapter = useCallback((cid: string, dir: -1 | 1) => {
    setT((prev) => prev && { ...prev, chapters: move(prev.chapters, prev.chapters.findIndex((c) => c.id === cid), dir) });
  }, []);
  const removeChapter = useCallback((cid: string) => {
    setT((prev) => {
      if (!prev) return prev;
      const c = prev.chapters.find((x) => x.id === cid);
      if (c && (c.rows.length || c.name.trim()) && !window.confirm(`Odstrániť kapitolu ${c.number} ${c.name} aj s ${c.rows.length} riadkami?`)) return prev;
      return { ...prev, chapters: prev.chapters.filter((x) => x.id !== cid) };
    });
  }, []);

  if (data.loading) return <Shell title="Sprievodka">Načítavam…</Shell>;
  if (data.error) return <Shell title="Sprievodka"><ErrorBox message={data.error} /></Shell>;
  if (!data.data?.[0]) return <NotFound what="Sprievodka" />;
  if (!t) return <Shell title="Sprievodka">Načítavam…</Shell>;
  const others = data.data[1];
  const changed = JSON.stringify(t) !== original;
  const isNew = !id;

  const addChapter = () => {
    const last = t.chapters[t.chapters.length - 1];
    const num = last && /^\d+$/.test(last.number) ? String(Number(last.number) + 1) : '';
    const c = newChapter(num);
    setT({ ...t, chapters: [...t.chapters, c] });
    setOpen((prev) => new Set(prev).add(c.id));
  };
  const leave = () => {
    if (changed && !window.confirm('Zahodiť neuložené zmeny?')) return;
    n('/travelers');
  };
  const save = () =>
    action.run(async () => {
      const user = requirePermission('template.manage');
      const prepared = finalizeIds({
        ...t,
        code: t.code.trim(),
        name: t.name.trim(),
        effectiveDate: t.effectiveDate?.trim() || undefined,
        notes: (t.notes || []).map((x) => x.trim()).filter(Boolean),
        chapters: t.chapters.map((c) => ({ ...c, number: c.number.trim(), name: c.name.trim() })),
      });
      const { errors, warnings } = validateTraveler(prepared, others);
      if (errors.length) throw new Error(errors.slice(0, 10).join('\n') + (errors.length > 10 ? `\n… a ďalších ${errors.length - 10}.` : ''));
      if (warnings.length && !window.confirm(`${warnings.join('\n')}\n\nUložiť aj tak?`)) return;
      const saved = await travelerTemplateRepo.save(prepared, user.name);
      const note = isNew ? '' : await offerUpgrade(saved, user.name);
      if (note) window.alert(note);
      n('/travelers');
    });

  return (
    <Shell title={isNew ? 'Nová sprievodka' : `${t.code || 'Sprievodka'} – úprava`}>
      <ErrorBox message={action.error} onClose={() => action.setError('')} />
      {t.status === 'active' && !isNew && (
        <Notice>
          Sprievodka je aktívna. Po uložení sa zmeny ukážu v sprievodkách, ktoré v súpravách ešte nikto nezačal; začaté sprievodky môžete v ďalšom
          kroku aktualizovať (potvrdené riadky ostanú).
        </Notice>
      )}
      <div className="form grid2 travEditForm">
        <label>
          Kód sprievodky *
          <input value={t.code} onChange={(e) => setT({ ...t, code: e.target.value })} placeholder="napr. 660.8-000.S.01 alebo 660.J-000.S.97" />
          <small>Pre: {t.code.trim() ? targetOf(t) : '—'}</small>
        </label>
        <label>
          Názov *
          <input value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} placeholder="Sprievodka opravy vozidla HV5" />
        </label>
        <label>
          Druh
          <select value={t.kind} onChange={(e) => setT({ ...t, kind: e.target.value as TravelerTemplate['kind'] })}>
            <option value="vehicle">Sprievodka vozidla (typ podľa kódu)</option>
            <option value="unit">Sprievodka jednotky (rad podľa kódu)</option>
          </select>
        </label>
        <label>
          Verzia šablóny z dňa
          <input value={t.effectiveDate || ''} onChange={(e) => setT({ ...t, effectiveDate: e.target.value })} placeholder="napr. 30.10.2026" />
        </label>
        <label>
          Stav
          <select value={t.status} onChange={(e) => setT({ ...t, status: e.target.value as TravelerTemplate['status'] })}>
            <option value="draft">Návrh (v súpravách sa nezobrazuje)</option>
            <option value="active">Aktívna</option>
            <option value="archived">Archivovaná</option>
          </select>
        </label>
        <label>
          Poznámky a legenda <small>(zobrazia sa navrchu sprievodky, každá na novom riadku)</small>
          <textarea
            rows={Math.max(2, (t.notes || []).length)}
            value={(t.notes || []).join('\n')}
            onChange={(e) => setT({ ...t, notes: e.target.value.split('\n') })}
            placeholder="[#]…platí ak je schopná jazdy vlastnou silou"
          />
        </label>
      </div>
      <div className="toolbar travEditTools">
        <span className="muted">
          Kapitol: {t.chapters.length} · {activities(rowCount(t))}. Štítky pod riadkom ukazujú, ako aplikácia riadok chápe.
        </span>
        <button type="button" className="secondary small" onClick={() => setOpen(new Set(t.chapters.map((c) => c.id)))}>
          Rozbaliť všetko
        </button>
        <button type="button" className="secondary small" onClick={() => setOpen(new Set())}>
          Zbaliť všetko
        </button>
      </div>
      {t.chapters.map((c, i) => (
        <ChapterEditor
          key={c.id}
          chapter={c}
          index={i}
          count={t.chapters.length}
          open={open.has(c.id)}
          known={known}
          toggle={toggle}
          update={update}
          moveChapter={moveChapter}
          removeChapter={removeChapter}
        />
      ))}
      <div className="toolbar travEditAdd">
        <button type="button" className="secondary" onClick={addChapter}>
          + Kapitola
        </button>
      </div>
      <div className="sticky">
        <button type="button" className="secondary" onClick={leave}>
          {changed ? 'Zrušiť' : 'Späť'}
        </button>
        <button type="button" onClick={save} disabled={action.busy || (!changed && !isNew)}>
          {action.busy ? 'Ukladám…' : 'Uložiť sprievodku'}
        </button>
      </div>
    </Shell>
  );
}
