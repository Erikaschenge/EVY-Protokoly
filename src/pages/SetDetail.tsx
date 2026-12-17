import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Shell } from '../components/Shell';
import { ErrorBox, Notice, NotFound, Status } from '../components/ui';
import { useAction, useAsync } from '../lib/hooks';
import { uid } from '../lib/ids';
import { inMyGroups } from '../lib/permissions';
import { progressByVehicle, readiness } from '../lib/readiness';
import { requirePermission, useCan, useSession } from '../lib/session';
import { ProgressCounts, ReadinessPanel } from './Readiness';
import { categoryRepo, DEFAULT_CATEGORIES, findingRepo, newProtocol, protocolRepo, templateRepo, trainsetRepo, travelerTemplateRepo, vehicleNumbers } from '../repository';
import { unitTravelers, vehicleTravelers } from '../lib/traveler';
import { AssignDialog } from '../components/AssignDialog';
import { canDeleteProtocol, isAssignedTo, nokBlocks, protocolGroups, summarize, unassignedGroups } from '../lib/protocolLogic';
import { fitsUnit } from '../lib/protocolCode';
import { getCatalog } from '../lib/catalog';
import { autoProtocols } from '../lib/autoPackage';
import type { ProtocolSummary, Template, Trainset, TrainsetMeta, TravelerTemplate, VehicleIdentity } from '../types';
import { SetProgress } from './Dashboard';
import { validateSet } from './NewSet';

function templatesFor(ts: Template[], vehicle: VehicleIdentity | undefined) {
  return ts.filter((t) =>
    vehicle
      ? t.header.subjectType === 'single_vehicle' && (t.vehicleSeries === vehicle.roleCode || t.vehicleSeries === 'ALL' || t.vehicleSeries === '')
      : t.header.subjectType === 'vehicle_unit' || t.vehicleSeries === 'UNIT',
  );
}

/** Protokoly vozidla zoskupené podľa kategórie (druhu). */
function ProtocolList({
  items,
  categories,
  open,
  remove,
  canRemove,
  selected,
  toggle,
}: {
  items: ProtocolSummary[];
  categories: string[];
  open: (p: ProtocolSummary) => void;
  remove: (p: ProtocolSummary) => void;
  canRemove: boolean;
  /** Výber na hromadné pridelenie (len pre majstra) */
  selected?: Set<string>;
  toggle?: (p: ProtocolSummary) => void;
}) {
  const typeOf = (p: ProtocolSummary) => p.protocolType || 'Vstupný';
  const present = [...new Set(items.map(typeOf))].sort((a, b) => {
    const ia = categories.indexOf(a);
    const ib = categories.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b, 'sk');
  });
  const row = (p: ProtocolSummary) =>
    p.templateMissing ? (
      <div className="orphanProtocol" key={p.id}>
        <div>
          <strong>Neznáma šablóna</strong>
          <small>Protokol bol vytvorený zo šablóny, ktorá už neexistuje, a nedá sa vyplniť. Odkaz možno bezpečne odobrať.</small>
        </div>
        {canRemove && (
          <button className="danger" type="button" onClick={() => remove(p)}>
            Odstrániť zo súpravy
          </button>
        )}
      </div>
    ) : (
      <div className={`protocolRow${p.repeatedBy ? ' replaced' : ''}`} key={p.id}>
        {toggle && (
          <input
            type="checkbox"
            aria-label={`Vybrať ${p.templateName} na pridelenie`}
            checked={!!selected?.has(p.id)}
            disabled={p.status === 'closed' || p.status === 'review'}
            onChange={() => toggle(p)}
          />
        )}
        <button type="button" onClick={() => open(p)}>
          <span>
            {p.templateName}
            {p.protocolNumber && <small> • č. {p.protocolNumber}</small>}
            {p.spotCheck && (
              <small className={`spotTag${p.spotCheck === 'done' ? ' done' : ''}`}>
                {p.spotCheck === 'done' ? 'výberová kontrola TK ✓' : 'výberová kontrola TK'}
              </small>
            )}
            {p.nok > 0 && <small className="warn"> • {p.nok} NOK</small>}
            {p.repeatOf && <small> • opakovaná skúška</small>}
            {p.repeatedBy && <small> • nahradený opakovanou skúškou</small>}
            {nokBlocks(p) && p.status === 'closed' && <small className="warn"> • treba zopakovať</small>}
            <small className="assignees">
              {p.assignees?.length ? `👤 ${p.assignees.map((a) => a.name).join(', ')}` : p.status !== 'closed' ? 'nepridelený' : ''}
              {!!p.assignees?.length && p.status !== 'closed' && unassignedGroups(p).length > 0 && (
                <span className="warn"> • chýba pracovník ďalšej skupiny</span>
              )}
            </small>
          </span>
          <Status value={p.status} />
        </button>
      </div>
    );
  return (
    <div className="protocolList">
      {present.map((cat) => (
        <div key={cat} className="protocolGroup">
          {present.length > 1 || cat !== 'Vstupný' ? <h4>{cat}</h4> : null}
          {items.filter((p) => typeOf(p) === cat).map(row)}
        </div>
      ))}
      {!items.length && <small>Žiadne protokoly</small>}
    </div>
  );
}

