import { useState } from 'react';
import { ErrorBox } from '../components/ui';
import { useAction, useAsync } from '../lib/hooks';
import { now, uid } from '../lib/ids';
import { ROLE_LABEL } from '../lib/permissions';
import { hashPin, signIn } from '../lib/session';
import { userRepo } from '../repository';
import type { AppUser } from '../types';

export function Login() {
  const users = useAsync(() => userRepo.list(), []);
  const action = useAction();
  const [userId, setUserId] = useState('');
  const [pin, setPin] = useState('');
  const [name, setName] = useState('');
  const active = (users.data || []).filter((u) => u.active);
  const selected = active.find((u) => u.id === userId);
  const firstRun = !users.loading && !users.error && (users.data || []).length === 0;

  const login = () =>
    action.run(async () => {
      if (!selected) throw new Error('Vyberte svoje meno.');
      if (selected.pinHash && (await hashPin(selected.id, pin)) !== selected.pinHash) throw new Error('Nesprávny PIN.');
      signIn(selected);
    });

  const createAdmin = () =>
    action.run(async () => {
      if (!name.trim()) throw new Error('Zadajte meno a priezvisko.');
      if (pin && !/^\d{4,8}$/.test(pin)) throw new Error('PIN musí mať 4 až 8 číslic.');
      const stamp = now();
      const id = uid();
      const admin: AppUser = { id, name: name.trim(), role: 'admin', active: true, pinPrompted: true, createdAt: stamp, updatedAt: stamp };
      if (pin) admin.pinHash = await hashPin(id, pin);
      await userRepo.save(admin);
      signIn(admin);
    });

  return (
    <div className="loginPage">
      <form
        className="loginCard"
        onSubmit={(e) => {
          e.preventDefault();
          void (firstRun ? createAdmin() : login());
        }}
      >
        <img src="./zos-trnava-logo.png" alt="ŽOS Trnava" />
        <h1>Digitálne protokoly</h1>
        <ErrorBox message={action.error || users.error} />
        {users.loading && <p>Načítavam používateľov…</p>}
        {firstRun && (
          <>
            <p>Prvé spustenie: vytvorte účet administrátora. Ďalších používateľov potom pridáte v časti Používatelia.</p>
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
          </>
        )}
        {!firstRun && !users.loading && (
          <>
            <label>
              Kto ste?
              <select value={userId} onChange={(e) => setUserId(e.target.value)} autoFocus>
                <option value="">Vyberte svoje meno</option>
                {active.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} – {ROLE_LABEL[u.role]}
                  </option>
                ))}
              </select>
            </label>
            {selected?.pinHash && (
              <label>
                PIN
                <input value={pin} onChange={(e) => setPin(e.target.value)} inputMode="numeric" type="password" autoComplete="current-password" />
              </label>
            )}
            <button type="submit" disabled={action.busy || !selected}>
              Prihlásiť
            </button>
            <small>Ak v zozname nie ste, požiadajte administrátora o pridanie.</small>
          </>
        )}
        {users.error && (
          <button type="button" className="secondary" onClick={users.reload}>
            Skúsiť znova
          </button>
        )}
      </form>
    </div>
  );
}
