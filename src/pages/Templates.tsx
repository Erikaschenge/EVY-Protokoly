import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Shell } from '../components/Shell';
import { ErrorBox, Notice, TEMPLATE_STATUS_LABEL } from '../components/ui';
import { useAction, useAsync, useCatalog } from '../lib/hooks';
import { uid, now } from '../lib/ids';
import { APPROVAL_LABEL } from '../lib/labels';
import { requirePermission, useSession } from '../lib/session';
import { parseProtocolCode } from '../lib/protocolCode';
import { validateTemplate } from '../lib/protocolLogic';
import { categoryApprover, categoryRepo, DEFAULT_CATEGORIES, groupRepo, packageRepo, templateRepo } from '../repository';
import { importProtocolWorkbook } from '../services/protocolImport';
import { isTravelerWorkbook } from '../services/travelerImport';
import type { ProtocolCategory, Template } from '../types';

/** Správa kategórií protokolov (Vstupný, Výstupný, Oprava…). */
function CategoryEditor({ items, close, saved }: { items: ProtocolCategory[]; close: () => void; saved: () => void }) {
  const [list, setList] = useState(items);
  const action = useAction();
  // Kto protokoly kategórie schvaľuje, nastavuje len administrátor; názvy a poradie spravuje TPV.
  const isAdmin = useSession()?.role === 'admin';
  const patch = (i: number, p: Partial<ProtocolCategory>) => setList(list.map((c, j) => (j === i ? { ...c, ...p } : c)));
  return (
    <section className="form categoryEditor">
      <h2>Kategórie protokolov</h2>
      <p className="subjectLine">
        Kategória sa vyberá pri pridaní protokolu k vozidlu (napr. vstupná a výstupná skúška toho istého protokolu). Príznak „NOK neprípustný“ znamená, že
        protokol s NOK bráni odovzdaniu súpravy, kým sa skúška nezopakuje bez NOK. „Schvaľuje“ určuje, kto vyplnený protokol potvrdí: kontrolór TK
        (podľa šablóny, s výberovou kontrolou), alebo majster (bez TK – napr. vstupné kontroly ako podklad pre PM); mení ho len administrátor.
        Premenovanie kategórie nezmení už vytvorené protokoly.
      </p>
      <ErrorBox message={action.error} onClose={() => action.setError('')} />
      {list.map((c, i) => (
        <div className="categoryRow" key={i}>
          <input aria-label="Názov kategórie" value={c.name} onChange={(e) => patch(i, { name: e.target.value })} />
          <label className="check">
            <input type="checkbox" checked={!!c.nokNotAllowed} onChange={(e) => patch(i, { nokNotAllowed: e.target.checked })} /> NOK neprípustný
          </label>
          <label className="inlineLabel" title={isAdmin ? undefined : 'Mení len administrátor'}>
            Schvaľuje
            <select
              value={categoryApprover(c)}
              disabled={!isAdmin}
              onChange={(e) => patch(i, { approver: e.target.value as 'tk' | 'foreman' })}
            >
              <option value="tk">kontrolór TK</option>
              <option value="foreman">majster (bez TK)</option>
            </select>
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
  // Stav šablón: aktívne / návrhy / archív – nemiešajú sa v jednom zozname.
  const [statusF, setStatusF] = useState<Template['status']>('active');
  const [picked, setPicked] = useState<string[]>([]);
  // Záložky jednotka · vozidlo podľa číselníka (prekreslia sa po jeho načítaní).
  const catalog = useCatalog();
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
            if (await isTravelerWorkbook(file)) {
              failed.push(`${file.name}: je to import sprievodky – importujte ho v časti „Sprievodky opráv“.`);
              continue;
            }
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
      // Naimportované protokoly sú návrhy – zobraziť ich.
      if (ok.length) setStatusF('draft');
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
  // Automatické záložky: jednotka a vozidlo podľa kódu protokolu (nový import sa zaradí sám).
  const unitOf = (t: Template) => parseProtocolCode(t.code)?.unit || 'Iné';
  const vehicleOf = (t: Template) =>
    t.header.subjectType === 'vehicle_unit' || t.vehicleSeries === 'UNIT' ? 'Celá jednotka' : t.vehicleSeries === 'ALL' || !t.vehicleSeries ? 'Všetky vozidlá' : t.vehicleSeries;
  const VEHICLE_ORDER = [...catalog.vehicleTypes.map((v) => v.code), 'Celá jednotka', 'Všetky vozidlá'];
  const autoKey = (t: Template) => `${unitOf(t)}|${vehicleOf(t)}`;
  const byStatus = ts.filter((t) => t.status === statusF);
  const statusCount = (s: Template['status']) => ts.filter((t) => t.status === s).length;
  const autoTabs = [...new Set(byStatus.map(autoKey))].sort((a, b) => {
    const [ua, va] = a.split('|');
    const [ub, vb] = b.split('|');
    return ua.localeCompare(ub) || (VEHICLE_ORDER.indexOf(va) + 1 || 99) - (VEHICLE_ORDER.indexOf(vb) + 1 || 99);
  });
  const autoLabel = (k: string) => {
    const [u, v] = k.split('|');
    return u === 'Iné' ? `Ostatné – ${v}` : `${u} · ${v}`;
  };
  const visible = selected
    ? [...selected.items]
        .sort((a, b) => a.order - b.order)
        .map((i) => byStatus.find((t) => t.id === i.templateId))
        .filter((x): x is Template => Boolean(x))
    : active.startsWith('auto:')
      ? byStatus.filter((t) => autoKey(t) === active.slice(5))
      : byStatus;
  const q = query.trim().toLowerCase();
  const inCat = (t: Template, c: string) => (c === '-' ? !t.categories?.length : !t.categories?.length || t.categories.includes(c));
  const shown = visible
    .filter((t) => (!cat || inCat(t, cat)) && (!q || `${t.code} ${t.name}`.toLowerCase().includes(q)))
    .sort((a, b) => unitOf(a).localeCompare(unitOf(b)) || VEHICLE_ORDER.indexOf(vehicleOf(a)) - VEHICLE_ORDER.indexOf(vehicleOf(b)) || a.code.localeCompare(b.code, 'sk'));
  // Hromadné úpravy platia len pre vybrané a práve zobrazené protokoly (podľa záložky, kategórie a hľadania).
  const pickedShown = shown.filter((t) => picked.includes(t.id));
  const activatePicked = () =>
    action.run(async () => {
      const user = requirePermission('template.manage');
      const list = pickedShown;
      if (!window.confirm(`Aktivovať ${list.length} protokolov? Aktívne protokoly sa budú ponúkať pri pridávaní do súprav.`)) return;
      const ok: string[] = [];
      const bad: string[] = [];
      for (const t of list) {
        const errors = validateTemplate(t);
        if (errors.length) bad.push(`✗ ${t.code}: ${errors[0]}`);
        else {
          await templateRepo.save({ ...t, status: 'active' }, user.name);
          ok.push(t.code);
        }
      }
      setPicked([]);
      setImportMessage([`Aktivované: ${ok.length} z ${list.length}`, ...bad].join('\n'));
      data.reload();
    });
  const setStatusPicked = (status: Template['status']) =>
    action.run(async () => {
      const user = requirePermission('template.manage');
      const list = pickedShown;
      const what = status === 'archived' ? 'Archivovať' : 'Vrátiť medzi návrhy';
      if (!window.confirm(`${what} ${list.length} protokolov?${status === 'archived' ? ' Archivované sa nebudú ponúkať pri pridávaní do súprav.' : ''}`)) return;
      for (const t of list) await templateRepo.save({ ...t, status }, user.name);
      setPicked([]);
      setImportMessage(`${status === 'archived' ? 'Archivované' : 'Vrátené medzi návrhy'}: ${list.length}`);
      data.reload();
    });
  const removePicked = () =>
    action.run(async () => {
      requirePermission('template.manage');
      const list = pickedShown;
      const sample = list.slice(0, 8).map((t) => `• ${t.code} ${t.name}`);
      const inPacks = packs.filter((pk) => pk.items.some((i) => list.some((t) => t.id === i.templateId)));
      const ok = window.confirm(
        `Natrvalo odstrániť ${list.length} protokolov?\n\n${sample.join('\n')}${list.length > 8 ? `\n… a ďalších ${list.length - 8}` : ''}\n\n` +
          'Protokoly už pridané do súprav ostanú zachované (majú vlastnú kópiu). ' +
          (inPacks.length ? `Z ručných balíkov (${inPacks.map((x) => x.code).join(', ')}) sa tieto protokoly pri zakladaní súpravy vynechajú. ` : '') +
          'Operáciu nemožno vrátiť späť.',
      );
      if (!ok) return;
      await templateRepo.removeMany(list.map((t) => t.id));
      setPicked([]);
      setImportMessage(`Odstránené: ${list.length} protokolov.`);
      data.reload();
    });
  const groupKey = (t: Template) => `${unitOf(t) === 'Iné' ? 'Bez jednotky v kóde' : `Jednotka ${unitOf(t)}`} › ${vehicleOf(t)}`;

  return (
    <Shell title="Správa protokolov">
      <div className="protocolTabs">
        <button type="button" className={active === 'all' ? 'active' : ''} onClick={() => setActive('all')}>
          Všetky protokoly ({byStatus.length})
        </button>
        {autoTabs.map((k) => (
          <button type="button" key={k} className={active === `auto:${k}` ? 'active' : ''} onClick={() => setActive(`auto:${k}`)} title="Automaticky podľa kódu protokolu">
            {autoLabel(k)} ({byStatus.filter((t) => autoKey(t) === k).length})
          </button>
        ))}
        {packs.length > 0 && <span className="tabDivider">Ručné balíky:</span>}
        {packs.map((x) => (
          <button type="button" key={x.id} className={`manualTab${active === x.id ? ' active' : ''}`} onClick={() => setActive(x.id)}>
            {x.name}
          </button>
        ))}
        <button type="button" className="addTab" onClick={() => n('/packages/new')}>
          + Ručný balík
        </button>
      </div>
      <div className="toolbar">
        <button type="button" onClick={() => n('/templates/new')}>
          + Nový protokol
        </button>
        <button type="button" className="secondary" onClick={() => inputRef.current?.click()} disabled={action.busy}>
          Importovať z Excelu (aj viac naraz)
        </button>
        <button type="button" className="secondary" onClick={() => n('/travelers')}>
          Sprievodky opráv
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
        <div className="chips statusChips">
          <b>Stav:</b>
          {(['active', 'draft', 'archived'] as const).map((st) => (
            <button
              type="button"
              key={st}
              className={statusF === st ? 'active' : ''}
              onClick={() => {
                setStatusF(st);
                setPicked([]);
              }}
            >
              {st === 'active' ? 'Aktívne' : st === 'draft' ? 'Návrhy' : 'Archív'} ({statusCount(st)})
            </button>
          ))}
        </div>
        <input placeholder="Hľadať kód alebo názov protokolu" value={query} onChange={(e) => setQuery(e.target.value)} />
        {shown.length > 0 && (
          <div className="assignBar">
            <span>
              {pickedShown.length
                ? `Vybrané: ${pickedShown.length}`
                : statusF === 'draft'
                  ? 'Návrhy na aktiváciu alebo odstránenie označte zaškrtnutím.'
                  : 'Protokoly na hromadnú úpravu označte zaškrtnutím.'}
            </span>
            <button
              type="button"
              className="secondary small"
              onClick={() => setPicked(pickedShown.length === shown.length ? [] : shown.map((t) => t.id))}
            >
              {pickedShown.length === shown.length ? 'Zrušiť výber' : `Vybrať všetky zobrazené (${shown.length})`}
            </button>
            {pickedShown.length > 0 && statusF === 'draft' && (
              <button type="button" disabled={action.busy} onClick={activatePicked}>
                Aktivovať vybrané ({pickedShown.length})
              </button>
            )}
            {pickedShown.length > 0 && statusF === 'active' && (
              <button type="button" className="secondary" disabled={action.busy} onClick={() => setStatusPicked('archived')}>
                Archivovať vybrané ({pickedShown.length})
              </button>
            )}
            {pickedShown.length > 0 && statusF === 'archived' && (
              <button type="button" className="secondary" disabled={action.busy} onClick={() => setStatusPicked('draft')}>
                Vrátiť medzi návrhy ({pickedShown.length})
              </button>
            )}
            {pickedShown.length > 0 && (
              <button type="button" className="danger" disabled={action.busy} onClick={removePicked}>
                Odstrániť vybrané ({pickedShown.length})
              </button>
            )}
          </div>
        )}
        <div className="chips">
          <b>Kategória:</b>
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
      {shown.map((t, i) => (
        <div key={t.id}>
        {(i === 0 || groupKey(shown[i - 1]) !== groupKey(t)) && <h3 className="templateGroup">{groupKey(t)}</h3>}
        <div className="templateRow">
          <div>
            <strong>
              <input
                type="checkbox"
                className="pickBox"
                aria-label={`Vybrať ${t.code}`}
                checked={picked.includes(t.id)}
                onChange={(e) => setPicked(e.target.checked ? [...picked, t.id] : picked.filter((x) => x !== t.id))}
              />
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
