import { useMemo, useState } from 'react';
import { useAsync } from '../lib/hooks';
import { ASSIGNABLE_ROLES, ROLE_LABEL } from '../lib/permissions';
import { requirePermission } from '../lib/session';
import { protocolRepo, userRepo } from '../repository';
import type { AppUser, PersonRef, ProtocolSummary } from '../types';
import { ErrorBox } from './ui';

type Row = { protocolNumber: string; reportNumber: string };

const personOf = (u: AppUser): PersonRef => ({ id: u.id, name: u.name, personalNumber: u.personalNumber });

/**
 * Pridelenie jedného alebo viacerých protokolov pracovníkom. Majster zadá číslo protokolu a číslo hlásenia
 * ku každému protokolu – bez nich sa prideliť nedá.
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
  const users = useAsync(() => userRepo.list(), []);
  const groups = useMemo(() => new Set(protocols.flatMap((p) => p.groupIds || (p.groupId ? [p.groupId] : []))), [protocols]);
  const initial = protocols.flatMap((p) => p.assignees || []);
  const [picked, setPicked] = useState<string[]>([...new Set(initial.map((x) => x.id))]);
  const [rows, setRows] = useState<Record<string, Row>>(() =>
    Object.fromEntries(protocols.map((p) => [p.id, { protocolNumber: p.protocolNumber || '', reportNumber: p.reportNumber || '' }])),
  );
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const candidates = (users.data || []).filter((u) => u.active && ASSIGNABLE_ROLES.includes(u.role));
  // Prednostne pracovníci skupín protokolu; ostatní po prepnutí „Všetci pracovníci“.
  const inGroup = (u: AppUser) => !groups.size || !u.groupIds?.length || u.groupIds.some((g) => groups.has(g));
  const q = query.trim().toLowerCase();
  const visible = candidates.filter(
    (u) => (all || inGroup(u) || picked.includes(u.id)) && (!q || u.name.toLowerCase().includes(q) || (u.personalNumber || '').includes(q)),
  );
  const toggle = (id: string) => setPicked((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
  const setRow = (id: string, patch: Partial<Row>) => setRows((x) => ({ ...x, [id]: { ...x[id], ...patch } }));
  const missing = protocols.filter((p) => !rows[p.id].protocolNumber.trim() || !rows[p.id].reportNumber.trim());

  const save = async () => {
    setError('');
    try {
      const user = requirePermission('protocol.assign');
      if (!picked.length) throw new Error('Vyberte aspoň jedného pracovníka.');
      if (missing.length) throw new Error(`Doplňte číslo protokolu a číslo hlásenia (chýba pri ${missing.length} protokoloch).`);
      const numbers = protocols.map((p) => rows[p.id].protocolNumber.trim());
      if (new Set(numbers).size !== numbers.length) throw new Error('Čísla protokolov sa v jednom pridelení nesmú opakovať.');
      const people = candidates.filter((u) => picked.includes(u.id)).map(personOf);
      setBusy(true);
      for (const s of protocols) {
        const p = await protocolRepo.get(trainsetId, s.id);
        if (!p) throw new Error(`Protokol ${label(s)} sa nenašiel – obnovte stránku.`);
        await protocolRepo.assign(p, people, rows[s.id], user.name);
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
        <h3>1. Čísla protokolov</h3>
        <table className="assignTable">
          <thead>
            <tr>
              <th>Protokol</th>
              <th>Číslo protokolu *</th>
              <th>Hlásenie č. *</th>
            </tr>
          </thead>
          <tbody>
            {protocols.map((p) => (
              <tr key={p.id}>
                <td>
                  {label(p)}
                  {p.protocolType && <small className="catTag">{p.protocolType}</small>}
                </td>
                <td>
                  <input
                    aria-label={`Číslo protokolu – ${label(p)}`}
                    value={rows[p.id].protocolNumber}
                    onChange={(e) => setRow(p.id, { protocolNumber: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    aria-label={`Číslo hlásenia – ${label(p)}`}
                    value={rows[p.id].reportNumber}
                    onChange={(e) => setRow(p.id, { reportNumber: e.target.value })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {protocols.length > 1 && (
          <button
            type="button"
            className="secondary small"
            onClick={() => {
              const first = rows[protocols[0].id];
              setRows((x) => Object.fromEntries(protocols.map((p) => [p.id, { ...x[p.id], reportNumber: x[p.id].reportNumber || first.reportNumber }])));
            }}
          >
            Doplniť číslo hlásenia z prvého riadku do prázdnych
          </button>
        )}
        <h3>2. Pracovníci ({picked.length} vybraní)</h3>
        <div className="assignFilter">
          <input placeholder="Hľadať meno alebo os. č." value={query} onChange={(e) => setQuery(e.target.value)} />
          {groups.size > 0 && (
            <label className="check">
              <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Všetci pracovníci (aj z iných skupín)
            </label>
          )}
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
                  {u.professions?.length ? ` • profesia ${u.professions.join(', ')}` : ''}
                </small>
              </span>
            </label>
          ))}
          {!visible.length && <small>{users.loading ? 'Načítavam pracovníkov…' : 'Žiadny pracovník nevyhovuje.'}</small>}
        </div>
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
