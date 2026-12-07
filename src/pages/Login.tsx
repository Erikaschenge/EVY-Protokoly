import { useMemo, useState } from 'react';
import { ErrorBox } from '../components/ui';
import { useAction, useAsync } from '../lib/hooks';
import { now, uid } from '../lib/ids';
import { ROLE_LABEL, ROLES } from '../lib/permissions';
import { hashPin, signIn } from '../lib/session';
import { groupRepo, userRepo } from '../repository';
import type { AppUser, Role, WorkGroup } from '../types';

const RECENT_KEY = 'evy_recent_logins';
const RECENT_MAX = 6;
const NO_GROUP = '__none__';
/** Roly, ktoré sa pri výbere ďalej delia podľa pracovných skupín */
const GROUPED_ROLES: Role[] = ['worker', 'foreman'];
const ROLE_PLURAL: Record<Role, string> = {
  worker: 'Pracovníci',
  foreman: 'Majstri',
  head_foreman: 'Hlavní majstri',
  inspector: 'Kontrolóri TK',
  project_manager: 'Projektoví manažéri',
  tpv: 'TPV',
  admin: 'Administrátori',
};

/** Porovnávanie bez diakritiky a veľkosti písmen. */
const norm = (v: string) =>
  v
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

function readRecent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function rememberRecent(id: string) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...readRecent().filter((x) => x !== id)].slice(0, RECENT_MAX)));
  } catch {
    /* bez úložiska sa naposledy prihlásení nepamätajú */
  }
}

function groupNames(u: AppUser, groups: WorkGroup[]) {
  return groups.filter((g) => u.groupIds?.includes(g.id)).map((g) => g.name);
}

function UserTile({ user, groups, onPick }: { user: AppUser; groups: WorkGroup[]; onPick: (u: AppUser) => void }) {
  const gs = groupNames(user, groups);
  return (
    <button type="button" className="userTile" onClick={() => onPick(user)}>
      <strong>{user.name}</strong>
      <small>
        {ROLE_LABEL[user.role]}
        {gs.length ? ` • ${gs.join(', ')}` : ''}
      </small>
    </button>
  );
}

function FirstRun() {
  const action = useAction();
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const createAdmin = () =>
    action.run(async () => {
      if (!name.trim()) throw new Error('Zadajte meno a priezvisko.');
      if (pin && !/^\d{4,8}$/.test(pin)) throw new Error('PIN musí mať 4 až 8 číslic.');
      const stamp = now();
      const id = uid();
      const admin: AppUser = { id, name: name.trim(), role: 'admin', active: true, pinPrompted: true, createdAt: stamp, updatedAt: stamp };
      if (pin) admin.pinHash = await hashPin(id, pin);
      await userRepo.save(admin);
      rememberRecent(id);
      signIn(admin);
    });
  return (
    <form
      className="loginStep"
      onSubmit={(e) => {
        e.preventDefault();
        void createAdmin();
      }}
    >
      <p>Prvé spustenie: vytvorte účet administrátora. Ďalších používateľov potom pridáte v časti Používatelia.</p>
      <ErrorBox message={action.error} />
      <label>
        Meno a priezvisko
        <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      </label>
      <label>
        PIN (nepovinný, 4 – 8 číslic)
        <input value={pin} onChange={(e) => setPin(e.target.value)} inputMode="numeric" type="password" autoComplete="new-password" />
      </label>
      <button type="submit" disabled={action.busy}>
        Vytvoriť administrátora
      </button>
    </form>
  );
}

function Confirm({ user, groups, back }: { user: AppUser; groups: WorkGroup[]; back: () => void }) {
  const action = useAction();
  const [pin, setPin] = useState('');
  const login = () =>
    action.run(async () => {
      if (user.pinHash && (await hashPin(user.id, pin)) !== user.pinHash) {
        setPin('');
        throw new Error('Nesprávny PIN.');
      }
      rememberRecent(user.id);
      signIn(user);
    });
  const gs = groupNames(user, groups);
  return (
    <form
      className="loginStep"
      onSubmit={(e) => {
        e.preventDefault();
        void login();
      }}
    >
      <div className="loginWho">
        <strong>{user.name}</strong>
        <span>
          {ROLE_LABEL[user.role]}
          {gs.length ? ` • ${gs.join(', ')}` : ''}
        </span>
      </div>
      <ErrorBox message={action.error} />
      {user.pinHash && (
        <label>
          PIN
          <input
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
            inputMode="numeric"
            type="password"
            autoComplete="current-password"
            autoFocus
          />
        </label>
      )}
      <button type="submit" disabled={action.busy || (!!user.pinHash && !pin)} autoFocus={!user.pinHash}>
        Prihlásiť sa
      </button>
      <button type="button" className="secondary" onClick={back}>
        Nie som to ja – späť
      </button>
    </form>
  );
}

