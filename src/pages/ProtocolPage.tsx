import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Field } from '../components/Field';
import { InfoBlock } from '../components/RichText';
import { TableBlock } from '../components/TableBlock';
import { toBlocks } from '../lib/blocks';
import { useQueuedPhotos } from '../components/Photos';
import { Shell } from '../components/Shell';
import { DebouncedText, ErrorBox, Lightbox, Notice, NotFound, Status } from '../components/ui';
import { errorMessage } from '../lib/errors';
import { useAction, useAsync } from '../lib/hooks';
import { uid } from '../lib/ids';
import { APPROVAL_LABEL } from '../lib/labels';
import { inMyGroups, seesAllGroups } from '../lib/permissions';
import {
  canDeleteProtocol,
  effectiveApproval,
  fieldGroup,
  fieldsFor,
  isAssignedTo,
  missingForFields,
  missingItems,
  nokCount,
  pointGroupsOf,
  protocolGroups,
  unconfirmedInspections,
} from '../lib/protocolLogic';
import { AssignDialog } from '../components/AssignDialog';
import { refreshTasks } from '../lib/taskStore';
import { currentUser, requirePermission, useCan, useSession } from '../lib/session';
import { groupRepo, protocolDocPath, protocolRepo, templateRepo, trainsetRepo } from '../repository';
import type { FieldDef, MeasuringDevice, PersonRef, ProtocolInstance } from '../types';

/** Pridelení pracovníci, pri viacerých skupinách s označením skupiny a chýbajúcimi skupinami. */
function assigneeText(list: PersonRef[] | undefined, groups: string[], name: (id: string) => string) {
  const people = list || [];
  if (groups.length < 2 || people.some((a) => !a.groupId)) return people.length ? people.map((a) => a.name).join(', ') : 'nepridelený';
  return groups
    .map((g) => {
      const names = people.filter((a) => a.groupId === g).map((a) => a.name);
      return `${name(g)}: ${names.length ? names.join(', ') : 'chýba'}`;
    })
    .join(' · ');
}

const HISTORY_LABEL: Record<string, string> = {
  created: 'Vytvorený',
  closed: 'Uzatvorený',
  reopened: 'Znovu otvorený',
  submitted: 'Odovzdaný na kontrolu',
  approved: 'Schválený / potvrdený',
  returned: 'Vrátený na doplnenie',
  spot_checked: 'Výberová kontrola vykonaná',
  assigned: 'Pridelený pracovníkom',
  repeated: 'Opakovaná skúška',
  upgraded: 'Prechod na novú verziu šablóny',
};

function useProtocol(sid: string, pid: string) {
  const [state, setState] = useState<{ loading: boolean; p?: ProtocolInstance | null; error?: string }>({ loading: true });
  useEffect(() => {
    setState({ loading: true });
    return protocolRepo.subscribe(
      sid,
      pid,
      (p) => setState({ loading: false, p }),
      (e) => setState({ loading: false, error: errorMessage(e) }),
    );
  }, [sid, pid]);
  return state;
}

