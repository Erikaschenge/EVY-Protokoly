import { useState } from 'react';
import { Shell } from '../components/Shell';
import { ErrorBox } from '../components/ui';
import { useAction, useAsync } from '../lib/hooks';
import { ROLE_LABEL } from '../lib/permissions';
import { hashPin, requireUser, signIn, useSession } from '../lib/session';
import { groupRepo, userRepo } from '../repository';
import type { AppUser } from '../types';

export const PIN_RULE = /^\d{4,8}$/;

/** Nový PIN zadaný dvakrát. Vráti hash alebo vyhodí chybu. */
async function newPinHash(user: AppUser, pin: string, confirm: string): Promise<string> {
  if (!PIN_RULE.test(pin)) throw new Error('PIN musí mať 4 až 8 číslic.');
  if (pin !== confirm) throw new Error('Zadané PIN-y sa nezhodujú.');
  return hashPin(user.id, pin);
}

function PinInput({ label, value, set, autoFocus }: { label: string; value: string; set: (v: string) => void; autoFocus?: boolean }) {
  return (
    <label>
      {label}
      <input
        value={value}
        onChange={(e) => set(e.target.value.replace(/\D/g, '').slice(0, 8))}
        inputMode="numeric"
        type="password"
        autoComplete="new-password"
        autoFocus={autoFocus}
      />
    </label>
  );
}

/** Obrazovka po prvom prihlásení: ponuka nastaviť si PIN. Zobrazí sa iba raz. */
export function PinOffer({ user }: { user: AppUser }) {
  const action = useAction();
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');

  const save = () =>
    action.run(async () => {
      const pinHash = await newPinHash(user, pin, confirm);
      await userRepo.setOwnPin(user.id, pinHash);
      signIn({ ...user, pinHash, pinPrompted: true });
    });
  const skip = () =>
    action.run(async () => {
      await userRepo.markPinPrompted(user.id);
      signIn({ ...user, pinPrompted: true });
    });

  return (
    <div className="loginPage">
      <form
        className="loginCard"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <img src="./zos-trnava-logo.png" alt="ŽOS Trnava" />
        <h1>Vitajte, {user.name}</h1>
        <p>Chcete si nastaviť PIN? Pri ďalšom prihlásení ho bude aplikácia vyžadovať, takže sa za vás nikto omylom neprihlási.</p>
        <ErrorBox message={action.error} />
        <PinInput label="Nový PIN (4 – 8 číslic)" value={pin} set={setPin} autoFocus />
        <PinInput label="PIN ešte raz" value={confirm} set={setConfirm} />
        <button type="submit" disabled={action.busy || !pin}>
          Nastaviť PIN
        </button>
        <button type="button" className="secondary" onClick={() => void skip()} disabled={action.busy}>
          Teraz nie
        </button>
        <small>PIN si môžete kedykoľvek nastaviť alebo zmeniť v Nastaveniach (kliknutím na svoje meno v hlavičke).</small>
      </form>
    </div>
  );
}

export function SettingsPage() {
  const user = useSession();
  const groups = useAsync(() => groupRepo.list(), []);
  const action = useAction();
  const [current, setCurrent] = useState('');
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [message, setMessage] = useState('');
  if (!user) return null;
  const hasPin = !!user.pinHash;
  const myGroups = (groups.data || []).filter((g) => user.groupIds?.includes(g.id)).map((g) => g.name);

  const verifyCurrent = async (u: AppUser) => {
    if (u.pinHash && (await hashPin(u.id, current)) !== u.pinHash) throw new Error('Súčasný PIN nie je správny.');
  };
  const reset = (text: string) => {
    setCurrent('');
    setPin('');
    setConfirm('');
    setMessage(text);
  };

  const change = () =>
    action.run(async () => {
      setMessage('');
      const u = requireUser();
      await verifyCurrent(u);
      const pinHash = await newPinHash(u, pin, confirm);
      await userRepo.setOwnPin(u.id, pinHash);
      signIn({ ...u, pinHash, pinPrompted: true });
      reset(hasPin ? 'PIN bol zmenený.' : 'PIN bol nastavený.');
    });

  const remove = () =>
    action.run(async () => {
      setMessage('');
      const u = requireUser();
      await verifyCurrent(u);
      if (!window.confirm('Zrušiť PIN? Prihlásiť sa potom bude možné len výberom mena.')) return;
      await userRepo.setOwnPin(u.id, null);
      const next = { ...u, pinPrompted: true };
      delete next.pinHash;
      signIn(next);
      reset('PIN bol zrušený.');
    });

  return (
    <Shell title="Nastavenia">
      <section className="editorCard settingsCard">
        <h2>Môj účet</h2>
        <p>
          <b>{user.name}</b> • {ROLE_LABEL[user.role]}
        </p>
        <p>Osobné číslo: {user.personalNumber || '—'}</p>
        <p>Pracovné skupiny: {myGroups.length ? myGroups.join(', ') : 'žiadne (vidíte všetky)'}</p>
        <small>Meno, osobné číslo, rolu a skupiny mení administrátor.</small>
      </section>
      <section className="editorCard settingsCard">
        <h2>{hasPin ? 'Zmena PIN-u' : 'Nastavenie PIN-u'}</h2>
        <ErrorBox message={action.error} onClose={() => action.setError('')} />
        {message && <p className="notice">{message}</p>}
        <form
          className="settingsForm"
          onSubmit={(e) => {
            e.preventDefault();
            void change();
          }}
        >
          {hasPin && <PinInput label="Súčasný PIN" value={current} set={setCurrent} />}
          <PinInput label="Nový PIN (4 – 8 číslic)" value={pin} set={setPin} />
          <PinInput label="Nový PIN ešte raz" value={confirm} set={setConfirm} />
          <div className="toolbar">
            <button type="submit" disabled={action.busy || !pin}>
              {hasPin ? 'Zmeniť PIN' : 'Nastaviť PIN'}
            </button>
            {hasPin && (
              <button type="button" className="danger" onClick={() => void remove()} disabled={action.busy}>
                Zrušiť PIN
              </button>
            )}
          </div>
        </form>
        <small>Ak PIN zabudnete, administrátor vám ho môže zrušiť na stránke Používatelia.</small>
      </section>
    </Shell>
  );
}
