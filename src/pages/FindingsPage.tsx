import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PhotoButton, PhotoStrip, useQueuedPhotos } from '../components/Photos';
import { Shell } from '../components/Shell';
import { DebouncedText, ErrorBox, Lightbox, Notice, NotFound } from '../components/ui';
import { errorMessage } from '../lib/errors';
import { useAction, useAsync } from '../lib/hooks';
import { FINDING_CATEGORIES, FINDING_STATUS_LABEL, isFindingDone, PRIORITY_LABEL } from '../lib/labels';
import { ASSIGNABLE_ROLES, inMyGroups, ROLE_LABEL } from '../lib/permissions';
import { requirePermission, requireUser, useCan, useSession } from '../lib/session';
import { refreshTasks } from '../lib/taskStore';
import { findingRepo, groupRepo, trainsetRepo, userRepo, type NewFindingInput } from '../repository';
import type { Finding, FindingHistoryEntry, FindingPriority, FindingStatus, Trainset, WorkGroup } from '../types';

const HISTORY_LABEL: Record<FindingHistoryEntry['action'], string> = {
  ...FINDING_STATUS_LABEL,
  created: 'Vytvorené',
  edited: 'Upravené údaje',
  assessed: 'Technické posúdenie',
  reassigned: 'Zmena pridelenia',
  verified: 'Overené',
};

