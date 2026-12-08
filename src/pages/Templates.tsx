import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Shell } from '../components/Shell';
import { ErrorBox, Notice, TEMPLATE_STATUS_LABEL } from '../components/ui';
import { useAction, useAsync } from '../lib/hooks';
import { uid, now } from '../lib/ids';
import { APPROVAL_LABEL } from '../lib/labels';
import { requirePermission } from '../lib/session';
import { parseProtocolCode } from '../lib/protocolCode';
import { categoryRepo, DEFAULT_CATEGORIES, groupRepo, packageRepo, templateRepo } from '../repository';
import { importProtocolWorkbook } from '../services/protocolImport';
import type { ProtocolCategory, Template } from '../types';

/** Správa kategórií protokolov (Vstupný, Výstupný, Oprava…). */
function CategoryEditor({ items, close, saved }: { items: ProtocolCategory[]; close: () => void; saved: () => void }) {
  const [list, setList] = useState(items);
  const action = useAction();
  const patch = (i: number, p: Partial<ProtocolCategory>) => setList(list.map((c, j) => (j === i ? { ...c, ...p } : c)));
  return (
    <section className="form categoryEditor">
      <h2>Kategórie protokolov</h2>
      <p className="subjectLine">
        Kategória sa vyberá pri pridaní protokolu k vozidlu (napr. vstupná a výstupná skúška toho istého protokolu). Príznak „NOK neprípustný“ znamená, že
        protokol s NOK bráni odovzdaniu súpravy, kým sa skúška nezopakuje bez NOK. Premenovanie kategórie nezmení už vytvorené protokoly.
      </p>
      <ErrorBox message={action.error} onClose={() => action.setError('')} />
      {list.map((c, i) => (
        <div className="categoryRow" key={i}>
          <input aria-label="Názov kategórie" value={c.name} onChange={(e) => patch(i, { name: e.target.value })} />
          <label className="check">
            <input type="checkbox" checked={!!c.nokNotAllowed} onChange={(e) => patch(i, { nokNotAllowed: e.target.checked })} /> NOK neprípustný
          </label>
          <button type="button" className="secondary small" disabled={i === 0} onClick={() => setList([...list.slice(0, i - 1), list[i], list[i - 1], ...list.slice(i + 1)])}>
            ↑
          </button>
          <button type="button" className="danger small" onClick={() => setList(list.filter((_, j) => j !== i))}>
            Odstrániť
          </button>
        </div>
      ))}
      <div className="toolbar">
        <button type="button" className="secondary" onClick={() => setList([...list, { name: '' }])}>
          + Kategória
        </button>
        <button type="button" className="secondary" onClick={close}>
          Zrušiť
        </button>
        <button
          type="button"
          disabled={action.busy}
          onClick={() =>
            action.run(async () => {
              requirePermission('template.manage');
              if (!list.some((c) => c.name.trim())) throw new Error('Zadajte aspoň jednu kategóriu.');
              await categoryRepo.save(list);
              saved();
            })
          }
        >
          Uložiť kategórie
        </button>
      </div>
    </section>
  );
}

