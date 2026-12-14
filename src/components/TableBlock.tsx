import { useState } from 'react';
import { cellResult, columnHeader, formatNumber, isInfoTable, isInputColumn, isRecordTable, isRequiredColumn, parseDecimal, requiredPhotos, ruleTextFor, tableRowResult } from '../lib/protocolLogic';
import type { Answer, FieldDef, TableColumn, TableDef } from '../types';
import { Seg, type InspectionProps } from './Field';
import { PhotoButton, PhotoStrip, type QueuedPhoto } from './Photos';
import { DebouncedText } from './ui';

type Patch = Partial<Omit<Answer, 'photos' | 'fieldId'>>;

function NumberCell({ c, value, disabled, onChange }: { c: TableColumn; value?: number; disabled: boolean; onChange: (v: number | undefined) => void }) {
  const [invalid, setInvalid] = useState(false);
  const verdict = cellResult(c, value);
  return (
    <span className={`cellInput${verdict === 'NOK' ? ' nok' : ''}`}>
      <DebouncedText
        ariaLabel={c.label}
        inputMode="decimal"
        value={value === undefined ? '' : formatNumber(value)}
        disabled={disabled}
        invalid={invalid}
        onCommit={(raw) => {
          const n = parseDecimal(raw);
          if (n === null) return setInvalid(true);
          setInvalid(false);
          onChange(n);
        }}
      />
      {invalid && <small className="required">Zadajte číslo</small>}
    </span>
  );
}

function InputCell({
  c,
  value,
  disabled,
  onChange,
}: {
  c: TableColumn;
  value: string | number | undefined;
  disabled: boolean;
  onChange: (v: string | number | undefined) => void;
}) {
  switch (c.kind) {
    case 'number':
      return <NumberCell c={c} value={typeof value === 'number' ? value : undefined} disabled={disabled} onChange={onChange} />;
    case 'ok_nok':
      return (
        <Seg<string>
          label={c.label}
          value={typeof value === 'string' ? value : undefined}
          disabled={disabled}
          onPick={(v) => onChange(v)}
          options={[
            { value: 'OK', label: 'OK', tone: 'ok' },
            { value: 'NOK', label: 'NOK', tone: 'nok' },
          ]}
        />
      );
    case 'binary': {
      const tone = (v: 0 | 1) => (c.expectedBinary === undefined ? undefined : c.expectedBinary === v ? ('ok' as const) : ('nok' as const));
      return (
        <Seg<number>
          label={c.label}
          value={typeof value === 'number' ? value : undefined}
          disabled={disabled}
          onPick={(v) => onChange(v)}
          options={[
            { value: 1, label: c.oneMeaning || '1', tone: tone(1) },
            { value: 0, label: c.zeroMeaning || '0', tone: tone(0) },
          ]}
        />
      );
    }
    case 'date':
      return (
        <input
          type="date"
          aria-label={c.label}
          value={typeof value === 'string' ? value : ''}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}
        />
      );
    default:
      return (
        <DebouncedText
          ariaLabel={c.label}
          value={typeof value === 'string' ? value : ''}
          disabled={disabled}
          onCommit={(v) => onChange(v.trim() === '' ? undefined : v)}
        />
      );
  }
}