function Devices({ p, locked, required, onError }: { p: ProtocolInstance; locked: boolean; required: boolean; onError: (e: unknown) => void }) {
  const save = (measuringDevices: MeasuringDevice[]) => protocolRepo.updateHeader(p, { measuringDevices }).catch(onError);
  const update = (id: string, patch: Partial<MeasuringDevice>) =>
    save(p.measuringDevices.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  return (
    <section className="devices">
      <h2>
        Použité meradlá{required && <span className="requiredMark"> *</span>}
      </h2>
      {p.measuringDevices.map((m) => (
        <div className="deviceRow" key={m.id}>
          <label>
            Názov meradla
            <DebouncedText value={m.name} disabled={locked} onCommit={(v) => update(m.id, { name: v })} />
          </label>
          <label>
            Inventárne / evidenčné číslo
            <DebouncedText value={m.inventoryNumber} disabled={locked} onCommit={(v) => update(m.id, { inventoryNumber: v })} />
          </label>
          {!locked && (
            <button type="button" className="danger" onClick={() => save(p.measuringDevices.filter((x) => x.id !== m.id))}>
              Odstrániť
            </button>
          )}
        </div>
      ))}
      {!p.measuringDevices.length && <small>{required ? 'Pred uzatvorením zadajte aspoň jedno meradlo.' : 'Žiadne meradlo nie je zadané.'}</small>}
      {!locked && (
        <div className="toolbar">
          <button type="button" className="secondary" onClick={() => save([...p.measuringDevices, { id: uid(), name: '', inventoryNumber: '' }])}>
            + Pridať meradlo
          </button>
        </div>
      )}
    </section>
  );
}

export function ProtocolPage() {
  const { sid = '', pid = '' } = useParams();
  const n = useNavigate();
  const set = useAsync(() => trainsetRepo.get(sid), [sid]);
  const workGroups = useAsync(() => groupRepo.list(), []);
  const { loading, p, error: loadError } = useProtocol(sid, pid);
  const [section, setSection] = useState('');
  const [light, setLight] = useState<string>();
  const [hideOthers, setHideOthers] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const action = useAction();
  const can = useCan();
  const me = useSession();
  const queued = useQueuedPhotos(p ? protocolDocPath(sid, pid) : undefined, (field) => field[1] || '');

  if ((loading || set.loading) && !p)
    return (
      <Shell title="Načítavam">
        <Notice>Načítavam protokol…</Notice>
      </Shell>
    );
  if (loadError || set.error)
    return (
      <Shell title="Protokol">
        <ErrorBox message={loadError || set.error} />
      </Shell>
    );
  const s = set.data;
  if (!p || !s)
    return (
      <Shell title="Protokol">
        <NotFound what="Protokol" back={s ? `/sets/${s.id}` : '/'} backLabel={s ? 'Späť na súpravu' : 'Späť na úvod'} />
      </Shell>
    );
  const t = p.templateSnapshot;
  if (!t)
    return (
      <Shell title="Protokol">
        <div className="notice">
          <p>Šablóna tohto protokolu už neexistuje, preto ho nemožno zobraziť. Protokol môžete odstrániť v detaile súpravy.</p>
          <button type="button" className="secondary" onClick={() => n(`/sets/${s.id}`)}>
            Späť na súpravu
          </button>
        </div>
      </Shell>
    );

  const closed = p.status === 'closed';
  const inReview = p.status === 'review';
  // Schvaľuje kontrolór TK (podľa šablóny), alebo majster (kategórie bez TK, napr. vstupné kontroly).
  const approval = effectiveApproval(p);
  const byForeman = approval === 'foreman';
  const approvePerm = byForeman ? 'protocol.confirm' : 'protocol.approve';
  const approverName = byForeman ? 'majster' : 'kontrolór TK';
  const myGroup = inMyGroups(me, protocolGroups(t));
  // Opravy bodov ktorejkoľvek skupiny: hlavný majster a admin. Majster vypĺňa body svojej skupiny,
  // pracovník len body svojej skupiny v protokole, ktorý mu bol pridelený.
  const corrector = seesAllGroups(me) && can('protocol.fill');
  const isForeman = can('protocol.assign');
  const assigned = isAssignedTo(p, me?.id || '');
  const notAssigned = !corrector && !isForeman && !assigned;
  const locked = closed || inReview || !can('protocol.fill') || !myGroup || notAssigned;
  const groupsInProtocol = pointGroupsOf(t) || [];
  const editableGroup = (g: string | undefined) => {
    if (corrector || !g) return true;
    // Používateľ bez skupiny patrí všetkým skupinám (ako doteraz).
    if (me?.groupIds?.length && !me.groupIds.includes(g)) return false;
    return isForeman || !!p.assignees?.some((a) => a.id === me?.id && (!a.groupId || a.groupId === g));
  };
  const fieldLocked = (f: FieldDef) => locked || !editableGroup(fieldGroup(f, t));
  const groupLabel = (id: string | undefined) => (id ? workGroups.data?.find((g) => g.id === id)?.name || id : '');
  const canApprove = inReview && can(approvePerm) && (!byForeman || myGroup);
  const pendingPoints = unconfirmedInspections(p);
  const spotPending = !!p.spotCheckRequired && !p.signatures?.spotCheck;
  const allFields = fieldsFor(t);
  // Viac skupín v protokole: body iných skupín sú sivé a needitovateľné, dajú sa aj skryť.
  const multiGroup = groupsInProtocol.length > 1;
  const fields = hideOthers ? allFields.filter((f) => editableGroup(fieldGroup(f, t))) : allFields;
  const sections = [...new Set(fields.map((f) => f.section))];
  const current = sections.includes(section) ? section : sections[0] || '';
  const sectionImages = t.sectionImages || {};
  const vehicle = s.vehicles.find((v) => v.id === p.vehicleId);
  const fail = (e: unknown) => action.setError(errorMessage(e));

  const who = () => {
    const u = currentUser();
    return u ? { id: u.id, name: u.name, personalNumber: u.personalNumber } : undefined;
  };
  const answer = (f: FieldDef, patch: Parameters<typeof protocolRepo.saveAnswer>[2]) => {
    if (fieldLocked(f)) return;
    protocolRepo
      .saveAnswer(p, f.id, { vehicleId: f.vehicleSlotIds?.[0], ...patch }, who())
      .catch(fail);
  };

  const pendingCount: Record<string, number> = {};
  for (const [k, list] of Object.entries(queued)) pendingCount[k] = list.filter((x) => x.state !== 'failed').length;
  const sectionStats = (sec: string) => {
    const inSection = fields.filter((f) => f.section === sec);
    const missing = missingForFields(inSection, p.answers, pendingCount).length;
    const nok = inSection.filter((f) => p.answers[f.id]?.result === 'NOK').length;
    const tk = pendingPoints.filter((f) => f.section === sec).length;
    return { missing, nok, tk };
  };

  /** Prejde na kapitolu bodu a zvýrazní ho. */
  const goTo = (f: FieldDef) => {
    setSection(f.section);
    window.setTimeout(() => {
      const el = document.getElementById(`field-${f.id}`);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('flash');
      window.setTimeout(() => el.classList.remove('flash'), 1600);
    }, 80);
  };
  const nokFields = allFields.filter((f) => p.answers[f.id]?.result === 'NOK');
  const canAssign = can('protocol.assign') && !closed && !inReview && myGroup;
  const summary = s.protocolIndex[p.id] && {
    ...s.protocolIndex[p.id],
    protocolNumber: p.protocolNumber,
    reportNumber: p.reportNumber,
    assignees: p.assignees,
    pointGroups: pointGroupsOf(t),
  };
  const nokProblem = !!p.nokNotAllowed && nokCount(p) > 0 && !p.repeatedBy;
  const repeatProtocol = () =>
    action.run(async () => {
      const user = requirePermission('protocol.add');
      if (!window.confirm(`Vytvoriť nový protokol (opakovaná skúška) k protokolu ${p.protocolNumber || t.name}? Pôvodný protokol ostane v evidencii.`))
        return;
      // Opakuje sa podľa aktuálnej aktívnej verzie šablóny, ak existuje; inak podľa pôvodnej kópie.
      const current = await templateRepo.get(p.templateId).catch(() => undefined);
      const template = current && current.status === 'active' ? current : t;
      const fresh = await trainsetRepo.get(s.id);
      const order = Math.max(0, ...Object.values(fresh?.protocolIndex || {}).map((x) => x.order)) + 1;
      const next = await protocolRepo.repeat(p, template, order, user.name);
      refreshTasks();
      n(`/sets/${s.id}/protocol/${next.id}`);
    });

  /** Kontrola úplnosti pred uzatvorením / odovzdaním na kontrolu. */
  const checkComplete = () => {
      if (t.header.measuringMode === 'required' && !p.measuringDevices.some((m) => m.name.trim() && m.inventoryNumber.trim()))
        throw new Error('Pred uzatvorením zadajte použité meradlo (názov aj evidenčné číslo).');
      const missing = missingItems(t, p.answers, pendingCount);
      if (missing.length) {
        setSection(missing[0].field.section);
        const pending = missing.filter((m) => m.reason === 'photo_pending');
        const list = missing
          .slice(0, 5)
          .map((m) => `${m.field.label}${m.reason === 'answer' ? '' : m.reason === 'photo' ? ' (fotografia)' : ' (fotografia sa nahráva)'}`)
          .join(', ');
        throw new Error(
          `Protokol nemožno uzatvoriť. Doplňte: ${list}${missing.length > 5 ? ` a ďalších ${missing.length - 5}` : ''}.` +
            (pending.length ? ' Niektoré fotografie ešte čakajú na nahranie – počkajte na pripojenie.' : ''),
        );
      }
  };

  const close = () =>
    action.run(async () => {
      const user = requirePermission('protocol.close');
      checkComplete();
      if (spotPending)
        throw new Error('Protokol je vybraný na výberovú kontrolu. Pred odovzdaním ju musí potvrdiť kontrolór TK.');
      if (p.signatures?.spotCheck && p.signatures.spotCheck.name === user.name)
        throw new Error('Výberovú kontrolu ste potvrdili vy – skúšku musí vykonať a odovzdať iný pracovník.');
      if (p.nokNotAllowed && nokCount(p) > 0 &&
        !window.confirm(`Protokol (${p.protocolType}) obsahuje ${nokCount(p)} NOK. V tejto kategórii NOK nie je prípustný – súpravu nebude možné odovzdať, kým sa skúška nezopakuje bez NOK. Pokračovať?`))
        return;
      if (approval === 'none') {
        await protocolRepo.close(p, user);
        refreshTasks();
        n(`/sets/${s.id}/protocol/${p.id}/print`);
      } else {
        await protocolRepo.submit(p, user);
        refreshTasks();
      }
    });

  const approve = () =>
    action.run(async () => {
      const user = requirePermission(approvePerm);
      checkComplete();
      if (!byForeman && pendingPoints.length) {
        setSection(pendingPoints[0].section);
        throw new Error(`Najprv potvrďte všetky kontrolné body TK (zostáva ${pendingPoints.length}: ${pendingPoints.slice(0, 3).map((f) => f.label).join(', ')}).`);
      }
      await protocolRepo.approve(p, user);
      refreshTasks();
      n(`/sets/${s.id}/protocol/${p.id}/print`);
    });

  const returnToWorker = () =>
    action.run(async () => {
      const user = requirePermission(approvePerm);
      const note = window.prompt('Čo treba v protokole doplniť alebo opraviť? (zobrazí sa pracovníkovi)')?.trim();
      if (!note) return;
      await protocolRepo.returnToWorker(p, user.name, note);
      refreshTasks();
    });

  const toggleInspection = (f: FieldDef, confirmed: boolean) =>
    action.run(async () => {
      const user = requirePermission('protocol.approve');
      await protocolRepo.confirmInspection(p, f.id, user.name, confirmed);
    });

  const spotCheck = () =>
    action.run(async () => {
      const user = requirePermission('protocol.spotcheck');
      if (p.signatures?.performed?.name === user.name) throw new Error('Výberovú kontrolu nemôže potvrdiť ten, kto skúšku vykonal.');
      if (!window.confirm('Potvrdzujete, že ste boli pri skúške prítomný a skúška bola vykonaná správne?')) return;
      await protocolRepo.spotCheck(p, user);
      refreshTasks();
    });

  const reopen = () =>
    action.run(async () => {
      const user = requirePermission('protocol.reopen');
      const reason = window.prompt('Dôvod opätovného otvorenia uzatvoreného protokolu (zapíše sa do histórie):')?.trim();
      if (!reason) return;
      await protocolRepo.reopen(p, user.name, reason);
    });

  const removeProtocol = () =>
    action.run(async () => {
      if (!canDeleteProtocol(me, { status: p.status, groupId: t.groupId, groupIds: protocolGroups(t) }))
        throw new Error('Odstrániť môžete len nezačatý protokol svojej skupiny.');
      const closedNote = closed ? ' Protokol je UZATVORENÝ.' : '';
      if (!window.confirm(`Naozaj odstrániť protokol ${p.protocolNumber || t.name} vrátane fotografií?${closedNote} Táto operácia sa nedá vrátiť späť.`))
        return;
      await protocolRepo.remove(p);
      n(`/sets/${s.id}`, { replace: true });
    });

  return (
    <Shell title={t.name}>
      <p className="subjectLine">
        {s.name} • {vehicle ? `${vehicle.roleCode} – ${vehicle.serialNumber}` : 'Celá jednotka'} • šablóna {t.code} verzia {t.version}
      </p>
      <ErrorBox message={action.error} onClose={() => action.setError('')} />
      {!closed && !inReview && locked && (
        <Notice>
          Protokol si môžete prezerať.{' '}
          {!myGroup
            ? 'Patrí inej pracovnej skupine.'
            : notAssigned
              ? 'Nie je vám pridelený – vypĺňať ho môže pracovník, ktorému ho pridelí majster.'
              : 'Vypĺňanie nie je pre vašu rolu povolené.'}
        </Notice>
      )}
      {p.status === 'in_progress' && p.returnNote && (
        <div className="returnedBanner">
          <b>Vrátené na doplnenie ({approverName}):</b> {p.returnNote}
        </div>
      )}
      {p.spotCheckRequired && (
        <div className={`spotBanner${spotPending ? '' : ' done'}`}>
          {spotPending ? (
            <span>
              <b>Výberová kontrola:</b> protokol bol náhodne vybraný ({t.header.spotCheckPercent} %). Počas skúšky privolajte kontrolóra TK,
              ktorý to potvrdí.
            </span>
          ) : (
            <span>
              Výberovú kontrolu vykonal <b>{p.signatures?.spotCheck?.name}</b>
              {p.signatures?.spotCheck?.at ? `, ${new Date(p.signatures.spotCheck.at).toLocaleString('sk-SK')}` : ''}.
            </span>
          )}
          {spotPending && !closed && can('protocol.spotcheck') && (
            <button type="button" onClick={spotCheck} disabled={action.busy}>
              Potvrdiť výberovú kontrolu
            </button>
          )}
        </div>
      )}
      {inReview && (
        <div className="reviewBanner">
          <span>
            {byForeman ? 'Odovzdané majstrovi na potvrdenie' : 'Odovzdané na kontrolu TK'}
            {p.submittedBy ? ` – ${p.submittedBy}` : ''}
            {p.submittedAt ? `, ${new Date(p.submittedAt).toLocaleString('sk-SK')}` : ''}.
          </span>
          {canApprove && (
            <span className="reviewActions">
              <button type="button" className="danger" onClick={returnToWorker} disabled={action.busy}>
                Vrátiť na doplnenie
              </button>
              <button
                type="button"
                onClick={approve}
                disabled={action.busy || pendingPoints.length > 0}
                title={pendingPoints.length ? 'Najprv potvrďte všetky kontrolné body TK' : undefined}
              >
                {byForeman ? 'Potvrdiť protokol' : 'Schváliť protokol'}
              </button>
            </span>
          )}
          {approval === 'points' && pendingPoints.length > 0 && (
            <div className="reviewList">
              <b>Nepotvrdené kontrolné body TK ({pendingPoints.length})</b>
              {canApprove && <small>Kliknite na bod, overte ho a pri bode stlačte „Potvrdiť vykonanie“. Schváliť možno až po potvrdení všetkých.</small>}
              <div className="reviewLinks">
                {pendingPoints.map((f) => (
                  <button type="button" key={f.id} className="linkChip tk" onClick={() => goTo(f)}>
                    {f.label}
                    <small>{f.section}</small>
                  </button>
                ))}
              </div>
            </div>
          )}
          {nokFields.length > 0 && (
            <div className="reviewList">
              <b>Nezhody NOK ({nokFields.length})</b>
              {canApprove && (
                <small>
                  NOK schváleniu nebráni – protokol ich zdokumentuje. Ak sa má nezhoda pred schválením odstrániť, vráťte protokol na doplnenie.
                </small>
              )}
              <div className="reviewLinks">
                {nokFields.map((f) => (
                  <button type="button" key={f.id} className="linkChip nok" onClick={() => goTo(f)}>
                    {f.label}
                    <small>{f.section}</small>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      {p.repeatOf && (
        <div className="notice repeatBanner">
          Opakovaná skúška.{' '}
          <button type="button" className="secondary small" onClick={() => n(`/sets/${s.id}/protocol/${p.repeatOf}`)}>
            Otvoriť pôvodný protokol
          </button>
        </div>
      )}
      {p.repeatedBy && (
        <div className="notice repeatBanner">
          Tento protokol bol nahradený opakovanou skúškou.{' '}
          <button type="button" className="secondary small" onClick={() => n(`/sets/${s.id}/protocol/${p.repeatedBy}`)}>
            Otvoriť opakovanú skúšku
          </button>
        </div>
      )}
      {closed && nokProblem && (
        <div className="returnedBanner">
          <b>NOK v protokole kategórie „{p.protocolType}“ nie je prípustný</b> – súpravu nemožno odovzdať, kým sa skúška nezopakuje bez NOK.
          {can('protocol.add') && myGroup && (
            <button type="button" onClick={repeatProtocol} disabled={action.busy}>
              Opakovať skúšku
            </button>
          )}
        </div>
      )}
      {closed && !nokProblem && !p.repeatedBy && nokCount(p) > 0 && can('protocol.add') && myGroup && (
        <div className="notice repeatBanner">
          Protokol bol uzatvorený s NOK. Ak treba skúšku opakovať, vytvorte nový protokol.{' '}
          <button type="button" className="secondary small" onClick={repeatProtocol} disabled={action.busy}>
            Opakovať skúšku
          </button>
        </div>
      )}
      {closed && (
        <div className="lockedBanner">
          {p.approvedBy ? (byForeman ? 'Protokol potvrdil majster' : 'Protokol schválil kontrolór TK') : 'Protokol je uzatvorený'}
          {p.closedBy ? ` (${p.closedBy}` : ''}
          {p.closedAt ? `, ${new Date(p.closedAt).toLocaleString('sk-SK')})` : p.closedBy ? ')' : ''}. Údaje nemožno meniť.
          {can('protocol.reopen') && (
            <button type="button" className="secondary" onClick={reopen} disabled={action.busy}>
              Znovu otvoriť
            </button>
          )}
        </div>
      )}
      <div className="protocolMeta">
        {/* Čísla zadáva PM/admin pri vozidle súpravy; tu ich môže opraviť len PM a admin. */}
        {can('set.manage') && !closed ? (
          <>
            <label>
              Číslo protokolu
              <DebouncedText value={p.protocolNumber} onCommit={(v) => protocolRepo.updateHeader(p, { protocolNumber: v.trim() }).catch(fail)} />
            </label>
            <label>
              Hlásenie č.
              <DebouncedText value={p.reportNumber} onCommit={(v) => protocolRepo.updateHeader(p, { reportNumber: v.trim() }).catch(fail)} />
            </label>
          </>
        ) : (
          <>
            <div className="metaValue">
              <span>Číslo protokolu</span>
              <b>{p.protocolNumber || '—'}</b>
            </div>
            <div className="metaValue">
              <span>Hlásenie č.</span>
              <b>{p.reportNumber || '—'}</b>
            </div>
          </>
        )}
        <div className="metaValue">
          <span>Kategória</span>
          <b>{p.protocolType}</b>
        </div>
        <div className="metaValue assigneesMeta">
          <span>Pridelené</span>
          <b>{assigneeText(p.assignees, groupsInProtocol, groupLabel)}</b>
          {canAssign && summary && (
            <button type="button" className="secondary small" onClick={() => setAssignOpen(true)}>
              {p.assignees?.length ? 'Zmeniť pridelenie' : 'Prideliť'}
            </button>
          )}
        </div>
        <Status value={p.status} />
        {approval !== 'none' && <small className="approvalInfo">{byForeman ? 'Potvrdzuje majster (bez TK)' : APPROVAL_LABEL[approval]}</small>}
      </div>
      {t.header.measuringMode !== 'hidden' && (
        <Devices p={p} locked={locked} required={t.header.measuringMode === 'required'} onError={fail} />
      )}
      {multiGroup && !locked && !corrector && (
        <div className="professionBar">
          <span>
            Protokol vypĺňa viac skupín ({groupsInProtocol.map(groupLabel).join(', ')}). Body iných skupín sú sivé a nedajú sa upraviť.
          </span>
          <button type="button" className="secondary small" onClick={() => setHideOthers(!hideOthers)}>
            {hideOthers ? 'Zobraziť všetky body' : 'Skryť body iných skupín'}
          </button>
        </div>
      )}
      <div className="workspace">
        <aside>
          {sections.map((x) => {
            const st = sectionStats(x);
            return (
              <button type="button" className={current === x ? 'active' : ''} onClick={() => setSection(x)} key={x}>
                <span>{x}</span>
                <small>
                  {st.tk > 0 && inReview && <span className="tkCount">TK {st.tk} </span>}
                  {st.nok > 0 && <span className="warn">{st.nok} NOK </span>}
                  {st.missing > 0 ? `chýba ${st.missing}` : '✓'}
                </small>
              </button>
            );
          })}
        </aside>
        <section className="fields">
          {(sectionImages[current] || []).length > 0 && (
            <div className="chapterReference">
              {(sectionImages[current] || []).map((x) => (
                <figure key={x.id} onClick={() => setLight(x.dataUrl)}>
                  <img src={x.dataUrl} alt={x.caption || x.name} />
                  <figcaption>{x.caption || x.name}</figcaption>
                </figure>
              ))}
            </div>
          )}
          {toBlocks(fields.filter((f) => f.section === current)).map((block) => {
            if (block.kind === 'info') return <InfoBlock key={block.field.id} title={block.field.label} text={block.field.help} />;
            if (block.kind === 'table')
              return (
                <TableBlock
                  key={`${block.tableId}-${block.rows[0].id}`}
                  table={block.table}
                  rows={block.rows}
                  answers={p.answers}
                  locked={locked}
                  rowLocked={fieldLocked}
                  rowGroup={multiGroup ? (f) => groupLabel(fieldGroup(f, t)) : undefined}
                  change={(f, patch) => answer(f, patch)}
                  addPhotos={(f, blobs) => protocolRepo.addPhotos(p, f.id, blobs)}
                  removePhoto={(f, url) => protocolRepo.removePhoto(p, f.id, url).catch(fail)}
                  queued={queued}
                  light={setLight}
                  onError={(m) => action.setError(m)}
                  inspection={(f) =>
                    approval === 'points' && f.inspectionPoint
                      ? { confirmed: p.inspections?.[f.id], canConfirm: canApprove, onToggle: (v) => void toggleInspection(f, v) }
                      : undefined
                  }
                />
              );
            const f = block.field;
            return (
              <div id={`field-${f.id}`} key={f.id} className={`fieldAnchor${!locked && fieldLocked(f) ? ' foreign' : ''}`}>
              <Field
                f={f}
                a={p.answers[f.id]}
                locked={fieldLocked(f)}
                groupTag={multiGroup ? groupLabel(fieldGroup(f, t)) : undefined}
                change={(patch) => answer(f, patch)}
                addPhotos={(blobs) => protocolRepo.addPhotos(p, f.id, blobs)}
                removePhoto={(url) => protocolRepo.removePhoto(p, f.id, url).catch(fail)}
                queued={queued[f.id] || []}
                light={setLight}
                onError={(m) => action.setError(m)}
                inspection={
                  approval === 'points' && f.inspectionPoint
                    ? { confirmed: p.inspections?.[f.id], canConfirm: canApprove, onToggle: (v) => void toggleInspection(f, v) }
                    : undefined
                }
              />
              </div>
            );
          })}
        </section>
      </div>
      {p.history.length > 0 && (
        <details className="history compact">
          <summary>História protokolu</summary>
          {[...p.history].reverse().map((h) => (
            <div key={h.id}>
              <b>{HISTORY_LABEL[h.action] || h.action}</b>
              <span>
                {new Date(h.createdAt).toLocaleString('sk-SK')}
                {h.user ? ` • ${h.user}` : ''}
              </span>
              {h.note && <p>{h.note}</p>}
            </div>
          ))}
        </details>
      )}
      <div className="sticky">
        <button type="button" className="secondary" onClick={() => n(`/sets/${s.id}`)}>
          Späť na súpravu
        </button>
        <button type="button" className="secondary" onClick={() => n(`/sets/${s.id}/protocol/${p.id}/print`)}>
          Náhľad tlače
        </button>
        {canDeleteProtocol(me, { status: p.status, groupId: t.groupId, groupIds: protocolGroups(t) }) && (
          <button type="button" className="danger" onClick={removeProtocol} disabled={action.busy}>
            Odstrániť protokol
          </button>
        )}
        {!closed && !inReview && can('protocol.close') && myGroup && !notAssigned && (
          <button type="button" onClick={close} disabled={action.busy}>
            {approval === 'none' ? 'Uzatvoriť' : byForeman ? 'Odovzdať majstrovi na potvrdenie' : 'Odovzdať na kontrolu TK'}
          </button>
        )}
      </div>
      {light && <Lightbox src={light} close={() => setLight(undefined)} />}
      {assignOpen && summary && (
        <AssignDialog
          trainsetId={s.id}
          protocols={[summary]}
          label={() => `${vehicle ? vehicle.roleCode || vehicle.label : 'Jednotka'} – ${t.code} ${t.name}`}
          close={() => setAssignOpen(false)}
          done={() => {
            setAssignOpen(false);
            set.reload();
            refreshTasks();
          }}
        />
      )}
    </Shell>
  );
}