export function TemplateList() {
  const n = useNavigate();
  const data = useAsync(() => Promise.all([templateRepo.list(), packageRepo.list(), groupRepo.list()]), []);
  const [active, setActive] = useState('all');
  const [cat, setCat] = useState('');
  const [unitF, setUnitF] = useState('');
  const [vehicleF, setVehicleF] = useState('');
  const [query, setQuery] = useState('');
  const [editCats, setEditCats] = useState(false);
  const cats = useAsync(() => categoryRepo.list(), []);
  const categories = cats.data || DEFAULT_CATEGORIES;
  const [importMessage, setImportMessage] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const action = useAction();
  const ts = data.data?.[0] || [];
  const packs = data.data?.[1] || [];
  const groups = data.data?.[2] || [];

  /** Import jedného alebo viacerých Excelov naraz – chybný súbor nezastaví ostatné, na konci súhrn. */
  const runImport = (list?: FileList | null) =>
    action.run(async () => {
      const files = Array.from(list || []);
      if (!files.length) return;
      const user = requirePermission('template.manage');
      const ok: string[] = [];
      const failed: string[] = [];
      const notes: string[] = [];
      const codes = new Set(ts.map((x) => x.code));
      let duplicates: 'ask' | 'import' | 'skip' = 'ask';
      try {
        for (const [i, file] of files.entries()) {
          setImportMessage(`Importujem ${i + 1}/${files.length}: ${file.name}…`);
          try {
            const { template, warnings } = await importProtocolWorkbook(file, groups);
            if (codes.has(template.code)) {
              if (duplicates === 'ask') {
                const many = files.length > 1;
                duplicates = window.confirm(
                  `Protokol ${template.code} už existuje.${many ? ' Platí pre všetky už existujúce protokoly v tomto importe.' : ''}\n\n` +
                    'OK = importovať ako nový návrh, Zrušiť = preskočiť.',
                )
                  ? 'import'
                  : 'skip';
              }
              if (duplicates === 'skip') {
                notes.push(`${file.name}: preskočený – protokol ${template.code} už existuje.`);
                continue;
              }
            }
            await templateRepo.save(template, user.name);
            codes.add(template.code);
            ok.push(`${template.code} ${template.name} – ${template.fields.length} bodov`);
            notes.push(...warnings.map((w) => `${template.code}: ${w}`));
          } catch (e) {
            failed.push(`${file.name}: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
      } finally {
        if (inputRef.current) inputRef.current.value = '';
        data.reload();
      }
      setImportMessage(
        [
          `Importované ako návrh: ${ok.length} z ${files.length}`,
          ...ok.map((x) => `✓ ${x}`),
          ...(failed.length ? ['', `Nepodarilo sa: ${failed.length}`, ...failed.map((x) => `✗ ${x}`)] : []),
          ...(notes.length ? ['', 'Upozornenia:', ...notes.map((x) => `• ${x}`)] : []),
        ].join('\n'),
      );
    });
  const selected = packs.find((x) => x.id === active);
  const visible = selected
    ? [...selected.items]
        .sort((a, b) => a.order - b.order)
        .map((i) => ts.find((t) => t.id === i.templateId))
        .filter((x): x is Template => Boolean(x))
    : ts;
  const q = query.trim().toLowerCase();
  const inCat = (t: Template, c: string) => (c === '-' ? !t.categories?.length : !t.categories?.length || t.categories.includes(c));
  // Jednotka podľa kódu (660/661), vozidlo podľa príslušnosti šablóny (HV5, VV5, VV6, HV6, celá jednotka).
  const unitOf = (t: Template) => parseProtocolCode(t.code)?.unit || 'Iné';
  const vehicleOf = (t: Template) =>
    t.header.subjectType === 'vehicle_unit' || t.vehicleSeries === 'UNIT' ? 'Celá jednotka' : t.vehicleSeries === 'ALL' || !t.vehicleSeries ? 'Všetky vozidlá' : t.vehicleSeries;
  const VEHICLE_ORDER = ['HV5', 'VV5', 'VV6', 'HV6', 'Celá jednotka', 'Všetky vozidlá'];
  const byOrder = (list: string[], order: string[]) =>
    [...new Set(list)].sort((a, b) => ((order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99)) || a.localeCompare(b, 'sk'));
  const units = byOrder(visible.map(unitOf), ['660', '661']);
  const inUnit = visible.filter((t) => !unitF || unitOf(t) === unitF);
  const vehicles = byOrder(inUnit.map(vehicleOf), VEHICLE_ORDER);
  const shown = inUnit
    .filter((t) => (!vehicleF || vehicleOf(t) === vehicleF) && (!cat || inCat(t, cat)) && (!q || `${t.code} ${t.name}`.toLowerCase().includes(q)))
    .sort((a, b) => unitOf(a).localeCompare(unitOf(b)) || VEHICLE_ORDER.indexOf(vehicleOf(a)) - VEHICLE_ORDER.indexOf(vehicleOf(b)) || a.code.localeCompare(b.code, 'sk'));
  const groupKey = (t: Template) => `${unitOf(t) === 'Iné' ? 'Bez jednotky v kóde' : `Jednotka ${unitOf(t)}`} › ${vehicleOf(t)}`;

  return (
    <Shell title="Správa protokolov">
      <div className="protocolTabs">
        <button type="button" className={active === 'all' ? 'active' : ''} onClick={() => setActive('all')}>
          Všetky protokoly
        </button>
        {packs.map((x) => (
          <button type="button" key={x.id} className={active === x.id ? 'active' : ''} onClick={() => setActive(x.id)}>
            {x.name}
          </button>
        ))}
        <button type="button" className="addTab" onClick={() => n('/packages/new')}>
          + Pridať vozeň / jednotku
        </button>
      </div>
      <div className="toolbar">
        <button type="button" onClick={() => n('/templates/new')}>
          + Nový protokol
        </button>
        <button type="button" className="secondary" onClick={() => inputRef.current?.click()} disabled={action.busy}>
          Importovať z Excelu (aj viac naraz)
        </button>
        {selected && (
          <>
            <button type="button" className="secondary" onClick={() => n(`/packages/${selected.id}`)}>
              Upraviť záložku
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() =>
                action.run(async () => {
                  const copy = {
                    ...selected,
                    id: uid(),
                    code: `${selected.code}-COPY`,
                    name: `${selected.name} – kópia`,
                    status: 'draft' as const,
                    items: selected.items.map((x) => ({ ...x, id: uid() })),
                    updatedAt: now(),
                  };
                  await packageRepo.save(copy);
                  data.reload();
                  setActive(copy.id);
                })
              }
            >
              Duplikovať záložku
            </button>
            <button
              type="button"
              className="danger"
              onClick={() =>
                action.run(async () => {
                  if (!window.confirm('Odstrániť záložku? Protokoly zostanú zachované.')) return;
                  await packageRepo.remove(selected.id);
                  setActive('all');
                  data.reload();
                })
              }
            >
              Odstrániť záložku
            </button>
          </>
        )}
        <a className="upload" href="./EVY-Predloha-importu-protokolu.xlsx" download>
          Stiahnuť predlohu
        </a>
        <input ref={inputRef} hidden type="file" multiple accept=".xlsx,.xls" onChange={(e) => runImport(e.target.files)} />
      </div>
      <ErrorBox message={action.error || data.error} onClose={() => action.setError('')} />
      {importMessage && <p className="notice preline">{importMessage}</p>}
      {data.loading && !ts.length && <Notice>Načítavam protokoly…</Notice>}
      {editCats && (
        <CategoryEditor
          items={categories}
          close={() => setEditCats(false)}
          saved={() => {
            setEditCats(false);
            cats.reload();
          }}
        />
      )}
      <div className="categoryFilter">
        <input placeholder="Hľadať kód alebo názov protokolu" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="chips">
          <b>Jednotka:</b>
          <button type="button" className={!unitF ? 'active' : ''} onClick={() => { setUnitF(''); setVehicleF(''); }}>
            Všetky ({visible.length})
          </button>
          {units.map((u) => (
            <button type="button" key={u} className={unitF === u ? 'active' : ''} onClick={() => { setUnitF(u); setVehicleF(''); }}>
              {u} ({visible.filter((t) => unitOf(t) === u).length})
            </button>
          ))}
        </div>
        <div className="chips">
          <b>Vozidlo:</b>
          <button type="button" className={!vehicleF ? 'active' : ''} onClick={() => setVehicleF('')}>
            Všetky ({inUnit.length})
          </button>
          {vehicles.map((v) => (
            <button type="button" key={v} className={vehicleF === v ? 'active' : ''} onClick={() => setVehicleF(v)}>
              {v} ({inUnit.filter((t) => vehicleOf(t) === v).length})
            </button>
          ))}
        </div>
        <div className="chips">
          <b>Kategória:</b>
          <button type="button" className={!cat ? 'active' : ''} onClick={() => setCat('')}>
            Všetky
          </button>
          {categories.map((c) => (
            <button type="button" key={c.name} className={cat === c.name ? 'active' : ''} onClick={() => setCat(c.name)}>
              {c.name} ({inUnit.filter((t) => (!vehicleF || vehicleOf(t) === vehicleF) && inCat(t, c.name)).length})
            </button>
          ))}
          <button type="button" className={cat === '-' ? 'active' : ''} onClick={() => setCat('-')} title="Šablóny bez zaradenia platia pre všetky kategórie">
            Nezaradené ({inUnit.filter((t) => (!vehicleF || vehicleOf(t) === vehicleF) && inCat(t, '-')).length})
          </button>
          <button type="button" className="secondary small" onClick={() => setEditCats(!editCats)}>
            Spravovať kategórie
          </button>
        </div>
      </div>
      {!shown.length && !data.loading && <Notice>Žiadny protokol nevyhovuje výberu.</Notice>}
      {shown.map((t, i) => (
        <div key={t.id}>
        {(i === 0 || groupKey(shown[i - 1]) !== groupKey(t)) && <h3 className="templateGroup">{groupKey(t)}</h3>}
        <div className="templateRow">
          <div>
            <strong>
              {t.code} • {t.name}
            </strong>
            <span>
              {t.header.subjectType === 'vehicle_unit' ? 'Celá jednotka' : t.vehicleSeries === 'ALL' ? 'Všetky vozidlá' : t.vehicleSeries || 'Bez príslušnosti'}{' '}
              • verzia {t.version} • {t.fields.length} bodov • {TEMPLATE_STATUS_LABEL[t.status] || t.status}
              {t.groupId ? ` • ${groups.find((g) => g.id === t.groupId)?.name || 'neznáma skupina'}` : ''}
              {t.header.approval && t.header.approval !== 'none' ? ` • ${APPROVAL_LABEL[t.header.approval]}` : ''}
            </span>
            <span className="catTags">
              {(t.categories?.length ? t.categories : ['všetky kategórie']).map((c) => (
                <small className="catTag" key={c}>
                  {c}
                </small>
              ))}
            </span>
            {t.updatedBy && (
              <small>
                Upravil {t.updatedBy}, {new Date(t.updatedAt).toLocaleDateString('sk-SK')}
              </small>
            )}
          </div>
          <div>
            <button type="button" className="secondary" onClick={() => n(`/templates/${t.id}`)}>
              Upraviť
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() =>
                action.run(async () => {
                  const x = await templateRepo.duplicate(t, requirePermission('template.manage').name);
                  n(`/templates/${x.id}`);
                })
              }
            >
              Duplikovať
            </button>
            {t.status === 'draft' && (
              <button
                type="button"
                className="danger"
                onClick={() =>
                  action.run(async () => {
                    if (!window.confirm('Odstrániť návrh? Existujúce protokoly z neho zostanú zachované.')) return;
                    await templateRepo.remove(t.id);
                    data.reload();
                  })
                }
              >
                Odstrániť
              </button>
            )}
          </div>
        </div>
        </div>
      ))}
      {!data.loading && !visible.length && <div className="empty">Táto záložka zatiaľ neobsahuje žiadny protokol.</div>}
    </Shell>
  );
}