/** Tabuľka kontrolných bodov: každý riadok je jeden bod, stĺpce definuje šablóna. */
export function TableBlock({
  table,
  rows,
  answers,
  locked,
  change,
  addPhotos,
  removePhoto,
  queued,
  light,
  onError,
  inspection,
  rowLocked,
  rowGroup,
}: {
  table: TableDef | undefined;
  rows: FieldDef[];
  answers: Record<string, Answer>;
  locked: boolean;
  /** Riadok inej pracovnej skupiny – len na čítanie */
  rowLocked?: (f: FieldDef) => boolean;
  /** Názov skupiny riadku (pri protokole viacerých skupín) */
  rowGroup?: (f: FieldDef) => string;
  change: (f: FieldDef, patch: Patch) => void;
  addPhotos: (f: FieldDef, blobs: Blob[]) => Promise<void>;
  removePhoto: (f: FieldDef, url: string) => void;
  queued: Record<string, QueuedPhoto[]>;
  light: (url: string) => void;
  onError: (message: string) => void;
  /** Kontrolný bod TK pre riadok (ak ním riadok je) */
  inspection?: (f: FieldDef) => InspectionProps | undefined;
}) {
  if (!table) return <div className="error">Tabuľka tohto bodu chýba v šablóne.</div>;
  const columns = table.columns;
  const anyNA = rows.some((r) => r.allowNA);
  if (isInfoTable(table))
    return (
      <section className="tableBlock">
        <h3>{table.title}</h3>
        <table className="checkTable infoTable">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.id}>{columnHeader(c)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((f) => (
              <tr key={f.id} id={`field-${f.id}`}>
                {columns.map((c) => (
                  <td key={c.id} data-label={columnHeader(c)} className="fixedCell">
                    {c.kind === 'image' && f.referenceImages?.[0] ? (
                      <img className="pictogram" src={f.referenceImages[0].dataUrl} alt={c.label} onClick={() => light(f.referenceImages![0].dataUrl)} />
                    ) : (
                      f.cells?.[c.id] || ''
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    );
  // Evidenčná tabuľka (nič sa nevyhodnocuje): stĺpec Výsledok len ak je potrebný na N/A alebo kontrolný bod TK.
  const record = isRecordTable(table);
  const showResult = !record || anyNA || rows.some((f) => !!inspection?.(f));
  const requiredMark = (c: TableColumn) => record && isRequiredColumn(c, table) && rows.some((r) => r.required);
  return (
    <section className="tableBlock">
      <h3>{table.title}</h3>
      <table className={`checkTable${record ? ' recordTable' : ''}`}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.id}>
                {columnHeader(c)}
                {requiredMark(c) && <span className="requiredMark"> *</span>}
                {c.kind === 'number' && ruleTextFor(c.rule, c.unit) && <small className="colRule">{ruleTextFor(c.rule, c.unit)}</small>}
              </th>
            ))}
            {showResult && <th>{record ? 'Stav' : 'Výsledok'}</th>}
            <th>Foto</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((f) => {
            const lk = locked || !!rowLocked?.(f);
            const a = answers[f.id];
            const isNA = a?.result === 'NA';
            const cells = a?.cells || {};
            const need = requiredPhotos(f, a);
            const photos = a?.photos || [];
            const q = queued[f.id] || [];
            const tk = inspection?.(f);
            const setCell = (c: TableColumn, v: string | number | undefined) => {
              const next = { ...cells };
              if (v === undefined) delete next[c.id];
              else next[c.id] = v;
              change(f, { cells: next, result: tableRowResult(table, next) });
            };
            return [
              <tr key={f.id} id={`field-${f.id}`} className={`${a?.result === 'NOK' ? 'fail' : a?.result === 'OK' ? 'pass' : ''}${lk && !locked ? ' foreign' : ''}`}>
                {columns.map((c) => (
                  <td key={c.id} data-label={columnHeader(c)} className={isInputColumn(c) ? 'inputCell' : 'fixedCell'}>
                    {c.kind === 'fixed' && (f.cells?.[c.id] || '')}
                    {rowGroup && c === columns[0] && <small className="rowGroup">{rowGroup(f)}</small>}
                    {c.kind === 'image' &&
                      (f.referenceImages?.[0] ? (
                        <img className="pictogram" src={f.referenceImages[0].dataUrl} alt={f.referenceImages[0].caption || c.label} onClick={() => light(f.referenceImages![0].dataUrl)} />
                      ) : (
                        f.cells?.[c.id] || ''
                      ))}
                    {isInputColumn(c) && (isNA ? <span className="naText">N/A</span> : <InputCell c={c} value={cells[c.id]} disabled={lk} onChange={(v) => setCell(c, v)} />)}
                  </td>
                ))}
                {showResult && (
                <td data-label={record ? 'Stav' : 'Výsledok'} className="resultCell">
                  {a?.result ? <span className={`badge ${a.result.toLowerCase()}`}>{isNA ? 'N/A' : a.result}</span> : f.required && !record ? <span className="requiredMark">*</span> : ''}
                  {a?.updatedBy && <small className="whoFilled" title={a.updatedBy}>{a.updatedByPn || a.updatedBy}</small>}
                  {tk && (
                    <div className={`tkCell${tk.confirmed ? ' done' : ''}`}>
                      <span className={`badge tk${tk.confirmed ? ' done' : ''}`} title={tk.confirmed ? `Potvrdil ${tk.confirmed.by}, ${new Date(tk.confirmed.at).toLocaleString('sk-SK')}` : 'Kontrolný bod TK – čaká na potvrdenie'}>
                        {tk.confirmed ? `TK ✓ ${tk.confirmed.by}` : 'Kontrolný bod TK'}
                      </span>
                      {tk.canConfirm && (
                        <button type="button" className={tk.confirmed ? 'secondary small' : 'small'} onClick={() => tk.onToggle(!tk.confirmed)}>
                          {tk.confirmed ? 'Zrušiť potvrdenie' : 'Potvrdiť vykonanie'}
                        </button>
                      )}
                    </div>
                  )}
                  {anyNA && f.allowNA && !lk && (
                    <button
                      type="button"
                      className={`naToggle small${isNA ? ' active na' : ''}`}
                      aria-pressed={isNA}
                      onClick={() => change(f, isNA ? { result: tableRowResult(table, cells) } : { result: 'NA' })}
                    >
                      N/A
                    </button>
                  )}
                </td>
                )}
                <td data-label="Foto" className={need > photos.length ? 'photoNeeded' : ''}>
                  {!showResult && a?.updatedBy && <small className="whoFilled" title={a.updatedBy}>{a.updatedByPn || a.updatedBy}</small>}
                  {!lk && <PhotoButton label="+" required={need > 0} onPhotos={(b) => addPhotos(f, b)} onError={onError} />}
                  {(photos.length > 0 || q.length > 0) && <small>{photos.length + q.length}</small>}
                </td>
              </tr>,
              (a?.result === 'NOK' || photos.length > 0 || q.length > 0 || need > photos.length) && (
                <tr key={`${f.id}-detail`} className="rowDetail">
                  <td colSpan={columns.length + (showResult ? 2 : 1)}>
                    {a?.result === 'NOK' && (
                      <DebouncedText
                        ariaLabel={`Popis nezhody – ${f.label}`}
                        multiline
                        rows={2}
                        placeholder={`Popis nezhody – ${f.label}`}
                        value={a.note || ''}
                        disabled={lk}
                        onCommit={(v) => change(f, { note: v.trim() === '' ? undefined : v })}
                      />
                    )}
                    <PhotoStrip photos={photos} queued={q} onOpen={light} onRemove={(url) => removePhoto(f, url)} disabled={lk} />
                    {need > photos.length && <small className="required">Povinná fotografia: minimálne {need}</small>}
                  </td>
                </tr>
              ),
            ];
          })}
        </tbody>
      </table>
    </section>
  );
}