function Picker({ users, groups, onPick }: { users: AppUser[]; groups: WorkGroup[]; onPick: (u: AppUser) => void }) {
  const [query, setQuery] = useState('');
  const [role, setRole] = useState<Role>();
  const [groupId, setGroupId] = useState<string>();
  const recent = useMemo(
    () =>
      readRecent()
        .map((id) => users.find((u) => u.id === id))
        .filter((u): u is AppUser => !!u),
    [users],
  );
  const byName = (a: AppUser, b: AppUser) => a.name.localeCompare(b.name, 'sk', { numeric: true });
  const q = norm(query.trim());
  const roles = ROLES.filter((r) => users.some((u) => u.role === r));
  const inRole = role ? users.filter((u) => u.role === role) : [];
  const splitByGroup = !!role && GROUPED_ROLES.includes(role) && groups.length > 0;
  const roleGroups = splitByGroup
    ? [
        ...groups.filter((g) => inRole.some((u) => u.groupIds?.includes(g.id))).map((g) => ({ id: g.id, name: g.name })),
        ...(inRole.some((u) => !u.groupIds?.some((id) => groups.some((g) => g.id === id))) ? [{ id: NO_GROUP, name: 'Bez skupiny' }] : []),
      ]
    : [];
  const inGroup = (u: AppUser) =>
    groupId === NO_GROUP ? !u.groupIds?.some((id) => groups.some((g) => g.id === id)) : !!u.groupIds?.includes(groupId || '');
  const listed = q
    ? users
        .filter((u) => norm(u.name).includes(q) || (u.personalNumber || '').includes(q) || groupNames(u, groups).some((g) => norm(g).includes(q)))
        .sort(byName)
    : role && (!splitByGroup || groupId || roleGroups.length <= 1)
      ? inRole.filter((u) => !splitByGroup || !groupId || inGroup(u)).sort(byName)
      : [];

  return (
    <div className="loginStep">
      {recent.length > 0 && !q && !role && (
        <section>
          <h2>Naposledy na tomto zariadení</h2>
          <div className="userTiles">
            {recent.map((u) => (
              <UserTile key={u.id} user={u} groups={groups} onPick={onPick} />
            ))}
          </div>
        </section>
      )}

      <label>
        Nájdite svoje meno
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Meno, osobné číslo alebo skupina…"
          autoFocus
          autoComplete="off"
        />
      </label>

      {!q && (
        <section>
          <h2>alebo vyberte podľa funkcie</h2>
          <div className="chips">
            {roles.map((r) => (
              <button
                type="button"
                key={r}
                className={role === r ? 'active' : ''}
                aria-pressed={role === r}
                onClick={() => {
                  setRole(role === r ? undefined : r);
                  setGroupId(undefined);
                }}
              >
                {ROLE_PLURAL[r]} <span>{users.filter((u) => u.role === r).length}</span>
              </button>
            ))}
          </div>
          {splitByGroup && roleGroups.length > 1 && (
            <div className="chips sub">
              {roleGroups.map((g) => (
                <button
                  type="button"
                  key={g.id}
                  className={groupId === g.id ? 'active' : ''}
                  aria-pressed={groupId === g.id}
                  onClick={() => setGroupId(groupId === g.id ? undefined : g.id)}
                >
                  {g.name}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {listed.length > 0 && (
        <div className="userTiles">
          {listed.map((u) => (
            <UserTile key={u.id} user={u} groups={groups} onPick={onPick} />
          ))}
        </div>
      )}
      {q && !listed.length && <p className="emptySection">Nikto s takým menom. Skúste inú časť mena.</p>}
      {!q && splitByGroup && roleGroups.length > 1 && !groupId && <p className="emptySection">Vyberte svoju pracovnú skupinu.</p>}
      <small>Ak sa v zozname nenájdete, požiadajte administrátora o pridanie.</small>
    </div>
  );
}

export function Login() {
  const data = useAsync(() => Promise.all([userRepo.list(), groupRepo.list()]), []);
  const [selected, setSelected] = useState<AppUser>();
  const all = data.data?.[0] || [];
  const groups = data.data?.[1] || [];
  const active = all.filter((u) => u.active);
  const firstRun = !data.loading && !data.error && all.length === 0;

  return (
    <div className="loginPage">
      <div className="loginCard">
        <img src="./zos-trnava-logo.png" alt="ŽOS Trnava" />
        <h1>Digitálne protokoly</h1>
        <ErrorBox message={data.error} />
        {data.loading && <p>Načítavam používateľov…</p>}
        {data.error && (
          <button type="button" className="secondary" onClick={data.reload}>
            Skúsiť znova
          </button>
        )}
        {firstRun && <FirstRun />}
        {!firstRun && !data.loading && !data.error && (
          selected ? (
            <Confirm user={selected} groups={groups} back={() => setSelected(undefined)} />
          ) : (
            <Picker users={active} groups={groups} onPick={setSelected} />
          )
        )}
      </div>
    </div>
  );
}
