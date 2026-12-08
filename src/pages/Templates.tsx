import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Shell } from '../components/Shell';
import { ErrorBox, Notice, TEMPLATE_STATUS_LABEL } from '../components/ui';
import { useAction, useAsync } from '../lib/hooks';
import { uid, now } from '../lib/ids';
import { APPROVAL_LABEL } from '../lib/labels';
import { requirePermission } from '../lib/session';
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

  const runImport = (file?: File) =>
    action.run(async () => {
      if (!file) return;
      setImportMessage('Načítavam súbor…');
      try {
        const { template, warnings } = await importProtocolWorkbook(file, groups);
        const existing = ts.find((x) => x.code === template.code);
        if (existing && !window.confirm(`Protokol ${template.code} už existuje. Importovať ho ako nový návrh?`)) {
          setImportMessage('Import bol zrušený.');
          return;
        }
        await templateRepo.save(template, requirePermission('template.manage').name);
        data.reload();
        setImportMessage(
          [`Importovaný protokol ${template.code}: ${template.fields.length} kontrolných bodov (ako návrh).`, ...warnings].join('\n'),
        );
      } catch (e) {
        setImportMessage('');
        throw e;
      } finally {
        if (inputRef.current) inputRef.current.value = '';
      }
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
  const shown = visible.filter((t) => (!cat || inCat(t, cat)) && (!q || `${t.code} ${t.name}`.toLowerCase().includes(q)));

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
          Importovať z Excelu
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
        <input ref={inputRef} hidden type="file" accept=".xlsx,.xls" onChange={(e) => runImport(e.target.files?.[0] || undefined)} />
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
          <button type="button" className={!cat ? 'active' : ''} onClick={() => setCat('')}>
            Všetky ({visible.length})
          </button>
          {categories.map((c) => (
            <button type="button" key={c.name} className={cat === c.name ? 'active' : ''} onClick={() => setCat(c.name)}>
              {c.name} ({visible.filter((t) => inCat(t, c.name)).length})
            </button>
          ))}
          <button type="button" className={cat === '-' ? 'active' : ''} onClick={() => setCat('-')} title="Šablóny bez zaradenia platia pre všetky kategórie">
            Nezaradené ({visible.filter((t) => inCat(t, '-')).length})
          </button>
          <button type="button" className="secondary small" onClick={() => setEditCats(!editCats)}>
            Spravovať kategórie
          </button>
        </div>
      </div>
      {!shown.length && !data.loading && <Notice>Žiadny protokol nevyhovuje výberu.</Notice>}
      {shown.map((t) => (
        <div className="templateRow" key={t.id}>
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
      ))}
      {!data.loading && !visible.length && <div className="empty">Táto záložka zatiaľ neobsahuje žiadny protokol.</div>}
    </Shell>
  );
}
