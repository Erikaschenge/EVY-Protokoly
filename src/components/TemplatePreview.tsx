import { useEffect, useState } from 'react';
import { toBlocks } from '../lib/blocks';
import { fieldsFor } from '../lib/protocolLogic';
import { PrintDocument } from '../pages/PrintView';
import type { Answer, FieldDef, ProtocolInstance, Template, Trainset, WorkGroup } from '../types';
import { Field } from './Field';
import { InfoBlock } from './RichText';
import { TableBlock } from './TableBlock';
import { Lightbox } from './ui';

type Patch = Partial<Omit<Answer, 'photos' | 'fieldId'>>;

/** Ukážková súprava pre náhľad – vozidlá podľa šablóny. */
function previewSet(t: Template): Trainset {
  const unit = t.header.subjectType === 'vehicle_unit';
  const slots = unit ? t.header.vehicleSlots : [{ id: 'vehicle', roleCode: t.vehicleSeries === 'ALL' ? 'HV5' : t.vehicleSeries || 'Vozidlo', label: '', vehicleType: '' }];
  return {
    id: 'preview',
    name: 'Ukážková súprava',
    customer: 'Zákazník',
    orderNumber: '—',
    orderTypes: [],
    orderScopes: [],
    ecmF2: '',
    series: '660',
    status: 'active',
    vehicles: slots.map((s, i) => ({
      id: s.id,
      roleCode: s.roleCode,
      label: s.label || s.roleCode,
      vehicleType: s.vehicleType || '',
      series: s.roleCode,
      serialNumber: `xxx.xxx-${i + 1}`,
      uic: '',
    })),
    protocolIndex: {},
    createdAt: '',
    updatedAt: '',
  };
}

/**
 * Náhľad šablóny počas úprav: vyskúšanie vypĺňania (nič sa neukladá) a tlačový výstup.
 * Zobrazuje aktuálny, ešte neuložený stav editora.
 */
export function TemplatePreview({ template, groups, close }: { template: Template; groups: WorkGroup[]; close: () => void }) {
  const [tab, setTab] = useState<'fill' | 'print'>('fill');
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [section, setSection] = useState('');
  const [light, setLight] = useState<string>();
  const [note, setNote] = useState('');
  const fields = fieldsFor(template);
  const sections = [...new Set(fields.map((f) => f.section))];
  const current = sections.includes(section) ? section : sections[0] || '';
  const set = previewSet(template);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !light) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close, light]);

  const change = (f: FieldDef, patch: Patch) =>
    setAnswers((a) => ({ ...a, [f.id]: { ...a[f.id], ...patch, fieldId: f.id, updatedAt: new Date().toISOString(), updatedBy: 'Náhľad' } }));
  const noPhotos = async () => setNote('V náhľade sa fotografie neukladajú – tlačidlo funguje až v skutočnom protokole.');

  const protocol: ProtocolInstance = {
    id: 'preview',
    trainsetId: set.id,
    templateId: template.id,
    templateSnapshot: template,
    subjectType: template.header.subjectType,
    vehicleId: template.header.subjectType === 'vehicle_unit' ? undefined : set.vehicles[0]?.id,
    order: 1,
    status: 'in_progress',
    protocolNumber: '',
    reportNumber: '',
    protocolType: 'Vstupný',
    measuringDevices: [],
    answers,
    history: [],
    createdAt: '',
    updatedAt: '',
  };
  const sectionImages = template.sectionImages?.[current] || [];
  const filled = Object.keys(answers).length;

  return (
    <div className="previewOverlay" role="dialog" aria-modal="true" aria-label="Náhľad protokolu">
      <div className="previewBar">
        <strong>Náhľad: {template.name || 'bez názvu'}</strong>
        <div className="protocolTabs">
          <button type="button" className={tab === 'fill' ? 'active' : ''} onClick={() => setTab('fill')}>
            Vypĺňanie
          </button>
          <button type="button" className={tab === 'print' ? 'active' : ''} onClick={() => setTab('print')}>
            Tlač
          </button>
        </div>
        {filled > 0 && (
          <button type="button" className="secondary small" onClick={() => setAnswers({})}>
            Vymazať vyplnené ({filled})
          </button>
        )}
        <button type="button" onClick={close}>
          Zavrieť náhľad
        </button>
      </div>
      <p className="previewNote">
        Náhľad zobrazuje aktuálny stav editora vrátane neuložených zmien. Vyplnené hodnoty sa nikam neukladajú – slúžia len na vyskúšanie
        vyhodnotenia a tlače.
      </p>
      {note && (
        <p className="notice previewNote" onClick={() => setNote('')}>
          {note}
        </p>
      )}
      {tab === 'fill' ? (
        <div className="previewBody">
          {!fields.length && <div className="empty">Šablóna zatiaľ nemá žiadne body.</div>}
          {sections.length > 1 && (
            <div className="chips previewSections">
              {sections.map((x) => (
                <button type="button" key={x} className={x === current ? 'active' : ''} onClick={() => setSection(x)}>
                  {x}
                </button>
              ))}
            </div>
          )}
          {sectionImages.length > 0 && (
            <div className="chapterReference">
              {sectionImages.map((x) => (
                <figure key={x.id} onClick={() => setLight(x.dataUrl)}>
                  <img src={x.dataUrl} alt={x.caption || x.name} />
                  <figcaption>{x.caption || x.name}</figcaption>
                </figure>
              ))}
            </div>
          )}
          <div className="previewFields">
            {toBlocks(fields.filter((f) => f.section === current)).map((block, i) => {
              if (block.kind === 'info') return <InfoBlock key={block.field.id} title={block.field.label} text={block.field.help} />;
              if (block.kind === 'table')
                return (
                  <TableBlock
                    key={`${block.tableId}-${i}`}
                    table={block.table}
                    rows={block.rows}
                    answers={answers}
                    locked={false}
                    change={change}
                    addPhotos={noPhotos}
                    removePhoto={() => undefined}
                    queued={{}}
                    light={setLight}
                    onError={setNote}
                  />
                );
              const f = block.field;
              return (
                <Field
                  key={f.id}
                  f={f}
                  a={answers[f.id]}
                  locked={false}
                  change={(patch) => change(f, patch)}
                  addPhotos={noPhotos}
                  removePhoto={() => undefined}
                  queued={[]}
                  light={setLight}
                  onError={setNote}
                  inspection={
                    template.header.approval === 'points' && f.inspectionPoint ? { canConfirm: false, onToggle: () => undefined } : undefined
                  }
                />
              );
            })}
          </div>
        </div>
      ) : (
        <div className="previewBody">
          <PrintDocument s={set} p={protocol} groups={groups} />
        </div>
      )}
      {light && <Lightbox src={light} close={() => setLight(undefined)} />}
    </div>
  );
}
