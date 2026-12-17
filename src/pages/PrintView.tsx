import { useNavigate, useParams } from 'react-router-dom';
import { InfoBlock } from '../components/RichText';
import { ErrorBox, Notice, NotFound } from '../components/ui';
import { toBlocks } from '../lib/blocks';
import { useAsync } from '../lib/hooks';
import { cellText, columnHeader, displayValue, evaluates, fieldsFor, isInfoTable, isInputColumn, isRecordTable, performersOf, protocolGroups, ruleText } from '../lib/protocolLogic';
import { groupRepo, protocolRepo, trainsetRepo } from '../repository';
import type { ReactNode } from 'react';
import type { Answer, FieldDef, ProtocolInstance, Signature, TableDef, Template, Trainset, WorkGroup } from '../types';

const Uic = ({ value }: { value: string }) => (
  <div className="uicCells">
    {value
      .replace(/\s/g, '')
      .split('')
      .map((x, i) => (
        <span key={i}>{x}</span>
      ))}
  </div>
);

const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('sk-SK') : '');

const noteText = (a?: Answer) => `${a?.note || ''}${a?.photos?.length ? `${a?.note ? ' • ' : ''}Foto: ${a.photos.length}` : ''}`;
const resultText = (a?: Answer) => (a?.result === 'NA' ? 'N/A' : a?.result || '');

