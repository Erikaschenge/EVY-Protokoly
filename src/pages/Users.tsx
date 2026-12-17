import { useEffect, useState } from 'react';
import { RequirePermission } from '../components/Guard';
import { Shell } from '../components/Shell';
import { ErrorBox, Notice } from '../components/ui';
import { useAction, useAsync } from '../lib/hooks';
import { now, uid } from '../lib/ids';
import { PERMISSION_LABEL, ROLE_LABEL, ROLE_PERMISSIONS, ROLES, type Permission } from '../lib/permissions';
import { hashPin, requirePermission, signIn, useSession } from '../lib/session';
import { isFindingDone } from '../lib/labels';
import { DEFAULT_TRAVELER_RIGHTS, TRAVELER_RIGHTS } from '../lib/traveler';
import { findingRepo, groupRepo, userRepo } from '../repository';
import type { AppUser, Role, WorkGroup } from '../types';

function PermissionMatrix() {
  return (
    <details className="matrix">
      <summary>Prehľad oprávnení rolí</summary>
      <div className="tableScroll">
        <table className="results">
          <thead>
            <tr>
              <th>Oprávnenie</th>
              {ROLES.map((r) => (
                <th key={r}>{ROLE_LABEL[r]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(Object.keys(PERMISSION_LABEL) as Permission[]).map((p) => (
              <tr key={p}>
                <td>{PERMISSION_LABEL[p]}</td>
                {ROLES.map((r) => (
                  <td key={r} className="resultCell">
                    {ROLE_PERMISSIONS[r].includes(p) ? '✓' : ''}
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <th colSpan={ROLES.length + 1}>Sprievodka opravy – predvolene potvrdzuje (admin môže zmeniť pri používateľovi)</th>
            </tr>
            {TRAVELER_RIGHTS.map((x) => (
              <tr key={x.key}>
                <td>{x.label}</td>
                {ROLES.map((r) => (
                  <td key={r} className="resultCell">
                    {DEFAULT_TRAVELER_RIGHTS[r].includes(x.key) ? '✓' : ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function GroupChecks({ groups, value, onChange }: { groups: WorkGroup[]; value: string[]; onChange: (ids: string[]) => void }) {
  if (!groups.length) return null;
  return (
    <fieldset className="groupChecks">
      <legend>Pracovné skupiny</legend>
      {groups
        .filter((g) => g.active || value.includes(g.id))
        .map((g) => (
          <label className="check" key={g.id}>
            <input
              type="checkbox"
              checked={value.includes(g.id)}
              onChange={(e) => onChange(e.target.checked ? [...value, g.id] : value.filter((x) => x !== g.id))}
            />
            {g.name}
          </label>
        ))}
    </fieldset>
  );
}

/** Čo smie používateľ potvrdzovať v sprievodke – predvolené podľa role, alebo vlastné nastavenie admina. */
function TravelerRights({ role, value, onChange }: { role: Role; value: string[] | undefined; onChange: (v: string[] | undefined) => void }) {
  const keys = TRAVELER_RIGHTS.map((r) => r.key);
  const custom = value !== undefined;
  const current = value ?? DEFAULT_TRAVELER_RIGHTS[role] ?? [];
  const extra = current.filter((x) => !keys.includes(x)).join(', ');
  const [text, setText] = useState(extra);
  useEffect(() => setText(extra), [extra]);
  if (role === 'admin' || !ROLE_PERMISSIONS[role]?.includes('traveler.view')) return null;
  const toggle = (k: string, on: boolean) => onChange(on ? [...current, k] : current.filter((x) => x !== k));
  const commitExtra = () =>
    onChange([
      ...current.filter((x) => keys.includes(x)),
      ...text
        .split(/[,;]/)
        .map((x) => x.trim())
        .filter(Boolean),
    ]);
  const short = (k: string) => (k === 'GROUPS' ? 'všetky skupiny' : k === 'OTHER' ? 'iné útvary' : k === 'EXT' ? 'záznamy mimo aplikácie' : k);
  const summary = current.length ? current.map(short).join(', ') : 'len náhľad';
  return (
    <details className="travelerRightsBox">
      <summary>
        Sprievodka opravy – potvrdzuje: <b>{custom ? summary : `podľa role (${summary})`}</b>
      </summary>
    <fieldset className="groupChecks travelerRights">
      <label className="check">
        <input type="checkbox" checked={!custom} onChange={(e) => onChange(e.target.checked ? undefined : [...(DEFAULT_TRAVELER_RIGHTS[role] || [])])} />
        podľa role (predvolené)
      </label>
      {TRAVELER_RIGHTS.map((r) => (
        <label className="check" key={r.key}>
          <input type="checkbox" disabled={!custom} checked={current.includes(r.key)} onChange={(e) => toggle(r.key, e.target.checked)} />
          {r.label}
        </label>
      ))}
      <label className="travelerExtra">
        Ďalšie označenia zo stĺpcov Vykonal / Kontroloval <small>(napr. 1600, EAE – oddelené čiarkou)</small>
        <input disabled={!custom} value={text} onChange={(e) => setText(e.target.value)} onBlur={commitExtra} />
      </label>
      <small>
        {role === 'foreman' || role === 'head_foreman' ? 'Riadky vlastných pracovných skupín potvrdzuje majster vždy. ' : ''}
        {role === 'tpv' ? 'TPV má sprievodku predvolene len na náhľad. ' : ''}
        Pracovník sprievodku neotvára.
      </small>
    </fieldset>
    </details>
  );
}

function UserRow({
  user,
  onSave,
  onRemove,
  canDeactivate,
  canRemove,
  groups,
}: {
  user: AppUser;
  onSave: (u: AppUser, pin?: string | null) => Promise<void>;
  onRemove: (u: AppUser) => Promise<void>;
  canDeactivate: boolean;
  canRemove: boolean;
  groups: WorkGroup[];
}) {
  const [draft, setDraft] = useState(user);
  const [pin, setPin] = useState('');
  const dirty =
    draft.name !== user.name ||
    (draft.personalNumber || '') !== (user.personalNumber || '') ||
    draft.role !== user.role ||
    draft.active !== user.active ||
    pin !== '' ||
    (draft.groupIds || []).join() !== (user.groupIds || []).join() ||
    JSON.stringify(draft.travelerRights ?? null) !== JSON.stringify(user.travelerRights ?? null);
  return (
    <div className={`userRow${draft.active ? '' : ' inactive'}`}>
      <label>
        Meno
        <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
      </label>
      <label>
        Osobné číslo
        <input value={draft.personalNumber || ''} onChange={(e) => setDraft({ ...draft, personalNumber: e.target.value.trim() || undefined })} />
      </label>
      <label>
        Rola
        <select value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value as Role })}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </select>
      </label>
      <label>
        {user.pinHash ? 'Nový PIN' : 'PIN (nepovinný)'}
        <input value={pin} onChange={(e) => setPin(e.target.value)} inputMode="numeric" type="password" autoComplete="new-password" placeholder={user.pinHash ? 'nastavený' : ''} />
      </label>
      <label className="check">
        <input type="checkbox" checked={draft.active} disabled={!canDeactivate && draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />
        Aktívny
      </label>
      <GroupChecks groups={groups} value={draft.groupIds || []} onChange={(groupIds) => setDraft({ ...draft, groupIds })} />
      <TravelerRights role={draft.role} value={draft.travelerRights} onChange={(travelerRights) => setDraft({ ...draft, travelerRights })} />
      <div className="userActions">
        {canRemove && (
          <button type="button" className="danger small" onClick={() => void onRemove(user)}>
            Odstrániť
          </button>
        )}
        {user.pinHash && (
          <button type="button" className="secondary small" onClick={() => void onSave(draft, null)}>
            Zrušiť PIN
          </button>
        )}
        <button
          type="button"
          disabled={!dirty}
          onClick={async () => {
            await onSave(draft, pin || undefined);
            setPin('');
          }}
        >
          Uložiť
        </button>
      </div>
    </div>
  );
}

export function UsersPage() {
  return (
    <RequirePermission permission="users.manage" title="Používatelia">
      <UsersContent />
    </RequirePermission>
  );
}

function GroupsSection({ groups, reload }: { groups: WorkGroup[]; reload: () => void }) {
  const action = useAction();
  const [name, setName] = useState('');
  const save = (g: WorkGroup) =>
    action.run(async () => {
      requirePermission('users.manage');
      if (!g.name.trim()) throw new Error('Zadajte názov skupiny.');
      await groupRepo.save({ ...g, name: g.name.trim() });
      reload();
    });
  return (
    <section className="editorCard">
      <h2>Pracovné skupiny</h2>
      <p className="subjectLine">
        Majster a pracovník vidia protokoly a chyby svojich skupín; hlavný majster, kontrolór, TPV a PM vidia všetky. Používateľ bez skupiny vidí všetko.
      </p>
      <ErrorBox message={action.error} onClose={() => action.setError('')} />
      <div className="groupList">
        {groups.map((g) => (
          <div key={g.id} className={`groupItem${g.active ? '' : ' inactive'}`}>
            <span>{g.name}</span>
            <button
              type="button"
              className="secondary small"
              onClick={() => {
                const v = window.prompt('Nový názov skupiny', g.name)?.trim();
                if (v) void save({ ...g, name: v });
              }}
            >
              Premenovať
            </button>
            <button type="button" className="secondary small" onClick={() => void save({ ...g, active: !g.active })}>
              {g.active ? 'Deaktivovať' : 'Aktivovať'}
            </button>
          </div>
        ))}
      </div>
      <div className="assignRow">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="napr. Elektro, Mechanika, Interiér" aria-label="Názov novej skupiny" />
        <button
          type="button"
          disabled={action.busy || !name.trim()}
          onClick={() => {
            const stamp = now();
            if (groups.some((g) => g.name.toLowerCase() === name.trim().toLowerCase())) return action.setError('Skupina s týmto názvom už existuje.');
            void save({ id: uid(), name, active: true, createdAt: stamp, updatedAt: stamp }).then(() => setName(''));
          }}
        >
          Pridať skupinu
        </button>
      </div>
    </section>
  );
}

/** Roly, pri ktorých sa zoznam ďalej delí podľa pracovných skupín */
const GROUPED_ROLES: Role[] = ['worker', 'foreman'];
const ROLE_PLURAL: Record<Role, string> = {
  worker: 'Pracovníci',
  foreman: 'Majstri',
  head_foreman: 'Hlavní majstri',
  inspector: 'Kontrolóri TK',
  project_manager: 'Projektoví manažéri',
  tpv: 'Pracovníci TPV',
  admin: 'Administrátori',
};
const NO_GROUP = '__none__';

type Section = { key: string; title: string; users: AppUser[]; addRole?: Role; addGroup?: string; sub?: Section[] };

const byName = (a: AppUser, b: AppUser) => a.name.localeCompare(b.name, 'sk');
const byRoleThenName = (a: AppUser, b: AppUser) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || byName(a, b);

function groupSections(users: AppUser[], groups: WorkGroup[], role: Role | undefined, keyPrefix: string): Section[] {
  const out: Section[] = groups
    .filter((g) => g.active || users.some((u) => u.groupIds?.includes(g.id)))
    .map((g) => ({
      key: `${keyPrefix}-${g.id}`,
      title: g.name + (g.active ? '' : ' (neaktívna skupina)'),
      users: users.filter((u) => u.groupIds?.includes(g.id)),
      addRole: role,
      addGroup: g.id,
    }));
  out.push({
    key: `${keyPrefix}-${NO_GROUP}`,
    title: 'Bez pracovnej skupiny',
    users: users.filter((u) => !u.groupIds?.length || !u.groupIds.some((id) => groups.some((g) => g.id === id))),
    addRole: role,
  });
  return out;
}

function buildSections(users: AppUser[], groups: WorkGroup[], view: 'role' | 'group'): Section[] {
  if (view === 'group') return groupSections([...users].sort(byRoleThenName), groups, undefined, 'g');
  return ROLES.map((r) => {
    const members = users.filter((u) => u.role === r).sort(byName);
    return {
      key: r,
      title: ROLE_PLURAL[r],
      users: members,
      addRole: r,
      sub: GROUPED_ROLES.includes(r) && groups.length ? groupSections(members, groups, r, r) : undefined,
    };
  });
}

function UsersContent() {
  const me = useSession();
  const users = useAsync(() => userRepo.list(), []);
  const groupsData = useAsync(() => groupRepo.list(), []);
  const groups = groupsData.data || [];
  const [newGroups, setNewGroups] = useState<string[]>([]);
  const action = useAction();
  const [name, setName] = useState('');
  const [personalNumber, setPersonalNumber] = useState('');
  const [role, setRole] = useState<Role>('worker');
  const [pin, setPin] = useState('');
  const list = users.data || [];
  const [view, setView] = useState<'role' | 'group'>(() => {
    try {
      return localStorage.getItem('evy_users_view') === 'group' ? 'group' : 'role';
    } catch {
      return 'role';
    }
  });
  const [query, setQuery] = useState('');
  const [showInactive, setShowInactive] = useState(true);
  const activeAdmins = list.filter((u) => u.active && u.role === 'admin');

  /** pin: string = nastaviť nový, null = zrušiť, undefined = nemeniť */
  const save = (u: AppUser, newPin?: string | null) =>
    action.run(async () => {
      requirePermission('users.manage');
      if (!u.name.trim()) throw new Error('Meno nesmie byť prázdne.');
      if (newPin && !/^\d{4,8}$/.test(newPin)) throw new Error('PIN musí mať 4 až 8 číslic.');
      const original = list.find((x) => x.id === u.id);
      const losesAdmin = original?.role === 'admin' && original.active && (u.role !== 'admin' || !u.active);
      if (losesAdmin && activeAdmins.length <= 1) throw new Error('Musí zostať aspoň jeden aktívny administrátor.');
      const next: AppUser = { ...u, name: u.name.trim() };
      if (newPin === null) delete next.pinHash;
      else if (newPin) next.pinHash = await hashPin(u.id, newPin);
      await userRepo.save(next);
      if (me && me.id === next.id) signIn(next);
      users.reload();
    });

  const remove = (u: AppUser) =>
    action.run(async () => {
      requirePermission('users.manage');
      if (me && me.id === u.id) throw new Error('Nemôžete odstrániť sám seba.');
      if (u.role === 'admin' && u.active && activeAdmins.length <= 1) throw new Error('Musí zostať aspoň jeden aktívny administrátor.');
      const assigned = (await findingRepo.list()).filter((f) => f.assignedTo === u.id && !isFindingDone(f.status));
      const note = assigned.length
        ? `\n\nPoužívateľ má pridelených ${assigned.length} otvorených chýb (${assigned
            .slice(0, 5)
            .map((f) => f.number)
            .join(', ')}${assigned.length > 5 ? ', …' : ''}). Pridelenie zostane na jeho meno – majster ich bude musieť prideliť inému pracovníkovi.`
        : '';
      if (
        !window.confirm(
          `Natrvalo odstrániť používateľa ${u.name}?\n\nJeho meno zostane v histórii protokolov a chýb. Ak chcete len zabrániť prihláseniu, stačí ho deaktivovať.${note}`,
        )
      )
        return;
      await userRepo.remove(u.id);
      users.reload();
    });

  const add = () =>
    action.run(async () => {
      requirePermission('users.manage');
      if (!name.trim()) throw new Error('Zadajte meno a priezvisko.');
      if (list.some((u) => u.name.toLowerCase() === name.trim().toLowerCase())) throw new Error('Používateľ s týmto menom už existuje.');
      if (pin && !/^\d{4,8}$/.test(pin)) throw new Error('PIN musí mať 4 až 8 číslic.');
      const stamp = now();
      const id = uid();
      const user: AppUser = {
        id,
        name: name.trim(),
        personalNumber: personalNumber.trim() || undefined,
        role,
        active: true,
        groupIds: newGroups,
        createdAt: stamp,
        updatedAt: stamp,
      };
      if (pin) user.pinHash = await hashPin(id, pin);
      await userRepo.save(user);
      setName('');
      setPersonalNumber('');
      setPin('');
      setNewGroups([]);
      users.reload();
    });

  const changeView = (v: 'role' | 'group') => {
    setView(v);
    try {
      localStorage.setItem('evy_users_view', v);
    } catch {
      /* bez úložiska sa voľba nepamätá */
    }
  };
  const prepareAdd = (r?: Role, groupId?: string) => {
    if (r) setRole(r);
    setNewGroups(groupId ? [groupId] : []);
    document.getElementById('addUser')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.setTimeout(() => document.getElementById('addUserName')?.focus(), 300);
  };
  const visible = list.filter(
    (u) =>
      (showInactive || u.active) &&
      (u.name.toLowerCase().includes(query.trim().toLowerCase()) || (!!query.trim() && (u.personalNumber || '').includes(query.trim()))),
  );
  const filtering = query.trim() !== '';
  const sections = buildSections(visible, groups, view);
  const row = (u: AppUser, sectionKey: string) => (
    <UserRow
      key={`${sectionKey}-${u.id}-${u.updatedAt}`}
      user={u}
      groups={groups}
      onSave={save}
      onRemove={remove}
      canDeactivate={!(u.role === 'admin' && activeAdmins.length <= 1)}
      canRemove={u.id !== me?.id && !(u.role === 'admin' && u.active && activeAdmins.length <= 1)}
    />
  );
  const sectionHead = (sec: Section, level: 'h3' | 'h4') => {
    const H = level;
    return (
      <summary className="userSectionHead">
        <H>
          {sec.title} <span className="count">({sec.users.length})</span>
        </H>
        <button
          type="button"
          className="secondary small"
          onClick={(e) => {
            e.preventDefault();
            prepareAdd(sec.addRole, sec.addGroup);
          }}
        >
          + Pridať sem
        </button>
      </summary>
    );
  };

  return (
    <Shell title="Používatelia a roly">
      <Notice>
        Pilotný režim: používateľ si na zariadení vyberie svoje meno, oprávnenia kontroluje aplikácia. PIN chráni pred omylom, nie je to
        bezpečnostné heslo. Na firemnom serveri ho nahradí firemné prihlásenie.
      </Notice>
      <ErrorBox message={action.error || users.error} onClose={() => action.setError('')} />
      <section className="editorCard" id="addUser">
        <h2>Pridať používateľa</h2>
        <div className="userRow">
          <label>
            Meno a priezvisko
            <input id="addUserName" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            Osobné číslo
            <input value={personalNumber} onChange={(e) => setPersonalNumber(e.target.value)} />
          </label>
          <label>
            Rola
            <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
          </label>
          <label>
            PIN (nepovinný)
            <input value={pin} onChange={(e) => setPin(e.target.value)} inputMode="numeric" type="password" autoComplete="new-password" />
          </label>
          <GroupChecks groups={groups} value={newGroups} onChange={setNewGroups} />
          <div className="userActions">
            <button type="button" onClick={add} disabled={action.busy}>
              Pridať
            </button>
          </div>
        </div>
      </section>
      <GroupsSection groups={groups} reload={groupsData.reload} />
      <h2>Používatelia ({list.length})</h2>
      <div className="userToolbar">
        <div className="protocolTabs">
          <button type="button" className={view === 'role' ? 'active' : ''} onClick={() => changeView('role')}>
            Podľa roly
          </button>
          <button type="button" className={view === 'group' ? 'active' : ''} onClick={() => changeView('group')}>
            Podľa pracovnej skupiny
          </button>
        </div>
        <input aria-label="Hľadať používateľa" placeholder="Hľadať meno…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <label className="check">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          Zobraziť neaktívnych
        </label>
      </div>
      {view === 'group' && !groups.length && <Notice>Zatiaľ nie sú založené žiadne pracovné skupiny – založíte ich vyššie.</Notice>}
      {users.loading && <Notice>Načítavam…</Notice>}
      {sections
        .filter((sec) => !filtering || sec.users.length)
        .map((sec) => (
          <details key={sec.key} className="userSection" open={sec.users.length > 0 || undefined}>
            {sectionHead(sec, 'h3')}
            {sec.sub
              ? sec.sub
                  .filter((sub) => sub.users.length || !filtering)
                  .map((sub) => (
                    <details key={sub.key} className="userSection sub" open={sub.users.length > 0 || undefined}>
                      {sectionHead(sub, 'h4')}
                      {sub.users.map((u) => row(u, sub.key))}
                      {!sub.users.length && <small className="emptySection">Nikto</small>}
                    </details>
                  ))
              : sec.users.map((u) => row(u, sec.key))}
            {!sec.sub && !sec.users.length && <small className="emptySection">Nikto</small>}
          </details>
        ))}
      {filtering && !visible.length && <div className="empty">Žiadny používateľ nezodpovedá hľadaniu.</div>}
      <PermissionMatrix />
    </Shell>
  );
}
