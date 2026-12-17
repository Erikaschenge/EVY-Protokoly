import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Shell } from '../components/Shell';
import { ErrorBox, Notice, NotFound } from '../components/ui';
import { useAction, useAsync } from '../lib/hooks';
import { parseProtocolCode } from '../lib/protocolCode';
import { requirePermission } from '../lib/session';
import { knownCodesOf, PHASE_LABEL, rowInfo } from '../lib/traveler';
import { templateRepo, travelerTemplateRepo } from '../repository';
import { importTravelerWorkbook } from '../services/travelerImport';
import type { TravelerPhase, TravelerTemplate } from '../types';

const targetOf = (t: TravelerTemplate) =>
  t.kind === 'unit' ? `Jednotka ${t.code.split('.')[0]}` : `Vozidlo ${parseProtocolCode(t.code)?.vehicle || '? (kód sa nedá priradiť)'}`;
const rowCount = (t: TravelerTemplate) => t.chapters.reduce((n, c) => n + c.rows.filter((r) => !r.note).length, 0);

/** Správa šablón sprievodiek opravy (TPV): import z Excelu, fázy kapitol, archivácia. */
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
          if (same && !window.confirm(`Sprievodka ${template.code} už existuje (z dňa ${same.effectiveDate || '?'}). Nahradiť ju importom z dňa ${template.effectiveDate || '?'}?\n\nUž vyplnené sprievodky v súpravách ostávajú podľa pôvodnej šablóny.`)) {
            out.push(`– ${template.code}: preskočené`);
            continue;
          }
          await travelerTemplateRepo.save({ ...template, id: same?.id || template.id }, user.name);
          out.push(`✓ ${template.code} ${template.name} (${rowCount(template)} činností)`, ...warnings.map((w) => `   • ${w}`));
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
      await travelerTemplateRepo.save({ ...t, status }, user.name);
      data.reload();
    });
  const remove = (t: TravelerTemplate) =>
    action.run(async () => {
      requirePermission('template.manage');
      if (!window.confirm(`Odstrániť šablónu sprievodky ${t.code}? Už vyplnené sprievodky v súpravách ostanú (majú vlastnú kópiu).`)) return;
      await travelerTemplateRepo.remove(t.id);
      data.reload();
    });

  return (
    <Shell title="Sprievodky opráv">
      <ErrorBox message={action.error || data.error} onClose={() => action.setError('')} />
      <p className="muted">
        Sprievodka je prehľad všetkých činností opravy vozidla alebo jednotky. Pri vozidle sa zobrazí podľa kódu (660.8-000.S.01 → HV5), sprievodky
        jednotky (660.J-…) pri každej súprave radu 660. Riadky s kódom protokolu ukazujú stav protokolu, ostatné sa potvrdzujú priamo v sprievodke.
      </p>
      <div className="toolbar">
        <button type="button" className="secondary" onClick={() => n('/templates')}>
          ← Správa protokolov
        </button>
        <button type="button" onClick={() => inputRef.current?.click()} disabled={action.busy}>
          {action.busy ? 'Importujem…' : 'Importovať z Excelu (aj viac naraz)'}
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
        <Notice>Zatiaľ nie je importovaná žiadna sprievodka.</Notice>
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
              <tr key={t.id} className={t.status === 'archived' ? 'muted' : ''}>
                <td>
                  <b>{t.code}</b>
                </td>
                <td>{t.name}</td>
                <td>{targetOf(t)}</td>
                <td>{t.effectiveDate || '—'}</td>
                <td>{rowCount(t)}</td>
                <td>{t.status === 'active' ? 'Aktívna' : 'Archivovaná'}</td>
                <td className="rowActions">
                  <button type="button" className="secondary small" onClick={() => n(`/travelers/${t.id}`)}>
                    Zobraziť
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

/** Náhľad šablóny sprievodky; TPV tu mení fázu kapitol (párovanie s kategóriou protokolu). */
export function TravelerTemplatePage() {
  const { id = '' } = useParams();
  const n = useNavigate();
  const data = useAsync(() => Promise.all([travelerTemplateRepo.get(id), templateRepo.list().then((x) => x.map((t) => t.code))]), [id]);
  const action = useAction();
  const [t, setT] = useState<TravelerTemplate>();
  useEffect(() => setT(data.data?.[0]), [data.data]);
  if (data.loading) return <Shell title="Sprievodka">Načítavam…</Shell>;
  if (data.error) return <Shell title="Sprievodka"><ErrorBox message={data.error} /></Shell>;
  if (!t) return <NotFound what="Sprievodka" />;
  const known = knownCodesOf(data.data?.[1] || [], []);
  const changed = JSON.stringify(t) !== JSON.stringify(data.data?.[0]);
  const setPhase = (chapterId: string, phase: TravelerPhase | undefined) =>
    setT({ ...t, chapters: t.chapters.map((c) => (c.id === chapterId ? { ...c, phase } : c)) });
  const save = () =>
    action.run(async () => {
      const user = requirePermission('template.manage');
      await travelerTemplateRepo.save(t, user.name);
      n('/travelers');
    });
  return (
    <Shell title={`${t.code} – ${t.name}`}>
      <ErrorBox message={action.error} onClose={() => action.setError('')} />
      <p className="muted">
        {targetOf(t)} · verzia z dňa {t.effectiveDate || '—'} · {rowCount(t)} činností. Obsah sa mení novým importom z Excelu. Tu sa nastavuje
        <b> fáza kapitoly</b>: k riadkom vstupnej kapitoly sa priraďujú protokoly s kategóriou „Vstup…“, k výstupnej s „Výstup…“, bez fázy akékoľvek.
        <br />
        <span className="travLegend">
          <span className="travProto">kód</span> = protokol je v aplikácii (stav sa preberie) · <span className="travExternal">kód</span> = mimo
          aplikácie (potvrdí sa v sprievodke)
        </span>
      </p>
      {t.notes?.length ? <div className="travNotes preserveLines">{t.notes.join('\n')}</div> : null}
      {t.chapters.map((c) => (
        <details key={c.id} className="travChapter" open>
          <summary>
            <b>{c.number}</b> {c.name}
            <select
              className="phaseSelect"
              value={c.phase || ''}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setPhase(c.id, (e.target.value || undefined) as TravelerPhase | undefined)}
              aria-label={`Fáza kapitoly ${c.number}`}
            >
              <option value="">Fáza: bez (akákoľvek kategória)</option>
              <option value="in">Fáza: {PHASE_LABEL.in}</option>
              <option value="out">Fáza: {PHASE_LABEL.out}</option>
            </select>
          </summary>
          {c.rows.length > 0 && (
            <table className="travTable">
              <thead>
                <tr>
                  <th>Číslo</th>
                  <th>Pracovná činnosť</th>
                  <th>Záznam</th>
                  <th>Vykonal, samokontrola</th>
                  <th>Kontroloval</th>
                </tr>
              </thead>
              <tbody>
                {c.rows.map((r) => {
                  const info = rowInfo(r, known);
                  return r.note ? (
                    <tr key={r.id} className="travNote">
                      <td className="travNum">-</td>
                      <td colSpan={4} className="preserveLines">
                        {r.activity}
                      </td>
                    </tr>
                  ) : (
                    <tr key={r.id} className={info.holdPoint ? 'holdPoint' : ''}>
                      <td className="travNum">{r.number}</td>
                      <td className="preserveLines">{r.activity}</td>
                      <td>
                        {info.protocolCodes.map((x) => (
                          <div key={x} className="travProto">
                            {x}
                          </div>
                        ))}
                        {info.externalRecord && <div className="travExternal">{info.externalRecord}</div>}
                        {info.valueLabel}
                      </td>
                      <td className="preserveLines">
                        {r.executor}
                        {info.decision && <small className="catTag">{info.condition ? `podmienka ${info.condition}` : 'PP'}</small>}
                      </td>
                      <td className="preserveLines">
                        {r.control}
                        {info.checks.length > 0 && <small className="catTag">kontrola povinná</small>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </details>
      ))}
      <div className="sticky">
        <button type="button" className="secondary" onClick={() => n('/travelers')}>
          {changed ? 'Zrušiť' : 'Späť'}
        </button>
        <button type="button" onClick={save} disabled={!changed || action.busy}>
          Uložiť fázy kapitol
        </button>
      </div>
    </Shell>
  );
}