function GenericTable({ fields, t, p, start, pn }: { fields: FieldDef[]; t: Template; p: ProtocolInstance; start: number; pn: boolean }) {
  // Stĺpce podľa toho, aké body blok obsahuje (nie podľa vyplnených hodnôt) – bez prázdnych stĺpcov,
  // napr. vizuálna kontrola len s OK/NOK má Por. | Kontrolný bod | Výsledok | Poznámka.
  const points = t.header.approval === 'points';
  const showRule = fields.some((f) => ruleText(f));
  const showValue = fields.some((f) => f.type !== 'ok_nok');
  const showResult = fields.some((f) => evaluates(f) || f.allowNA || (points && f.inspectionPoint));
  const showNote = showResult || fields.some((f) => f.photoMode === 'always' || f.photoMode === 'optional');
  return (
    <table className="results">
      <thead>
        <tr>
          <th>Por.</th>
          <th>Kontrolný bod</th>
          {showRule && <th>Predpis</th>}
          {showValue && <th>Nameraná hodnota / zistenie</th>}
          {showResult && <th>Výsledok</th>}
          {showNote && <th>Poznámka</th>}
          {pn && <th>Os. č.</th>}
        </tr>
      </thead>
      <tbody>
        {fields.map((f, i) => {
          const a = p.answers[f.id];
          const tk = t.header.approval === 'points' && f.inspectionPoint ? p.inspections?.[f.id] : undefined;
          return (
            <tr key={f.id} className={a?.result === 'NOK' ? 'nokRow' : ''}>
              <td>{f.displayNumber || start + i + 1}</td>
              <td className="preserveLines">{f.label}</td>
              {showRule && <td>{ruleText(f).replace(/^Predpis: /, '')}</td>}
              {showValue && <td>{f.type === 'ok_nok' ? '' : displayValue(f, a)}</td>}
              {showResult && (
                <td className="resultCell">
                  {resultText(a)}
                  {points && f.inspectionPoint && <small className="tkMark">{tk ? `TK ✓ ${tk.by}` : 'TK – nepotvrdené'}</small>}
                </td>
              )}
              {showNote && <td>{noteText(a)}</td>}
              {pn && <td className="pnCell">{a?.updatedByPn || ''}</td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function PrintTable({ table, rows, p, t, pn }: { table: TableDef | undefined; rows: FieldDef[]; p: ProtocolInstance; t: Template; pn: boolean }) {
  if (!table) return null;
  // Stĺpec OK/NOK je zároveň výsledkom riadku – samostatný stĺpec Výsledok sa pridá len ak taký stĺpec chýba.
  const hasVerdictColumn = table.columns.some((c) => c.kind === 'ok_nok');
  const info = isInfoTable(table);
  // Evidenčná tabuľka (nič sa nevyhodnocuje) nemá stĺpec Výsledok, len Poznámku (N/A, kontrolný bod TK).
  const noVerdict = info || hasVerdictColumn || isRecordTable(table);
  const extra = (info ? 0 : noVerdict ? 1 : 2) + (pn && !info ? 1 : 0);
  return (
    <table className="results printCheckTable">
      <thead>
        <tr>
          <th colSpan={table.columns.length + extra} className="tableTitle">
            {table.title}
          </th>
        </tr>
        <tr>
          {table.columns.map((c) => (
            <th key={c.id}>{columnHeader(c)}</th>
          ))}
          {!noVerdict && <th>Výsledok</th>}
          {!info && <th>Poznámka</th>}
          {pn && !info && <th>Os. č.</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((f) => {
          const a = p.answers[f.id];
          return (
            <tr key={f.id} className={a?.result === 'NOK' ? 'nokRow' : ''}>
              {table.columns.map((c) => (
                <td key={c.id} className={isInputColumn(c) ? 'resultCell' : 'fixedCell'}>
                  {c.kind === 'fixed' && (f.cells?.[c.id] || '')}
                  {c.kind === 'image' &&
                    (f.referenceImages?.[0] ? <img className="pictogram" src={f.referenceImages[0].dataUrl} alt={c.label} /> : f.cells?.[c.id] || '')}
                  {isInputColumn(c) && (a?.result === 'NA' ? 'N/A' : cellText(c, a?.cells?.[c.id]))}
                </td>
              ))}
              {!noVerdict && <td className="resultCell">{resultText(a)}</td>}
              {!info && (
              <td>
                {noteText(a)}
                {t.header.approval === 'points' && f.inspectionPoint && (
                  <small className="tkMark">{p.inspections?.[f.id] ? `TK ✓ ${p.inspections[f.id].by}` : 'TK – nepotvrdené'}</small>
                )}
              </td>
              )}
              {pn && !info && <td className="pnCell">{a?.updatedByPn || ''}</td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function SignCell({ sig, fallbackName, fallbackAt }: { sig?: Signature; fallbackName?: string; fallbackAt?: string }) {
  const name = sig?.name || fallbackName || '';
  return (
    <td className="signCell">
      <div>
        <span>Meno:</span> {name}
      </div>
      <div>
        <span>Os. č.:</span> {sig?.personalNumber || ''}
      </div>
      <div>
        <span>Dňa:</span> {fmtDate(sig?.at || fallbackAt)}
      </div>
      <div className="signatureLine">
        <span>Podpis:</span>
      </div>
    </td>
  );
}

export function PrintView() {
  const { sid = '', pid = '' } = useParams();
  const n = useNavigate();
  const data = useAsync(() => Promise.all([trainsetRepo.get(sid), protocolRepo.get(sid, pid), groupRepo.list().catch(() => [])]), [sid, pid]);
  if (data.loading) return <Notice>Pripravujem náhľad…</Notice>;
  if (data.error) return <ErrorBox message={data.error} />;
  const [s, p, groups = []] = data.data || [];
  if (!s || !p) return <NotFound what="Protokol" />;
  if (!p.templateSnapshot) return <Notice>Šablóna protokolu neexistuje, náhľad nemožno zostaviť.</Notice>;
  return (
    <PrintDocument
      s={s}
      p={p}
      groups={groups}
      actions={
        <>
          <button type="button" className="secondary" onClick={() => n(`/sets/${s.id}/protocol/${p.id}`)}>
            Späť na protokol
          </button>
          <button type="button" onClick={() => window.print()}>
            Vytlačiť / Uložiť PDF
          </button>
        </>
      }
    />
  );
}

/** Tlačový výstup protokolu (používa ho tlač aj náhľad v editore šablóny). */
export function PrintDocument({ s, p, groups, actions }: { s: Trainset; p: ProtocolInstance; groups: WorkGroup[]; actions?: ReactNode }) {
  const t = p.templateSnapshot!;
  const vehicles = p.vehicleId ? s.vehicles.filter((v) => v.id === p.vehicleId) : s.vehicles;
  const vehicleType = p.vehicleId
    ? vehicles[0]?.vehicleType || ''
    : [...new Set(s.vehicles.map((v) => v.vehicleType).filter(Boolean))].join(', ') || 'Jednotka';
  const fields = fieldsFor(t);
  const withPhotos = fields.filter((f) => p.answers[f.id]?.photos?.length);
  const devices = p.measuringDevices.filter((m) => m.name.trim() || m.inventoryNumber.trim());
  // Kto skúšku vykonal: uložené pri odovzdaní, inak priebežne z vyplnených bodov (viac profesií).
  const performers = p.performers?.length ? p.performers : performersOf(p);
  // Stĺpec „Os. č.“ pri bodoch, ak protokol vypĺňalo viac pracovníkov.
  const showPn = performers.length > 1;
  // Kategória bez TK (napr. vstupné kontroly): protokol potvrdzuje majster, bez výberovej kontroly.
  const byForeman = p.approver === 'foreman';
  const approval = byForeman ? 'protocol' : t.header.approval || 'none';
  const spotPercent = byForeman ? 0 : t.header.spotCheckPercent || 0;
  const groupName = (protocolGroups(t) || [])
    .map((id) => groups.find((g) => g.id === id)?.name)
    .filter(Boolean)
    .join(', ');
  // Celkové vyhodnotenie: ak protokol obsahuje bod „Vyhodnotenie“ s výberom, použije sa ten; inak podľa NOK.
  const verdictField = fields.find((f) => f.type === 'single_choice' && /vyhodnoten/i.test(f.label));
  const anyNok = Object.values(p.answers).some((a) => a.result === 'NOK');
  const verdictText = verdictField
    ? ''
    : p.status === 'closed'
      ? anyNok
        ? 'Nevyhovel (musí sa opakovať)'
        : 'Vyhovel'
      : '';

  return (
    <div className="printPage">
      {p.status !== 'closed' && <div className="watermark">NÁHĽAD – ROZPRACOVANÝ DOKUMENT</div>}
      <div className="docTop">
        <div className="printLogo">
          <img src="./zos-trnava-logo.png" alt="ŽOS Trnava" />
        </div>
        <div className="docTitle">
          <b>{t.header.subtitle || 'Protokol'}</b>
          <strong>{t.name}</strong>
        </div>
        <div className="version">
          Šablóna {t.code}, verzia {t.version}
          <br />
          platná od: <b>{t.header.templateEffectiveDate}</b>
        </div>
      </div>
      <table className="headerTable">
        <tbody>
          <tr>
            <td>Zákazník</td>
            <th colSpan={3}>{s.customer}</th>
            <td>Druh vozidla</td>
            <th>{vehicleType}</th>
            <td>Rad</td>
            <th>{(p.vehicleId && vehicles[0]?.series) || s.series}</th>
          </tr>
          {vehicles.map((v) => (
            <tr key={v.id}>
              <td>Výrobné číslo {vehicles.length > 1 ? v.roleCode : ''}</td>
              <th colSpan={3}>{v.serialNumber}</th>
              <td>UIC číslo {vehicles.length > 1 ? v.roleCode : ''}</td>
              <td colSpan={3}>
                <Uic value={v.uic} />
              </td>
            </tr>
          ))}
          <tr>
            <td>Druh zákazky</td>
            <th colSpan={2}>{s.orderTypes.join(' ')}</th>
            <td>Hlásenie č.</td>
            <th>{p.reportNumber}</th>
            <td>Protokol č.</td>
            <th colSpan={2}>{p.protocolNumber}</th>
          </tr>
          <tr>
            <td>Rozsah zákazky</td>
            <th colSpan={2}>{s.orderScopes.join(' ')}</th>
            <td>ECM F2</td>
            <th>{s.ecmF2}</th>
            <td>Kategória (druh)</td>
            <th colSpan={2}>{p.protocolType}</th>
          </tr>
        </tbody>
      </table>

      {devices.length > 0 && (
        <table className="results devicesTable">
          <thead>
            <tr>
              <th>Použité meradlo</th>
              <th>Evidenčné číslo</th>
            </tr>
          </thead>
          <tbody>
            {devices.map((m) => (
              <tr key={m.id}>
                <td>{m.name}</td>
                <td>{m.inventoryNumber}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {(() => {
        // Po sebe idúce bežné body jednej sekcie sa tlačia v jednej tabuľke.
        type Group = { kind: 'fields'; section: string; fields: FieldDef[] } | Exclude<ReturnType<typeof toBlocks>[number], { kind: 'field' }>;
        const groupsOut: Group[] = [];
        for (const block of toBlocks(fields)) {
          const last = groupsOut[groupsOut.length - 1];
          if (block.kind === 'field') {
            if (last?.kind === 'fields' && last.section === block.field.section) last.fields.push(block.field);
            else groupsOut.push({ kind: 'fields', section: block.field.section, fields: [block.field] });
          } else groupsOut.push(block);
        }
        let counter = 0;
        let lastSection = '';
        return groupsOut.map((g, i) => {
          const section = g.kind === 'fields' ? g.section : g.kind === 'table' ? g.rows[0].section : g.field.section;
          const heading = section !== lastSection ? <h3 className="printSectionTitle">{section}</h3> : null;
          lastSection = section;
          let body;
          if (g.kind === 'info') body = <InfoBlock title={g.field.label} text={g.field.help} />;
          else if (g.kind === 'table') body = <PrintTable table={g.table} rows={g.rows} p={p} t={t} pn={showPn} />;
          else {
            body = <GenericTable fields={g.fields} t={t} p={p} start={counter} pn={showPn} />;
            counter += g.fields.length;
          }
          // Krátky blok sa cez zlom strany nedelí; dlhý (napr. tabuľka so 60 riadkami) sa delí po riadkoch,
          // inak by ho prehliadač celý presunul na ďalšiu stranu a prvá strana by ostala prázdna.
          const size = g.kind === 'table' ? g.rows.length : g.kind === 'fields' ? g.fields.length : 1;
          return (
            <div key={i} className={`printBlock${size > 12 ? ' long' : ''}`}>
              {heading}
              {body}
            </div>
          );
        });
      })()}

      {verdictText && (
        <div className="verdictBox">
          <b>Vyhodnotenie skúšky:</b> {verdictText}
        </div>
      )}

      <table className="results signatures">
        <thead>
          <tr>
            <th>Skúšku vykonal a vyhodnotil{groupName ? ` (${groupName})` : ''}</th>
            {spotPercent > 0 && <th>Skúšku kontroloval (výberová kontrola {spotPercent} %)</th>}
            {approval !== 'none' && <th>{byForeman ? 'Protokol potvrdil (majster)' : 'Doklad kontroloval (TK)'}</th>}
          </tr>
        </thead>
        <tbody>
          <tr>
            {performers.length > 1 ? (
              <td className="signCell multi">
                {performers.map((x, i) => (
                  <div key={i} className="signPerson">
                    <div>
                      <span>Meno:</span> {x.name}
                      {x.personalNumber ? ` • Os. č. ${x.personalNumber}` : ''}
                      {x.at ? ` • ${fmtDate(x.at)}` : ''}
                    </div>
                    <div className="signatureLine">
                      <span>Podpis:</span>
                    </div>
                  </div>
                ))}
              </td>
            ) : (
              <SignCell
                sig={p.signatures?.performed}
                fallbackName={p.submittedBy || (approval === 'none' ? p.closedBy : undefined) || performers[0]?.name}
                fallbackAt={p.submittedAt || p.closedAt}
              />
            )}
            {spotPercent > 0 &&
              (p.spotCheckRequired ? (
                <SignCell sig={p.signatures?.spotCheck} />
              ) : (
                <td className="signCell muted">Protokol nebol vybraný na výberovú kontrolu.</td>
              ))}
            {approval !== 'none' && <SignCell sig={p.signatures?.approved} fallbackName={p.approvedBy} fallbackAt={p.approvedAt} />}
          </tr>
        </tbody>
      </table>

      {withPhotos.length > 0 && (
        <section className="photoAppendix">
          <h2>Fotodokumentácia</h2>
          {withPhotos.map((f) => (
            <div key={f.id} className="appendixItem">
              <b>
                {f.displayNumber ? `${f.displayNumber} ` : ''}
                {f.label}
              </b>
              <div className="appendixPhotos">
                {p.answers[f.id].photos!.map((url, i) => (
                  <img key={url} src={url} alt={`${f.label} – fotografia ${i + 1}`} />
                ))}
              </div>
            </div>
          ))}
        </section>
      )}

      {actions && <div className="printActions">{actions}</div>}
    </div>
  );
}
