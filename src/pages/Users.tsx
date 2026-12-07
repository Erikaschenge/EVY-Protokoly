import { useState } from 'react';
import { RequirePermission } from '../components/Guard';
import { Shell } from '../components/Shell';
import { ErrorBox, Notice } from '../components/ui';
import { useAction, useAsync } from '../lib/hooks';
import { now, uid } from '../lib/ids';
import { PERMISSION_LABEL, ROLE_LABEL, ROLE_PERMISSIONS, ROLES, type Permission } from '../lib/permissions';
import { hashPin, requirePermission, signIn, useSession } from '../lib/session';
import { isFindingDone } from '../lib/labels';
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
    draft.role !== user.role ||
    draft.active !== user.active ||
    pin !== '' ||
    (draft.groupIds || []).join() !== (user.groupIds || []).join();
  return (
    <div className={`userRow${draft.active ? '' : ' inactive'}`}>
      <label>
        Meno
        <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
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

function UsersContent() {
  const me = useSession();
  const users = useAsync(() => userRepo.list(), []);
  const groupsData = useAsync(() => groupRepo.list(), []);
  const groups = groupsData.data || [];
  const [newGroups, setNewGroups] = useState<string[]>([]);
  const action = useAction();
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('worker');
  const [pin, setPin] = useState('');
  const list = users.data || [];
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
      const user: AppUser = { id, name: name.trim(), role, active: true, groupIds: newGroups, createdAt: stamp, updatedAt: stamp };
      if (pin) user.pinHash = await hashPin(id, pin);
      await userRepo.save(user);
      setName('');
      setPin('');
      setNewGroups([]);
      users.reload();
    });

  return (
    <Shell title="Používatelia a roly">
      <Notice>
        Pilotný režim: používateľ si na zariadení vyberie svoje meno, oprávnenia kontroluje aplikácia. PIN chráni pred omylom, nie je to
        bezpečnostné heslo. Na firemnom serveri ho nahradí firemné prihlásenie.
      </Notice>
      <ErrorBox message={action.error || users.error} onClose={() => action.setError('')} />
      <section className="editorCard">
        <h2>Pridať používateľa</h2>
        <div className="userRow">
          <label>
            Meno a priezvisko
            <input value={name} onChange={(e) => setName(e.target.value)} />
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
      {users.loading && <Notice>Načítavam…</Notice>}
      {list.map((u) => (
        <UserRow
          key={`${u.id}-${u.updatedAt}`}
          user={u}
          groups={groups}
          onSave={save}
          onRemove={remove}
          canDeactivate={!(u.role === 'admin' && activeAdmins.length <= 1)}
          canRemove={u.id !== me?.id && !(u.role === 'admin' && u.active && activeAdmins.length <= 1)}
        />
      ))}
      <PermissionMatrix />
    </Shell>
  );
}