export function FindingsPage() {
  const n = useNavigate();
  const user = useSession();
  const can = useCan();
  const data = useAsync(() => Promise.all([findingRepo.list(), trainsetRepo.list(), groupRepo.list()]), []);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  const [priority, setPriority] = useState('all');
  const [mine, setMine] = useState(false);
  const items = (data.data?.[0] || []).filter((x) => inMyGroups(user, x.groupId));
  const sets = data.data?.[1] || [];
  const groups = data.data?.[2] || [];
  const filtered = items.filter((x) => {
    const set = sets.find((s) => s.id === x.trainsetId);
    const vehicle = set?.vehicles.find((v) => v.id === x.vehicleId);
    const hay = [x.number, x.labelNumber, x.location, x.category, x.description, x.assignedToName, set?.name, set?.orderNumber, vehicle?.roleCode]
      .join(' ')
      .toLowerCase();
    return (
      hay.includes(q.toLowerCase()) &&
      (status === 'all' || (status === 'open' ? !isFindingDone(x.status) : x.status === status)) &&
      (priority === 'all' || x.priority === priority) &&
      (!mine || x.assignedTo === user?.id)
    );
  });
  const open = items.filter((x) => !isFindingDone(x.status)).length;
  const myOpen = items.filter((x) => x.assignedTo === user?.id && ['assigned', 'rejected'].includes(x.status)).length;
  return (
    <Shell title="Evidencia chýb vozňov">
      <section className="findingSummary">
        <div>
          <b>{open}</b>
          <span>otvorených</span>
        </div>
        <div>
          <b>{items.filter((x) => x.status === 'fixed').length}</b>
          <span>čaká na potvrdenie TK</span>
        </div>
        <div>
          <b>{items.filter((x) => x.priority === 'critical' && !isFindingDone(x.status)).length}</b>
          <span>kritických</span>
        </div>
        <div>
          <b>{myOpen}</b>
          <span>pridelených mne</span>
        </div>
        {can('finding.create') && (
          <button type="button" onClick={() => n('/findings/new')}>
            + Nová chyba
          </button>
        )}
      </section>
      <div className="findingFilters">
        <input aria-label="Hľadať" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Číslo chyby, nálepka, súprava, vozidlo, miesto, pracovník…" />
        <select aria-label="Stav" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="all">Všetky stavy</option>
          <option value="open">Všetky otvorené</option>
          {Object.entries(FINDING_STATUS_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select aria-label="Závažnosť" value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="all">Všetky priority</option>
          {Object.entries(PRIORITY_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <label className="check mineFilter">
          <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />
          Len pridelené mne
        </label>
      </div>
      <ErrorBox message={data.error} />
      {data.loading && !items.length && <Notice>Načítavam evidované chyby…</Notice>}
      <div className="findingList">
        {filtered.map((x) => {
          const set = sets.find((s) => s.id === x.trainsetId);
          const vehicle = set?.vehicles.find((v) => v.id === x.vehicleId);
          return (
            <button type="button" className="findingCard" key={x.id} onClick={() => n(`/findings/${x.id}`)}>
              <div className="findingIdentity">
                <strong>{x.number}</strong>
                {x.labelNumber && <span>Nálepka: {x.labelNumber}</span>}
                <small>
                  {set?.name || 'Neznáma súprava'} • {vehicle?.roleCode || 'Celá jednotka'} • {x.location}
                  {x.groupId ? ` • ${groups.find((g) => g.id === x.groupId)?.name || ''}` : ''}
                  {x.assignedToName ? ` • ${x.assignedToName}` : ''}
                </small>
              </div>
              <div>
                <span className={`priority ${x.priority}`}>{PRIORITY_LABEL[x.priority]}</span>
                <span className={`findingStatus ${x.status}`}>{FINDING_STATUS_LABEL[x.status]}</span>
              </div>
            </button>
          );
        })}
        {!data.loading && !filtered.length && <div className="empty">Nenašli sa žiadne evidované chyby.</div>}
      </div>
    </Shell>
  );
}

type DetailsForm = Required<Omit<NewFindingInput, 'vehicleId' | 'groupId'>> & { vehicleId: string; groupId: string };

function DetailsFields({
  form,
  setForm,
  sets,
  groups,
}: {
  form: DetailsForm;
  setForm: (f: DetailsForm) => void;
  sets: Trainset[];
  groups: WorkGroup[];
}) {
  const trainset = sets.find((x) => x.id === form.trainsetId);
  return (
    <div className="form grid2">
      <label>
        Číslo fyzickej nálepky
        <input value={form.labelNumber} onChange={(e) => setForm({ ...form, labelNumber: e.target.value })} placeholder="napr. TK-0047 alebo 0047" />
      </label>
      <label>
        Súprava
        <select value={form.trainsetId} onChange={(e) => setForm({ ...form, trainsetId: e.target.value, vehicleId: '' })}>
          <option value="">Vyberte</option>
          {sets.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name} • {x.orderNumber}
            </option>
          ))}
        </select>
      </label>
      <label>
        Vozidlo
        <select value={form.vehicleId} onChange={(e) => setForm({ ...form, vehicleId: e.target.value })}>
          <option value="">Celá jednotka</option>
          {trainset?.vehicles.map((v) => (
            <option key={v.id} value={v.id}>
              {v.roleCode} • {v.serialNumber}
            </option>
          ))}
        </select>
      </label>
      {groups.length > 0 && (
        <label>
          Pracovná skupina
          <select value={form.groupId} onChange={(e) => setForm({ ...form, groupId: e.target.value })}>
            <option value="">Bez skupiny (vidia všetci majstri)</option>
            {groups
              .filter((g) => g.active || g.id === form.groupId)
              .map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
          </select>
        </label>
      )}
      <label>
        Miesto *
        <input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="napr. oddiel cestujúcich, sedadlo 12" />
      </label>
      <label>
        Kategória
        <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
          {[...FINDING_CATEGORIES, ...(FINDING_CATEGORIES.includes(form.category) ? [] : [form.category])].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <label>
        Závažnosť
        <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as FindingPriority })}>
          {Object.entries(PRIORITY_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label className="wide">
        Stručný popis *
        <textarea rows={4} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Čo bolo zistené a kde presne sa chyba nachádza" />
      </label>
    </div>
  );
}

function validateDetails(form: DetailsForm) {
  if (!form.trainsetId) throw new Error('Najprv vytvorte alebo vyberte súpravu.');
  if (!form.location.trim()) throw new Error('Vyplňte miesto chyby.');
  if (!form.description.trim()) throw new Error('Vyplňte stručný popis chyby.');
}

export function FindingEditorPage() {
  const n = useNavigate();
  const setsData = useAsync(() => Promise.all([trainsetRepo.list(), groupRepo.list()]), []);
  const sets = setsData.data?.[0] || [];
  const groups = setsData.data?.[1] || [];
  const [form, setForm] = useState<DetailsForm>({
    labelNumber: '',
    trainsetId: '',
    vehicleId: '',
    groupId: '',
    location: '',
    category: FINDING_CATEGORIES[0],
    description: '',
    priority: 'medium',
  });
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [light, setLight] = useState<string>();
  const action = useAction();
  const effective = { ...form, trainsetId: form.trainsetId || sets[0]?.id || '' };
  const previews = useMemo(() => photos.map((b) => URL.createObjectURL(b)), [photos]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  const save = () =>
    action.run(async () => {
      const user = requirePermission('finding.create');
      validateDetails(effective);
      const id = await findingRepo.create(
        {
          ...effective,
          labelNumber: effective.labelNumber.trim(),
          location: effective.location.trim(),
          description: effective.description.trim(),
          vehicleId: effective.vehicleId || undefined,
          groupId: effective.groupId || undefined,
        },
        photos,
        user,
      );
      refreshTasks();
      n(`/findings/${id}`, { replace: true });
    });

  return (
    <Shell title="Nová evidovaná chyba">
      <ErrorBox message={action.error || setsData.error} onClose={() => action.setError('')} />
      {!setsData.loading && !sets.length && <Notice>Nie je vytvorená žiadna súprava. Pred evidovaním chyby najprv vytvorte súpravu.</Notice>}
      <p className="subjectLine">Číslo chyby sa pridelí pri uložení.</p>
      <DetailsFields form={effective} setForm={setForm} sets={sets} groups={groups} />
      <section className="photoSection">
        <h2>Fotografie pred opravou</h2>
        <PhotoButton label="Pridať fotografie" onPhotos={(b) => setPhotos((p) => [...p, ...b])} onError={(m) => action.setError(m)} />
        <div className="findingPhotos">
          {previews.map((url, i) => (
            <figure key={url}>
              <img src={url} alt={`Fotografia ${i + 1}`} onClick={() => setLight(url)} />
              <button type="button" className="danger" onClick={() => setPhotos(photos.filter((_, j) => j !== i))}>
                Odstrániť
              </button>
            </figure>
          ))}
        </div>
      </section>
      <div className="sticky">
        <button type="button" className="secondary" onClick={() => n('/findings')}>
          Zrušiť
        </button>
        <button type="button" onClick={save} disabled={action.busy || !sets.length}>
          {action.busy ? 'Ukladám…' : 'Uložiť chybu'}
        </button>
      </div>
      {light && <Lightbox src={light} close={() => setLight(undefined)} />}
    </Shell>
  );
}

const DETAIL_LABEL: Record<keyof DetailsForm, string> = {
  labelNumber: 'nálepka',
  trainsetId: 'súprava',
  vehicleId: 'vozidlo',
  groupId: 'pracovná skupina',
  location: 'miesto',
  category: 'kategória',
  description: 'popis',
  priority: 'závažnosť',
};

export function FindingDetailPage() {
  const { id = '' } = useParams();
  const n = useNavigate();
  const user = useSession();
  const can = useCan();
  const [state, setState] = useState<{ loading: boolean; item?: Finding | null; error?: string }>({ loading: true });
  const sets = useAsync(() => trainsetRepo.list(), []);
  const users = useAsync(() => userRepo.list(), []);
  const groupsData = useAsync(() => groupRepo.list(), []);
  const [note, setNote] = useState('');
  const [assignee, setAssignee] = useState('');
  const [editing, setEditing] = useState<DetailsForm>();
  const [assessment, setAssessment] = useState<{ technicalAssessment: string; proposedSolution: string }>();
  const [light, setLight] = useState<string>();
  const action = useAction();
  // Posledný zadaný popis opravy – pole sa ukladá pri opustení, tlačidlo ho musí vidieť hneď.
  const repairRef = useRef<string | null>(null);
  const queued = useQueuedPhotos(state.item ? `findings/${id}` : undefined, (field) => field[0]);
  useEffect(
    () =>
      findingRepo.subscribe(
        id,
        (item) => setState({ loading: false, item }),
        (e) => setState({ loading: false, error: errorMessage(e) }),
      ),
    [id],
  );

  if (state.loading)
    return (
      <Shell title="Načítavam">
        <Notice>Načítavam evidenčný list chyby…</Notice>
      </Shell>
    );
  if (state.error)
    return (
      <Shell title="Evidencia chýb">
        <ErrorBox message={state.error} />
      </Shell>
    );
  const item = state.item;
  if (!item)
    return (
      <Shell title="Evidencia chýb">
        <NotFound what="Evidenčný list chyby" back="/findings" backLabel="Späť na zoznam" />
      </Shell>
    );

  const allSets = sets.data || [];
  const trainset = allSets.find((x) => x.id === item.trainsetId);
  const vehicle = trainset?.vehicles.find((v) => v.id === item.vehicleId);
  const done = isFindingDone(item.status);
  const repairEditable = can('finding.fix') && ['new', 'assigned', 'rejected'].includes(item.status);
  const lastFixer = [...item.history].reverse().find((h) => h.action === 'fixed');
  const isCreator = !!user && item.createdById === user.id;
  const canEdit = (can('finding.edit') && !done) || (isCreator && item.status === 'new') || can('users.manage');
  const groups = groupsData.data || [];
  const group = groups.find((g) => g.id === item.groupId);
  // Opravu možno prideliť členom skupiny chyby (a ľuďom bez skupiny); chybu bez skupiny komukoľvek.
  const assignable = (users.data || []).filter(
    (u) => u.active && ASSIGNABLE_ROLES.includes(u.role) && (!item.groupId || !u.groupIds?.length || u.groupIds.includes(item.groupId)),
  );

  const changeStatus = (status: FindingStatus, defaultNote: string, permission: Parameters<typeof requirePermission>[0], check?: () => void) =>
    action.run(async () => {
      const u = requirePermission(permission);
      check?.();
      await findingRepo.changeStatus(item, status, note.trim() || defaultNote, u);
      setNote('');
      refreshTasks();
    });

  const assign = () =>
    action.run(async () => {
      const u = requirePermission('finding.assign');
      const target = assignable.find((x) => x.id === assignee);
      if (!target) throw new Error('Vyberte pracovníka, ktorému opravu pridelíte.');
      await findingRepo.assign(item, target, note.trim(), u);
      setNote('');
      refreshTasks();
      setAssignee('');
    });

  const saveDetails = () =>
    action.run(async () => {
      if (!editing) return;
      if (!canEdit) throw new Error('Na úpravu údajov nemáte oprávnenie.');
      const u = requireUser();
      validateDetails(editing);
      const original: DetailsForm = {
        labelNumber: item.labelNumber,
        trainsetId: item.trainsetId,
        vehicleId: item.vehicleId || '',
        groupId: item.groupId || '',
        location: item.location,
        category: item.category,
        description: item.description,
        priority: item.priority,
      };
      const patch: Partial<NewFindingInput> = {};
      const changes: string[] = [];
      for (const key of Object.keys(original) as (keyof DetailsForm)[]) {
        const value = String(editing[key]).trim();
        if (value !== original[key]) {
          (patch as Record<string, unknown>)[key] = key === 'vehicleId' || key === 'groupId' ? value || undefined : value;
          changes.push(DETAIL_LABEL[key]);
        }
      }
      await findingRepo.updateDetails(item, patch, changes, u);
      setEditing(undefined);
    });

  const saveAssessment = () =>
    action.run(async () => {
      if (!assessment) return;
      const u = requirePermission('finding.assess');
      if (!assessment.technicalAssessment.trim() && !assessment.proposedSolution.trim()) throw new Error('Vyplňte posúdenie alebo navrhované riešenie.');
      await findingRepo.saveAssessment(item, assessment.technicalAssessment.trim(), assessment.proposedSolution.trim(), u);
      setAssessment(undefined);
    });

  const deleteFinding = () =>
    action.run(async () => {
      requirePermission('finding.delete');
      const closedNote = done ? ' Chyba je už overená/uzatvorená.' : '';
      if (!window.confirm(`Naozaj odstrániť chybu ${item.number} vrátane fotografií?${closedNote} Táto operácia sa nedá vrátiť späť.`)) return;
      await findingRepo.remove(item);
      n('/findings', { replace: true });
    });

  return (
    <Shell title={item.number}>
      <ErrorBox message={action.error} onClose={() => action.setError('')} />
      <div className="findingHeader">
        <div>
          <span className={`priority ${item.priority}`}>{PRIORITY_LABEL[item.priority]}</span>
          <span className={`findingStatus ${item.status}`}>{FINDING_STATUS_LABEL[item.status]}</span>
        </div>
        <div>
          <b>{trainset?.name || (sets.loading ? '…' : 'Neznáma súprava')}</b> • {vehicle?.roleCode || 'Celá jednotka'} • {item.location}
        </div>
        {item.labelNumber && (
          <div>
            Nálepka: <b>{item.labelNumber}</b>
          </div>
        )}
        <div>
          {group && (
            <>
              Skupina: <b>{group.name}</b> •{' '}
            </>
          )}
          Pridelené: <b>{item.assignedToName || 'nikomu'}</b>
          {item.assignedTo && users.data && !users.data.some((u) => u.id === item.assignedTo) && (
            <span className="warn"> (používateľ bol odstránený – pridelte inému)</span>
          )}
        </div>
      </div>

      {editing ? (
        <section className="editorCard">
          <h2>Úprava údajov chyby</h2>
          <DetailsFields form={editing} setForm={setEditing} sets={allSets} groups={groups} />
          <div className="toolbar">
            <button type="button" className="secondary" onClick={() => setEditing(undefined)}>
              Zrušiť
            </button>
            <button type="button" onClick={saveDetails} disabled={action.busy}>
              Uložiť zmeny
            </button>
          </div>
        </section>
      ) : (
        <div className="findingColumns">
          <section>
            <h2>Evidenčný list chyby</h2>
            <p>
              <b>Kategória:</b> {item.category}
            </p>
            {item.createdBy && (
              <p>
                <b>Nahlásil:</b> {item.createdBy}, {new Date(item.createdAt).toLocaleString('sk-SK')}
              </p>
            )}
            <p className="findingDescription">{item.description}</p>
            {canEdit && (
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  setEditing({
                    labelNumber: item.labelNumber,
                    trainsetId: item.trainsetId,
                    vehicleId: item.vehicleId || '',
                    groupId: item.groupId || '',
                    location: item.location,
                    category: item.category,
                    description: item.description,
                    priority: item.priority,
                  })
                }
              >
                Upraviť údaje
              </button>
            )}
            {!done && (can('finding.create') || canEdit) && (
              <PhotoButton label="Pridať fotografie pred opravou" onPhotos={(b) => findingRepo.addPhotos(item, 'beforePhotos', b)} onError={(m) => action.setError(m)} />
            )}
            <PhotoStrip
              large
              photos={item.beforePhotos}
              queued={queued.beforePhotos}
              onOpen={setLight}
              disabled={done || !canEdit}
              onRemove={(url) => void action.run(() => findingRepo.removePhoto(item, 'beforePhotos', url))}
            />
          </section>
          <section>
            <h2>Odstránenie</h2>
            <DebouncedText
              multiline
              rows={4}
              ariaLabel="Popis vykonanej opravy"
              placeholder={repairEditable ? 'Popis vykonanej opravy' : 'Zatiaľ bez popisu opravy'}
              value={item.repairDescription}
              disabled={!repairEditable}
              onCommit={(v) => {
                repairRef.current = v;
                findingRepo.saveRepairDescription(item, v).catch((e) => action.setError(errorMessage(e)));
              }}
            />
            {repairEditable && (
              <PhotoButton label="Pridať fotografie po oprave" onPhotos={(b) => findingRepo.addPhotos(item, 'afterPhotos', b)} onError={(m) => action.setError(m)} />
            )}
            <PhotoStrip
              large
              photos={item.afterPhotos}
              queued={queued.afterPhotos}
              onOpen={setLight}
              disabled={!repairEditable}
              onRemove={(url) => void action.run(() => findingRepo.removePhoto(item, 'afterPhotos', url))}
            />
          </section>
        </div>
      )}

      {(item.technicalAssessment || item.proposedSolution || can('finding.assess')) && (
        <section className="editorCard assessment">
          <h2>Technické posúdenie (TPV)</h2>
          {assessment ? (
            <>
              <label>
                Posúdenie
                <textarea rows={3} value={assessment.technicalAssessment} onChange={(e) => setAssessment({ ...assessment, technicalAssessment: e.target.value })} />
              </label>
              <label>
                Navrhované riešenie
                <textarea rows={3} value={assessment.proposedSolution} onChange={(e) => setAssessment({ ...assessment, proposedSolution: e.target.value })} />
              </label>
              <div className="toolbar">
                <button type="button" className="secondary" onClick={() => setAssessment(undefined)}>
                  Zrušiť
                </button>
                <button type="button" onClick={saveAssessment} disabled={action.busy}>
                  Uložiť posúdenie
                </button>
              </div>
            </>
          ) : (
            <>
              {item.technicalAssessment || item.proposedSolution ? (
                <>
                  {item.technicalAssessment && <p className="preline">{item.technicalAssessment}</p>}
                  {item.proposedSolution && (
                    <p className="preline">
                      <b>Navrhované riešenie:</b> {item.proposedSolution}
                    </p>
                  )}
                  <small>
                    {item.assessedBy}
                    {item.assessedAt ? `, ${new Date(item.assessedAt).toLocaleString('sk-SK')}` : ''}
                  </small>
                </>
              ) : (
                <p>Chyba zatiaľ nebola technicky posúdená.</p>
              )}
              {can('finding.assess') && !done && (
                <div className="toolbar">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setAssessment({ technicalAssessment: item.technicalAssessment || '', proposedSolution: item.proposedSolution || '' })}
                  >
                    {item.technicalAssessment || item.proposedSolution ? 'Upraviť posúdenie' : 'Pridať posúdenie'}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      <section className="findingActions">
        <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Poznámka k zmene stavu" aria-label="Poznámka k zmene stavu" />
        {can('finding.assign') && !done && item.status !== 'fixed' && (
          <div className="assignRow">
            <select aria-label="Prideliť pracovníkovi" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option value="">{item.assignedTo ? 'Prideliť inému pracovníkovi…' : 'Vyberte pracovníka…'}</option>
              {assignable.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} – {ROLE_LABEL[u.role]}
                </option>
              ))}
            </select>
            <button type="button" disabled={action.busy || !assignee} onClick={assign}>
              {item.assignedTo ? 'Zmeniť pridelenie' : 'Prideliť'}
            </button>
          </div>
        )}
        {repairEditable && (
          <button
            type="button"
            disabled={action.busy}
            onClick={() =>
              changeStatus('fixed', 'Označené ako odstránené', 'finding.fix', () => {
                if (!(repairRef.current ?? item.repairDescription).trim()) throw new Error('Doplňte popis vykonanej opravy.');
                if ((queued.afterPhotos || []).some((x) => x.state !== 'failed'))
                  throw new Error('Fotografie po oprave sa ešte nahrávajú. Počkajte na ich nahranie.');
              })
            }
          >
            Označiť ako odstránené
          </button>
        )}
        {item.status === 'fixed' && can('finding.verify') && (
          <>
            <button type="button" disabled={action.busy} className="danger" onClick={() => changeStatus('rejected', 'Oprava vrátená na dopracovanie', 'finding.verify')}>
              Vrátiť na opravu
            </button>
            <button
              type="button"
              disabled={action.busy}
              onClick={() =>
                changeStatus('closed', 'Odstránenie potvrdené kontrolórom TK', 'finding.verify', () => {
                  const sameId = lastFixer?.userId && lastFixer.userId === user?.id;
                  const sameName = !lastFixer?.userId && lastFixer?.user?.trim().toLowerCase() === user?.name.trim().toLowerCase();
                  if (sameId || sameName) throw new Error(`Odstránenie nemôže potvrdiť ten istý pracovník, ktorý ho vykonal (${lastFixer?.user}).`);
                })
              }
            >
              Potvrdiť odstránenie a uzatvoriť
            </button>
          </>
        )}
        <button type="button" className="secondary" onClick={() => n('/findings')}>
          Späť na zoznam
        </button>
        {can('finding.delete') && (
          <button type="button" className="danger" disabled={action.busy} onClick={deleteFinding}>
            Odstrániť chybu
          </button>
        )}
      </section>
      <section className="history">
        <h2>História</h2>
        {[...item.history].reverse().map((x) => (
          <div key={x.id}>
            <b>{HISTORY_LABEL[x.action] || x.action}</b>
            <span>
              {new Date(x.createdAt).toLocaleString('sk-SK')}
              {x.user ? ` • ${x.user}` : ''}
            </span>
            <p>{x.note}</p>
          </div>
        ))}
      </section>
      {light && <Lightbox src={light} close={() => setLight(undefined)} />}
    </Shell>
  );
}
