import { useMemo, useState } from 'react';
import { useAsync } from '../lib/hooks';
import { ASSIGNABLE_ROLES, ROLE_LABEL, seesAllGroups } from '../lib/permissions';
import { currentUser, requirePermission } from '../lib/session';
import { groupRepo, protocolRepo, userRepo } from '../repository';
import type { AppUser, PersonRef, ProtocolSummary } from '../types';
import { ErrorBox } from './ui';

/** Protokol bez skupín (staré šablóny) – pridelenie bez skupiny. */
const NO_GROUP = '';

/**
 * Pridelenie jedného alebo viacerých protokolov pracovníkom po pracovných skupinách.
 * Pracovník sa pridelí len k protokolom, v ktorých má jeho skupina body; majster prideľuje len za svoje skupiny,
 * hlavný majster a admin za všetky. Pridelenie ostatných skupín ostáva nezmenené.
 */
export function AssignDialog({
  trainsetId,
  protocols,
  label,
  close,
  done,
}: {
  trainsetId: string;
  protocols: ProtocolSummary[];
  /** Popis protokolu v zozname (napr. vozidlo + názov) */
  label: (p: ProtocolSummary) => string;
  close: () => void;
  done: () => void;
}) {
  const me = currentUser();
  const users = useAsync(() => userRepo.list(), []);
  const groupList = useAsync(() => groupRepo.list(), []);
  const groupName = (id: string) => (id === NO_GROUP ? 'bez skupiny' : groupList.data?.find((g) => g.id === id)?.name || id);

  /** Skupiny protokolu, za ktoré smie prihlásený prideľovať. */
  const allowed = (p: ProtocolSummary): string[] => {
    const groups = p.pointGroups?.length ? p.pointGroups : [NO_GROUP];
    if (seesAllGroups(me) || groups[0] === NO_GROUP) return groups;
    return groups.filter((g) => me?.groupIds?.includes(g));
  };
  const allAllowed = useMemo(() => [...new Set(protocols.flatMap(allowed))], [protocols, me]); // eslint-disable-line react-hooks/exhaustive-deps
  const inGroup = (u: AppUser, g: string) => g === NO_GROUP || !!u.groupIds?.includes(g);

  const initial = protocols.flatMap((p) => (p.assignees || []).filter((a) => !a.groupId || allowed(p).includes(a.groupId)).map((a) => a.id));
  const [picked, setPicked] = useState<string[]>([...new Set(initial)]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Ponúkajú sa len pracovníci skupín, za ktoré sa v tomto pridelení prideľuje.
  const candidates = (users.data || []).filter((u) => u.active && ASSIGNABLE_ROLES.includes(u.role) && allAllowed.some((g) => inGroup(u, g)));
  const q = query.trim().toLowerCase();
  const visible = candidates.filter((u) => !q || u.name.toLowerCase().includes(q) || (u.personalNumber || '').includes(q));
  const pickedUsers = candidates.filter((u) => picked.includes(u.id));
  const toggle = (id: string) => setPicked((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));

  /** Výsledné pridelenie protokolu: skupiny, ktoré sa menia, a ľudia za ne. */
  const plan = (p: ProtocolSummary) => {
    const groups = allowed(p);
    const before = p.assignees || [];
    const change = groups.filter(
      (g) => pickedUsers.some((u) => inGroup(u, g)) || before.some((a) => (a.groupId || NO_GROUP) === g && initial.includes(a.id) && !picked.includes(a.id)),
    );
    const people: PersonRef[] = change.flatMap((g) =>
      pickedUsers.filter((u) => inGroup(u, g)).map((u) => ({ id: u.id, name: u.name, personalNumber: u.personalNumber, groupId: g === NO_GROUP ? undefined : g })),
    );
    // Každú osobu za danú skupinu len raz.
    const unique = people.filter((x, i) => people.findIndex((y) => y.id === x.id && y.groupId === x.groupId) === i);
    return { change, people: unique };
  };
  /** Kto bude po uložení pridelený za skupinu g. */
  const after = (p: ProtocolSummary, g: string) => {
    const { change, people } = plan(p);
    const list = change.includes(g) ? people.filter((x) => (x.groupId || NO_GROUP) === g) : (p.assignees || []).filter((a) => (a.groupId || NO_GROUP) === g);
    return list.map((x) => x.name);
  };

  const save = async () => {
    setError('');
    try {
      const user = requirePermission('protocol.assign');
      const plans = protocols.map((p) => ({ p, ...plan(p) })).filter((x) => x.change.length);
      if (!plans.length) throw new Error('Vyberte pracovníka. Pridelí sa len k protokolom, v ktorých má jeho skupina body.');
      setBusy(true);
      for (const { p: s, change, people } of plans) {
        const p = await protocolRepo.get(trainsetId, s.id);
        if (!p) throw new Error(`Protokol ${label(s)} sa nenašiel – obnovte stránku.`);
        await protocolRepo.assign(
          p,
          people,
          change.filter((g) => g !== NO_GROUP),
          user.name,
        );
      }
      done();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="previewOverlay assignOverlay" role="dialog" aria-modal="true" aria-label="Prideliť protokoly">
      <div className="assignDialog">
        <h2>{protocols.length > 1 ? `Prideliť ${protocols.length} protokolov` : 'Prideliť protokol'}</h2>
        <ErrorBox message={error || users.error} onClose={() => setError('')} />
        <h3>1. Pracovníci ({picked.length} vybraní)</h3>
        <p className="subjectLine">
          Pracovník sa pridelí len k protokolom, v ktorých má jeho pracovná skupina body.
          {!seesAllGroups(me) && ' Prideľujete za svoje skupiny – ostatné skupiny prideľujú ich majstri.'}
        </p>
        <div className="assignFilter">
          <input placeholder="Hľadať meno alebo os. č." value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="assignUsers">
          {visible.map((u) => (
            <label key={u.id} className={`check${picked.includes(u.id) ? ' on' : ''}`}>
              <input type="checkbox" checked={picked.includes(u.id)} onChange={() => toggle(u.id)} />
              <span>
                {u.name}
                <small>
                  {u.personalNumber ? `os. č. ${u.personalNumber} • ` : ''}
                  {ROLE_LABEL[u.role]}
                  {u.groupIds?.length ? ` • ${u.groupIds.map(groupName).join(', ')}` : ''}
                </small>
              </span>
            </label>
          ))}
          {!visible.length && <small>{users.loading ? 'Načítavam pracovníkov…' : 'Žiadny pracovník vašich skupín nevyhovuje.'}</small>}
        </div>
        <h3>2. Výsledné pridelenie</h3>
        <table className="assignTable">
          <thead>
            <tr>
              <th>Protokol</th>
              <th>Pridelenie po skupinách</th>
            </tr>
          </thead>
          <tbody>
            {protocols.map((p) => {
              const groups = p.pointGroups?.length ? p.pointGroups : [NO_GROUP];
              return (
                <tr key={p.id}>
                  <td>
                    {label(p)}
                    {p.protocolType && <small className="catTag">{p.protocolType}</small>}
                    {p.spotCheck === 'pending' && <small className="spotTag">výberová kontrola TK – privolať kontrolóra</small>}
                  </td>
                  <td className="groupPlan">
                    {groups.map((g) => {
                      const names = after(p, g);
                      const mine = allowed(p).includes(g);
                      return (
                        <span key={g} className={`groupSlot${names.length ? '' : ' missing'}${mine ? '' : ' other'}`}>
                          <b>{groupName(g)}:</b> {names.length ? names.join(', ') : 'chýba'}
                        </span>
                      );
                    })}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="toolbar">
          <button type="button" className="secondary" onClick={close} disabled={busy}>
            Zrušiť
          </button>
          <button type="button" onClick={save} disabled={busy}>
            {busy ? 'Prideľujem…' : 'Prideliť'}
          </button>
        </div>
      </div>
    </div>
  );
}