const metaOf = (s: Trainset): TrainsetMeta => ({
  name: s.name,
  customer: s.customer,
  orderNumber: s.orderNumber,
  orderTypes: s.orderTypes,
  orderScopes: s.orderScopes,
  ecmF2: s.ecmF2,
  series: s.series,
  status: s.status,
  vehicles: s.vehicles,
});

/** Tlačidlá sprievodiek opravy (vozidla alebo jednotky). */
function TravelerButtons({ list, open }: { list: TravelerTemplate[]; open: (t: TravelerTemplate) => void }) {
  if (!list.length) return null;
  return (
    <div className="travelerButtons">
      {list.map((t) => (
        <button key={t.id} type="button" className="secondary small" onClick={() => open(t)} title={t.name}>
          {t.name} <small>{t.code}</small>
        </button>
      ))}
    </div>
  );
}

export function SetDetail() {
  const { id = '' } = useParams();
  const n = useNavigate();
  const set = useAsync(() => trainsetRepo.get(id), [id]);
  const templates = useAsync(() => templateRepo.list(), []);
  // Bez pravidiel v0.12 (travelerTemplates) sa sprievodky len nezobrazia – súprava funguje ďalej.
  const travelers = useAsync(() => travelerTemplateRepo.list().catch(() => []), []);
  const action = useAction();
  const [vehicleId, setVehicleId] = useState('unit');
  const [templateId, setTemplateId] = useState('');
  const [category, setCategory] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [assigning, setAssigning] = useState<ProtocolSummary[]>();
  const cats = useAsync(() => categoryRepo.list(), []);
  const [draft, setDraft] = useState<TrainsetMeta>();
  // Vozidlá pridané ručne („Iné“) majú polia Označenie a Druh, aj keď sa označenie zhoduje s číselníkom.
  const [manualIds, setManualIds] = useState<string[]>([]);
  const can = useCan();
  const me = useSession();
  const showReadiness = can('readiness.view');
  const findings = useAsync(() => (showReadiness ? findingRepo.list() : Promise.resolve([])), [showReadiness, id]);

  if (set.loading && !set.data)
    return (
      <Shell title="Načítavam">
        <Notice>Načítavam súpravu…</Notice>
      </Shell>
    );
  if (set.error)
    return (
      <Shell title="Súprava">
        <ErrorBox message={set.error} />
        <button type="button" className="secondary" onClick={set.reload}>
          Skúsiť znova
        </button>
      </Shell>
    );
  const s = set.data;
  if (!s)
    return (
      <Shell title="Súprava">
        <NotFound what="Záznam súpravy" />
      </Shell>
    );

  // Ponúkajú sa len aktívne šablóny skupín používateľa (majster 2309 nepridá protokol inej skupiny).
  const active = (templates.data || []).filter((x) => x.status === 'active' && inMyGroups(me, protocolGroups(x)));
  const selectedVehicle = vehicleId === 'unit' ? undefined : s.vehicles.find((v) => v.id === vehicleId);
  const allProtocols = Object.values(s.protocolIndex).sort((a, b) => a.order - b.order);
  const categories = cats.data || DEFAULT_CATEGORIES;
  const currentCategory = categories.find((c) => c.name === category) || categories[0];
  // Šablóny pre vybrané vozidlo, kategóriu a jednotku súpravy (protokoly 661.x sa v súprave 660 neponúkajú).
  const forSubject = templatesFor(active, selectedVehicle).filter(
    (t) => (!t.categories?.length || t.categories.includes(currentCategory.name)) && fitsUnit(t, s),
  );
  // Šablóna, ktorá je už k vozidlu (alebo jednotke) v tejto kategórii pridelená, sa druhýkrát pridať nedá.
  const assigned = (t: Template) => {
    const vid = t.header.subjectType === 'vehicle_unit' ? undefined : selectedVehicle?.id;
    return allProtocols.some(
      (p) => p.templateId === t.id && (p.vehicleId || '') === (vid || '') && (p.protocolType || 'Vstupný') === currentCategory.name,
    );
  };
  const available = forSubject.filter((t) => !assigned(t));
  const selectedTemplate = available.find((t) => t.id === templateId) || available[0];
  // Pracovník vidí len protokoly, ktoré mu pridelil majster; ostatní protokoly svojich skupín.
  const onlyAssigned = me?.role === 'worker';
  const index = allProtocols.filter((p) => (onlyAssigned ? isAssignedTo(p, me.id) : inMyGroups(me, p.groupIds || p.groupId)));
  const hiddenCount = allProtocols.length - index.length;
  const byVehicle = (vid: string) => index.filter((p) => p.vehicleId === vid);
  const unit = index.filter((p) => !p.vehicleId || !s.vehicles.some((v) => v.id === p.vehicleId));
  const openProtocol = (p: ProtocolSummary) => n(`/sets/${s.id}/protocol/${p.id}`);
  const canAssign = can('protocol.assign');
  const labelOf = (p: ProtocolSummary) => {
    const v = s.vehicles.find((x) => x.id === p.vehicleId);
    return `${v ? v.roleCode || v.label : 'Jednotka'} – ${p.templateCode} ${p.templateName}`;
  };
  const listProps = {
    categories: categories.map((c) => c.name),
    open: openProtocol,
    remove: (p: ProtocolSummary) => removeOrphan(p),
    canRemove: can('protocol.delete'),
    selected: canAssign ? selected : undefined,
    toggle: canAssign
      ? (p: ProtocolSummary) =>
          setSelected((x) => {
            const next = new Set(x);
            if (next.has(p.id)) next.delete(p.id);
            else next.add(p.id);
            return next;
          })
      : undefined,
  };
  const chosen = index.filter((p) => selected.has(p.id));
  // Súhrn protokolov vozidla podľa toho, čo používateľ vidí (svoje skupiny).
  const progress = progressByVehicle({ ...s, protocolIndex: Object.fromEntries(index.map((p) => [p.id, p])) });

  const addProtocol = () =>
    action.run(async () => {
      const user = requirePermission('protocol.add');
      if (!selectedTemplate) throw new Error('Pre vybraný predmet nie je dostupná aktívna šablóna.');
      const vid = selectedTemplate.header.subjectType === 'vehicle_unit' ? undefined : selectedVehicle?.id;
      if (selectedTemplate.header.subjectType === 'single_vehicle' && !vid) throw new Error('Vyberte vozidlo.');
      // Kontrola aj proti aktuálnemu stavu na serveri (dvaja používatelia naraz).
      const fresh = await trainsetRepo.get(s.id);
      const dup = Object.values(fresh?.protocolIndex || {}).some(
        (p) => p.templateId === selectedTemplate.id && (p.vehicleId || '') === (vid || '') && (p.protocolType || 'Vstupný') === currentCategory.name,
      );
      if (dup) {
        set.reload();
        throw new Error(`Protokol ${selectedTemplate.code} (${currentCategory.name}) je už k tomuto predmetu pridelený.`);
      }
      const order = Math.max(0, ...allProtocols.map((p) => p.order)) + 1;
      await protocolRepo.add(s.id, [
        newProtocol(s.id, selectedTemplate, vid, order, user.name, { category: currentCategory, numbers: vehicleNumbers(s, vid) }),
      ]);
      setTemplateId('');
      set.reload();
    });

  // Automatický balík: všetky chýbajúce protokoly zvolenej kategórie pre všetky vozidlá súpravy (podľa kódu protokolu).
  const autoMissing = autoProtocols(active, s, [currentCategory]);
  const addCategory = () =>
    action.run(async () => {
      const user = requirePermission('protocol.add');
      const fresh = await trainsetRepo.get(s.id);
      const items = autoProtocols(active, fresh || s, [currentCategory]);
      if (!items.length) throw new Error(`Všetky protokoly kategórie „${currentCategory.name}“ sú už pridelené.`);
      if (!window.confirm(`Pridať ${items.length} protokolov kategórie „${currentCategory.name}“ ku všetkým vozidlám súpravy?`)) return;
      let order = Math.max(0, ...Object.values(fresh?.protocolIndex || {}).map((p) => p.order));
      await protocolRepo.add(
        s.id,
        items.map((a) =>
          newProtocol(s.id, a.template, a.vehicleId, ++order, user.name, { category: a.category, numbers: vehicleNumbers(fresh || s, a.vehicleId) }),
        ),
      );
      set.reload();
    });

  /** Hromadné odstránenie vybraných protokolov – majster len nezačaté protokoly svojej skupiny, ostatné sa preskočia. */
  const removeChosen = () =>
    action.run(async () => {
      const ok = chosen.filter((p) => canDeleteProtocol(me, p));
      const skipped = chosen.filter((p) => !ok.includes(p));
      if (!ok.length) throw new Error('Medzi vybranými nie je protokol, ktorý môžete odstrániť (len nezačaté protokoly svojej skupiny).');
      const list = ok.slice(0, 10).map((p) => `• ${labelOf(p)}`).join('\n');
      const more = ok.length > 10 ? `\n… a ďalších ${ok.length - 10}` : '';
      const skip = skipped.length ? `\n\nPreskočí sa ${skipped.length} (začaté, uzatvorené alebo inej skupiny).` : '';
      const assigned = ok.filter((p) => p.assignees?.length).length;
      const assignedNote = assigned ? `\n${assigned} z nich je už pridelených pracovníkom.` : '';
      if (!window.confirm(`Odstrániť ${ok.length} protokolov zo súpravy?\n\n${list}${more}${assignedNote}${skip}\n\nOperáciu nemožno vrátiť späť.`)) return;
      let removed = 0;
      for (const summary of ok) {
        const p = await protocolRepo.get(s.id, summary.id);
        if (!p) continue;
        // Kontrola podľa aktuálneho stavu (medzitým ho mohol niekto začať vypĺňať).
        if (!canDeleteProtocol(me, summarize(p))) continue;
        await protocolRepo.remove(p);
        removed++;
      }
      setSelected(new Set());
      set.reload();
      if (removed < ok.length) throw new Error(`Odstránené: ${removed} z ${ok.length}. Ostatné medzitým niekto začal vypĺňať.`);
    });

  const removeOrphan = (summary: ProtocolSummary) =>
    action.run(async () => {
      requirePermission('protocol.delete');
      if (!window.confirm('Odstrániť tento neplatný protokol zo súpravy?')) return;
      const p = await protocolRepo.get(s.id, summary.id);
      if (p) await protocolRepo.remove(p);
      set.reload();
    });

  const saveDraft = () =>
    action.run(async () => {
      if (!draft) return;
      requirePermission('set.manage');
      const problem = validateSet(draft);
      if (problem) throw new Error(problem);
      const removedVehicles = s.vehicles.filter((v) => !draft.vehicles.some((x) => x.id === v.id));
      const affected = allProtocols.filter((p) => removedVehicles.some((v) => v.id === p.vehicleId));
      if (removedVehicles.length) {
        const closed = affected.filter((p) => p.status === 'closed').length;
        const msg =
          `Odstránia sa vozidlá ${removedVehicles.map((v) => v.roleCode || v.label).join(', ')}` +
          (affected.length ? ` a ${affected.length} priradených protokolov${closed ? ` (z toho ${closed} uzatvorených)` : ''} vrátane fotografií.` : '.') +
          ' Túto operáciu nemožno vrátiť späť.';
        if (!window.confirm(msg)) return;
      }
      for (const summary of affected) {
        const p = await protocolRepo.get(s.id, summary.id);
        if (p) await protocolRepo.remove(p);
      }
      await trainsetRepo.updateMeta(s.id, draft);
      // Zmenené číslo hlásenia / protokolu vozidla sa prenesie do jeho neuzatvorených protokolov.
      for (const v of draft.vehicles) {
        const old = s.vehicles.find((x) => x.id === v.id);
        if (!old) continue;
        const changed: { protocolNumber?: string; reportNumber?: string } = {};
        if ((v.protocolNumber || '') !== (old.protocolNumber || '')) changed.protocolNumber = v.protocolNumber || '';
        if ((v.reportNumber || '') !== (old.reportNumber || '')) changed.reportNumber = v.reportNumber || '';
        if (!Object.keys(changed).length) continue;
        const ids = allProtocols.filter((p) => p.vehicleId === v.id && p.status !== 'closed').map((p) => p.id);
        if (ids.length) await protocolRepo.setNumbers(s.id, ids, changed);
      }
      setDraft(undefined);
      set.reload();
    });

  const deleteSet = () =>
    action.run(async () => {
      requirePermission('set.delete');
      const findings = await trainsetRepo.countFindings(s.id);
      const closed = allProtocols.filter((p) => p.status === 'closed').length;
      const msg =
        `Odstrániť celú zákazku ${s.name}? Odstráni sa ${s.vehicles.length} vozidiel, ${allProtocols.length} protokolov` +
        `${closed ? ` (z toho ${closed} uzatvorených)` : ''}` +
        `${findings ? ` a ${findings} evidovaných chýb` : ''} vrátane všetkých fotografií. Túto operáciu nemožno vrátiť späť.`;
      if (!window.confirm(msg)) return;
      await trainsetRepo.remove(s.id);
      n('/', { replace: true });
    });

  const patchVehicle = (vid: string, patch: Partial<VehicleIdentity>) =>
    draft && setDraft({ ...draft, vehicles: draft.vehicles.map((v) => (v.id === vid ? { ...v, ...patch } : v)) });
  const catalogType = (v: { id: string; roleCode: string }) =>
    !manualIds.includes(v.id) && !!v.roleCode && getCatalog().vehicleTypes.some((t) => t.code === v.roleCode);
  /** Pridá vozidlo typu z číselníka (prázdne označenie = vyplní sa ručne). */
  const addVehicle = (code: string) => {
    const base = draft || metaOf(s);
    const type = getCatalog().vehicleTypes.find((x) => x.code === code);
    const id = uid();
    if (!code) setManualIds((x) => [...x, id]);
    setDraft({
      ...base,
      vehicles: [
        ...base.vehicles,
        { id, roleCode: code, label: code || 'Nové vozidlo', vehicleType: type?.name || '', series: code || s.series, serialNumber: '', uic: '' },
      ],
    });
  };
  const list = (draft?.vehicles || s.vehicles) as VehicleIdentity[];

  return (
    <Shell title={`${s.name} • zákazka ${s.orderNumber}`}>
      <div className="toolbar">
        {draft ? (
          <>
            <button type="button" className="secondary" onClick={() => setDraft(undefined)} disabled={action.busy}>
              Zrušiť úpravy
            </button>
            <button type="button" onClick={saveDraft} disabled={action.busy}>
              {action.busy ? 'Ukladám…' : 'Uložiť zmeny'}
            </button>
          </>
        ) : (
          can('set.manage') && (
            <button type="button" className="secondary" onClick={() => setDraft(metaOf(s))}>
              Upraviť zákazku
            </button>
          )
        )}
        {can('set.manage') && (
          <select
            value=""
            aria-label="Pridať vozidlo"
            className="addVehicleSelect"
            onChange={(e) => e.target.value && addVehicle(e.target.value === '-' ? '' : e.target.value)}
          >
            <option value="">+ Pridať vozidlo…</option>
            {getCatalog()
              .vehicleTypes.filter((t) => !list.some((v) => v.roleCode === t.code))
              .map((t) => (
                <option key={t.code} value={t.code}>
                  {t.code}
                  {t.name ? ` – ${t.name}` : ''}
                </option>
              ))}
            <option value="-">Iné (vyplniť ručne)</option>
          </select>
        )}
        {!draft && can('set.delete') && (
          <button type="button" className="danger" onClick={deleteSet} disabled={action.busy}>
            Odstrániť zákazku
          </button>
        )}
      </div>
      <ErrorBox message={action.error || templates.error} onClose={() => action.setError('')} />
      {draft ? (
        <div className="form grid2 editOrder">
          <label>
            Označenie súpravy
            <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </label>
          <label>
            Číslo zákazky
            <input value={draft.orderNumber} onChange={(e) => setDraft({ ...draft, orderNumber: e.target.value })} />
          </label>
          <label>
            Zákazník
            <input value={draft.customer} onChange={(e) => setDraft({ ...draft, customer: e.target.value })} />
          </label>
          <label>
            Rad jednotky
            <input value={draft.series} onChange={(e) => setDraft({ ...draft, series: e.target.value })} />
          </label>
          <label>
            ECM F2
            <input value={draft.ecmF2} onChange={(e) => setDraft({ ...draft, ecmF2: e.target.value })} />
          </label>
          <label>
            Stav
            <select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as Trainset['status'] })}>
              <option value="active">Aktívna</option>
              <option value="review">Na overenie</option>
              <option value="closed">Uzatvorená</option>
            </select>
          </label>
          <label>
            Druh zákazky
            <input
              value={draft.orderTypes.join(', ')}
              onChange={(e) => setDraft({ ...draft, orderTypes: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })}
            />
          </label>
          <label>
            Rozsah zákazky
            <input
              value={draft.orderScopes.join(', ')}
              onChange={(e) => setDraft({ ...draft, orderScopes: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })}
            />
          </label>
        </div>
      ) : (
        <div className="setSummary">
          <div>
            <b>{s.customer}</b>
            <span>Rad {s.series}</span>
          </div>
          <div>
            <b>{s.orderTypes.join(', ')}</b>
            <span>{s.orderScopes.join(', ')}</span>
          </div>
          <SetProgress set={s} />
        </div>
      )}

      {!draft && can('protocol.add') && (
        <section className="addProtocol">
          <h2>Pridať protokol alebo sprievodku</h2>
          <select
            aria-label="Predmet protokolu"
            value={vehicleId}
            onChange={(e) => {
              setVehicleId(e.target.value);
              setTemplateId('');
            }}
          >
            <option value="unit">Celá jednotka</option>
            {s.vehicles.map((v) => (
              <option value={v.id} key={v.id}>
                {v.roleCode || v.label} – {v.serialNumber}
              </option>
            ))}
          </select>
          <select
            aria-label="Kategória"
            value={currentCategory.name}
            onChange={(e) => {
              setCategory(e.target.value);
              setTemplateId('');
            }}
          >
            {categories.map((c) => (
              <option value={c.name} key={c.name}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Šablóna"
            value={selectedTemplate?.id || ''}
            onChange={(e) => setTemplateId(e.target.value)}
            disabled={!available.length}
          >
            {!available.length && (
              <option value="">
                {templates.loading
                  ? 'Načítavam šablóny…'
                  : forSubject.length
                    ? 'Všetky protokoly tejto kategórie sú už pridelené'
                    : 'Žiadna vhodná aktívna šablóna'}
              </option>
            )}
            {available.map((t) => (
              <option value={t.id} key={t.id}>
                {t.code} – {t.name}
              </option>
            ))}
          </select>
          <button type="button" onClick={addProtocol} disabled={!available.length || action.busy}>
            Pridať
          </button>
          <div className="autoAdd">
            <button type="button" className="secondary" onClick={addCategory} disabled={!autoMissing.length || action.busy}>
              Pridať všetky protokoly kategórie „{currentCategory.name}“ ({autoMissing.length})
            </button>
            <small>Ku všetkým vozidlám súpravy podľa kódu protokolu; už pridelené sa preskočia.</small>
          </div>
        </section>
      )}

      {showReadiness && !draft && findings.data && <ReadinessPanel set={s} state={readiness(s, findings.data)} />}
      {canAssign && !draft && (
        <div className="assignBar">
          <span>
            {chosen.length
              ? `Vybrané protokoly: ${chosen.length}`
              : 'Protokoly na pridelenie pracovníkom alebo na odstránenie označte zaškrtnutím.'}
          </span>
          {chosen.length > 0 && (
            <>
              <button type="button" className="secondary small" onClick={() => setSelected(new Set())}>
                Zrušiť výber
              </button>
              <button type="button" onClick={() => setAssigning(chosen)}>
                Prideliť vybrané ({chosen.length})
              </button>
              <button type="button" className="danger" disabled={action.busy} onClick={removeChosen}>
                Odstrániť vybrané ({chosen.length})
              </button>
            </>
          )}
        </div>
      )}
      {onlyAssigned && !index.length && <Notice>V tejto súprave vám zatiaľ nebol pridelený žiadny protokol. Prideľuje ich majster.</Notice>}
      {!onlyAssigned && hiddenCount > 0 && (
        <Notice>Zobrazené sú protokoly vašej pracovnej skupiny. Ďalších {hiddenCount} protokolov patrí iným skupinám.</Notice>
      )}
      <h2>Vozidlá súpravy</h2>
      <div className="vehicleGrid detail">
        {list.map((v) => (
          <section key={v.id}>
            {draft ? (
              <>
                {/* Vozidlo z číselníka: označenie a druh sú dané typom; ručne len vozidlo mimo číselníka. */}
                {catalogType(v) ? (
                  <h3>
                    {v.roleCode}
                    {v.vehicleType && <small> • {v.vehicleType}</small>}
                  </h3>
                ) : (
                  <>
                    <label>
                      Označenie
                      <input
                        value={v.roleCode}
                        onChange={(e) => patchVehicle(v.id, { roleCode: e.target.value, label: e.target.value, series: e.target.value })}
                      />
                    </label>
                    <label>
                      Druh vozidla
                      <input value={v.vehicleType} onChange={(e) => patchVehicle(v.id, { vehicleType: e.target.value })} />
                    </label>
                  </>
                )}
                <label>
                  Výrobné číslo
                  <input value={v.serialNumber} onChange={(e) => patchVehicle(v.id, { serialNumber: e.target.value })} />
                </label>
                <label>
                  UIC
                  <input value={v.uic} onChange={(e) => patchVehicle(v.id, { uic: e.target.value })} />
                </label>
                <label>
                  Číslo hlásenia
                  <input value={v.reportNumber || ''} onChange={(e) => patchVehicle(v.id, { reportNumber: e.target.value })} />
                </label>
                <label>
                  Číslo protokolu <small>(nepovinné)</small>
                  <input value={v.protocolNumber || ''} onChange={(e) => patchVehicle(v.id, { protocolNumber: e.target.value })} />
                </label>
                <button
                  type="button"
                  className="danger small"
                  onClick={() => {
                    const n = allProtocols.filter((p) => p.vehicleId === v.id).length;
                    if (n && !window.confirm(`Odstrániť vozidlo ${v.roleCode || v.label}? Po uložení zmien sa odstráni aj ${n} jeho protokolov.`)) return;
                    setDraft({ ...draft, vehicles: draft.vehicles.filter((x) => x.id !== v.id) });
                  }}
                >
                  Odstrániť vozidlo
                </button>
              </>
            ) : (
              <>
                <h3>{v.roleCode || v.label}</h3>
                <p>
                  {v.vehicleType} • rad <b>{v.series}</b>
                </p>
                <p>
                  Výrobné číslo: <b>{v.serialNumber}</b>
                </p>
                <p>
                  UIC: <b>{v.uic}</b>
                </p>
                <p>
                  Hlásenie č.: <b>{v.reportNumber || '—'}</b>
                  {v.protocolNumber ? (
                    <>
                      {' '}
                      • Protokol č.: <b>{v.protocolNumber}</b>
                    </>
                  ) : null}
                </p>
                {progress.find((x) => x.vehicleId === v.id) && <ProgressCounts p={progress.find((x) => x.vehicleId === v.id)!} />}
                {can('traveler.view') && (
                  <TravelerButtons list={vehicleTravelers(travelers.data || [], v.roleCode)} open={(t) => n(`/sets/${s.id}/traveler/${t.id}/${v.id}`)} />
                )}
                <ProtocolList items={byVehicle(v.id)} {...listProps} />
              </>
            )}
          </section>
        ))}
      </div>
      {draft && <Notice>Nové alebo upravené vozidlá sa uložia až tlačidlom „Uložiť zmeny“.</Notice>}
      <h2>Protokoly celej jednotky</h2>
      {can('traveler.view') && <TravelerButtons list={unitTravelers(travelers.data || [], s)} open={(t) => n(`/sets/${s.id}/traveler/${t.id}/unit`)} />}
      <ProtocolList items={unit} {...listProps} />
      {assigning && (
        <AssignDialog
          trainsetId={s.id}
          protocols={assigning}
          label={labelOf}
          close={() => setAssigning(undefined)}
          done={() => {
            setAssigning(undefined);
            setSelected(new Set());
            set.reload();
          }}
        />
      )}
    </Shell>
  );
}
